import { asc } from 'drizzle-orm'
import type { ImportColumn, ImportProblem, ProductImportRow } from '../../shared/api'
import { normalizeArabic } from '../../shared/arabic'
import { westernDigits } from '../../shared/money'
import type { Db } from '../db/connection'
import * as t from '../db/schema'
import { addCategory, addUnitDef, saveProduct } from './catalog'
import { audit, inTx, OpError, refuse, type Ctx } from './context'

/**
 * Bringing a shop's products in from an Excel or CSV sheet (docs/BACKEND_PLAN.md
 * phase 9): one product per row, with its category, unit, barcode, prices and
 * opening quantity. The sheet is read and checked first and shown to the
 * owner; saving then takes every row or none.
 */

/** the headings a column may carry, as people write them */
const HEADINGS: Record<ImportColumn, string[]> = {
  name: ['الاسم', 'اسم المنتج', 'المنتج', 'الاسم بالعربية', 'name', 'product', 'product name', 'arabic name'],
  nameEn: ['الاسم بالانجليزية', 'الاسم بالانجليزي', 'الاسم الانجليزي', 'english name', 'name en', 'name_en', 'name (en)'],
  category: ['الصنف', 'التصنيف', 'الفئة', 'category'],
  sub: ['التقسيم', 'الصنف الفرعي', 'sub category', 'subcategory', 'sub-category'],
  unit: ['الوحدة', 'unit'],
  barcode: ['الباركود', 'باركود', 'barcode'],
  price: ['سعر البيع', 'السعر', 'price', 'sale price', 'selling price'],
  minPrice: ['اقل سعر', 'الحد الادنى', 'ادنى سعر', 'min price', 'minimum price', 'lowest price'],
  cost: ['التكلفة', 'سعر الشراء', 'cost', 'purchase price'],
  stock: ['الكمية', 'المخزون', 'الرصيد', 'stock', 'qty', 'quantity'],
  reorderAt: ['حد اعادة الطلب', 'حد الطلب', 'reorder', 'reorder at', 'reorder level'],
  plu: ['الرمز المختصر', 'رمز', 'plu', 'code', 'short code'],
  vat: ['الضريبة', 'نسبة الضريبة', 'vat', 'tax', 'vat %']
}
const KNOWN = new Map<string, ImportColumn>()
for (const [col, names] of Object.entries(HEADINGS) as [ImportColumn, string[]][]) for (const n of names) KNOWN.set(normalizeArabic(n), col)

/** "1,234.50", "12,5", "١٢٫٥" → a number; null when it is not one */
export function readNumber(text: string): number | null {
  let s = westernDigits(text).replace(/[\s %]/g, '').replace(/٫/g, '.').replace(/٬/g, '')
  if (!s) return null
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '')
  else if (/,\d{1,2}$/.test(s) && (s.match(/,/g) ?? []).length === 1) s = s.replace(',', '.')
  else s = s.replace(/,/g, '')
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null
  return Number(s)
}

/**
 * Reads the sheet's cells into products. The heading row is the first row
 * (within the first ten) that has a product-name column; rows above it (a
 * title, a note) are ignored, and so are columns the app does not know.
 */
export function parseProductSheet(cells: string[][], shopTaxRate: number): { rows: ProductImportRow[]; problems: ImportProblem[]; columns: ImportColumn[] } {
  const headAt = cells.slice(0, 10).findIndex((row) => row.some((c) => KNOWN.get(normalizeArabic(c)) === 'name'))
  if (headAt < 0) return { rows: [], problems: [{ row: 1, column: 'name', kind: 'missing' }], columns: [] }
  const at = new Map<ImportColumn, number>()
  cells[headAt].forEach((c, i) => {
    const col = KNOWN.get(normalizeArabic(c))
    if (col && !at.has(col)) at.set(col, i)
  })
  const rows: ProductImportRow[] = []
  const problems: ImportProblem[] = []
  const seenBarcode = new Set<string>()
  const seenPlu = new Set<string>()
  for (let i = headAt + 1; i < cells.length; i++) {
    const row = cells[i]
    const get = (col: ImportColumn) => (at.has(col) ? (row[at.get(col)!] ?? '').trim() : '')
    if (!row.some((c) => c.trim())) continue
    const n = i + 1
    const bad = (column: ImportColumn, kind: ImportProblem['kind'] = 'bad') => problems.push({ row: n, column, kind })
    const name = get('name')
    if (!name) bad('name', 'missing')
    const money = (col: ImportColumn, fallback: number | null): number | null => {
      const text = get(col)
      if (!text) return fallback
      const v = readNumber(text)
      if (v === null || v < 0) {
        bad(col)
        return fallback
      }
      return Math.round(v * 100)
    }
    const price = money('price', null)
    if (price === null && !problems.some((p) => p.row === n && p.column === 'price')) bad('price', 'missing')
    const minPrice = money('minPrice', price)
    if (price !== null && minPrice !== null && minPrice > price) bad('minPrice')
    const cost = money('cost', 0)
    const amount = (col: ImportColumn): number | null => {
      const text = get(col)
      if (!text) return null
      const v = readNumber(text)
      if (v === null || v < 0) {
        bad(col)
        return null
      }
      return Math.round(v * 1000)
    }
    const stock = amount('stock')
    const reorderAt = amount('reorderAt')
    let taxRate = shopTaxRate
    if (get('vat')) {
      const v = readNumber(get('vat'))
      if (v === null || v < 0 || v > 100) bad('vat')
      else taxRate = Math.round(v * 100)
    }
    const barcode = westernDigits(get('barcode')).replace(/\s/g, '')
    if (barcode) {
      if (seenBarcode.has(barcode)) bad('barcode', 'duplicate')
      seenBarcode.add(barcode)
    }
    const plu = westernDigits(get('plu'))
    if (plu) {
      if (seenPlu.has(plu)) bad('plu', 'duplicate')
      seenPlu.add(plu)
    }
    rows.push({ row: n, nameAr: name, nameEn: get('nameEn'), category: get('category'), sub: get('sub'), unit: get('unit'), barcode, price: price ?? 0, minPrice: minPrice ?? price ?? 0, cost: cost ?? 0, stock, reorderAt, plu, taxRate })
  }
  return { rows, problems, columns: [...at.keys()] }
}

/** saves every row as a product, making the categories and units the sheet names; one refused row saves nothing */
export function importProducts(ctx: Ctx, input: { rows: ProductImportRow[]; general: string; piece: string; avgCost: boolean }): { added: number } {
  if (!input.rows.length) refuse('The sheet has no products')
  return inTx(ctx, (tx) => {
    const inside: Ctx = { ...ctx, db: tx as unknown as Db }
    const cats = tx.select().from(t.categories).orderBy(asc(t.categories.createdAt)).all()
    const mains = new Map(cats.filter((c) => !c.parentId).map((c) => [normalizeArabic(c.nameAr), c.id]))
    const subs = new Map(cats.filter((c) => c.parentId).map((c) => [`${c.parentId}/${normalizeArabic(c.nameAr)}`, c.id]))
    const defs = tx.select().from(t.unitDefs).all()
    const units = new Map<string, (typeof defs)[number]>()
    for (const d of defs) {
      units.set(normalizeArabic(d.nameAr), d)
      if (d.nameEn) units.set(normalizeArabic(d.nameEn), d)
    }
    for (const r of input.rows) {
      try {
        const mainName = r.category.trim() || input.general
        let mainId = mains.get(normalizeArabic(mainName))
        if (!mainId) {
          mainId = addCategory(inside, { name: { ar: mainName, en: '' } }).id
          mains.set(normalizeArabic(mainName), mainId)
        }
        let categoryId = mainId
        if (r.sub.trim()) {
          const key = `${mainId}/${normalizeArabic(r.sub)}`
          let subId = subs.get(key)
          if (!subId) {
            subId = addCategory(inside, { name: { ar: r.sub.trim(), en: '' }, parentId: mainId }).id
            subs.set(key, subId)
          }
          categoryId = subId
        }
        const unitName = r.unit.trim() || input.piece
        let def = units.get(normalizeArabic(unitName))
        if (!def) {
          // a unit the shop has not used yet is counted in whole pieces; the owner can change it on the product
          const made = addUnitDef(inside, { name: { ar: unitName, en: '' }, saleType: 'piece' })
          def = { id: made.id, nameAr: made.name.ar, nameEn: made.name.en, saleType: made.saleType, symbolAr: null, symbolEn: null, builtIn: false, createdAt: '' }
          units.set(normalizeArabic(unitName), def)
        }
        if (def.saleType === 'piece' && ((r.stock ?? 0) % 1000 !== 0 || (r.reorderAt ?? 0) % 1000 !== 0)) refuse('A product counted in pieces has a whole quantity')
        saveProduct(inside, {
          name: { ar: r.nameAr.trim(), en: r.nameEn.trim() },
          categoryId,
          plu: r.plu || undefined,
          taxRate: r.taxRate,
          // every imported product is counted; a quantity left empty starts at zero
          stock: r.stock ?? 0,
          reorderAt: r.reorderAt ?? undefined,
          active: true,
          avgCost: input.avgCost,
          units: [
            {
              name: { ar: def.nameAr, en: def.nameEn },
              saleType: def.saleType,
              defId: def.id,
              symbol: def.symbolAr === null && def.symbolEn === null ? undefined : { ar: def.symbolAr ?? '', en: def.symbolEn ?? '' },
              factor: 1,
              barcode: r.barcode || undefined,
              price: r.price,
              minPrice: r.minPrice,
              cost: r.cost
            }
          ]
        })
      } catch (e) {
        if (e instanceof OpError) throw new OpError(e.code, `Row ${r.row}: ${e.message}`)
        throw e
      }
    }
    audit(tx, ctx, 'products.import', null, { detail: String(input.rows.length) })
    return { added: input.rows.length }
  })
}
