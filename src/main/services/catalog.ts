import { and, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm'
import type { StockHistoryRow } from '../../shared/api'
import { normalizeArabic } from '../../shared/arabic'
import { ean13CheckDigit } from '../../shared/barcode'
import type { Bilingual, Category, Product, ProductUnit, StockMove, StockMoveKind, UnitDef } from '../../shared/types'
import { DEFAULT_WARN_DAYS, EXPIRY_WARN_DAYS, isDay } from '../../shared/expiry'
import * as t from '../db/schema'
import { audit, inTx, iso, newId, nextSeq, notFound, once, pad, refuse, type Ctx, type Tx } from './context'

/* ------------------------------ reading ------------------------------ */

type UnitRow = typeof t.productUnits.$inferSelect
type ProductRow = typeof t.products.$inferSelect

const bi = (ar: string | null, en: string | null): Bilingual | undefined => (ar === null && en === null ? undefined : { ar: ar ?? '', en: en ?? '' })

export function unitOut(u: UnitRow): ProductUnit {
  return {
    id: u.id,
    name: { ar: u.nameAr, en: u.nameEn },
    saleType: u.saleType,
    defId: u.defId ?? undefined,
    symbol: bi(u.symbolAr, u.symbolEn),
    // stored in milli so a half-kilo bag is exact; the screens use plain numbers
    factor: u.factor === null ? null : u.factor / 1000,
    barcode: u.barcode ?? undefined,
    price: u.price,
    minPrice: u.minPrice,
    cost: u.cost
  }
}

export function productOut(p: ProductRow, units: UnitRow[]): Product {
  return {
    id: p.id,
    name: { ar: p.nameAr, en: p.nameEn },
    categoryId: p.categoryId,
    plu: p.plu ?? undefined,
    taxRate: p.taxRate,
    units: units.filter((u) => u.productId === p.id && !u.removedAt).sort((a, b) => a.position - b.position).map(unitOut),
    stock: p.stock,
    reorderAt: p.reorderAt ?? undefined,
    quick: p.quick,
    active: p.active,
    avgCost: p.avgCost,
    priceEntry: p.priceEntry,
    note: p.note ?? undefined,
    expiresOn: p.expiresOn ?? undefined,
    expiryWarnDays: p.expiryWarnDays,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt
  }
}

const categoryOut = (c: typeof t.categories.$inferSelect): Category => ({ id: c.id, name: { ar: c.nameAr, en: c.nameEn }, parentId: c.parentId ?? undefined })
const unitDefOut = (d: typeof t.unitDefs.$inferSelect): UnitDef => ({ id: d.id, name: { ar: d.nameAr, en: d.nameEn }, saleType: d.saleType, symbol: bi(d.symbolAr, d.symbolEn), builtIn: d.builtIn || undefined })

export function getCatalog(ctx: Ctx): { products: Product[]; categories: Category[]; unitDefs: UnitDef[] } {
  const db = ctx.db
  const units = db.select().from(t.productUnits).where(isNull(t.productUnits.removedAt)).all()
  return {
    products: db.select().from(t.products).orderBy(asc(t.products.nameAr)).all().map((p) => productOut(p, units)),
    categories: db.select().from(t.categories).orderBy(asc(t.categories.createdAt)).all().map(categoryOut),
    unitDefs: db.select().from(t.unitDefs).orderBy(asc(t.unitDefs.createdAt)).all().map(unitDefOut)
  }
}

export function productById(tx: Tx, id: string): Product | undefined {
  const p = tx.select().from(t.products).where(eq(t.products.id, id)).get()
  if (!p) return undefined
  return productOut(p, tx.select().from(t.productUnits).where(eq(t.productUnits.productId, id)).all())
}

/* ----------------------------- categories ----------------------------- */

const cleanName = (n: Bilingual): Bilingual => ({ ar: n.ar.trim(), en: n.en.trim() })

export function addCategory(ctx: Ctx, input: { name: Bilingual; parentId?: string }): Category {
  return inTx(ctx, (tx) => {
    const name = cleanName(input.name)
    if (!name.ar) refuse('The category needs an Arabic name')
    if (input.parentId) {
      const parent = tx.select().from(t.categories).where(eq(t.categories.id, input.parentId)).get() ?? notFound('The main category')
      if (parent.parentId) refuse('A sub-category cannot have sub-categories of its own')
    }
    const row = { id: newId(), nameAr: name.ar, nameEn: name.en, parentId: input.parentId ?? null, createdAt: iso(ctx.now()), createdBy: ctx.userId }
    tx.insert(t.categories).values(row).run()
    audit(tx, ctx, 'category.add', row.id, { after: name })
    return categoryOut(row)
  })
}

export function renameCategory(ctx: Ctx, input: { id: string; name: Bilingual }): void {
  inTx(ctx, (tx) => {
    const c = tx.select().from(t.categories).where(eq(t.categories.id, input.id)).get() ?? notFound('The category')
    const name = cleanName(input.name)
    if (!name.ar) refuse('The category needs an Arabic name')
    tx.update(t.categories).set({ nameAr: name.ar, nameEn: name.en }).where(eq(t.categories.id, c.id)).run()
    audit(tx, ctx, 'category.rename', c.id, { before: { ar: c.nameAr, en: c.nameEn }, after: name })
  })
}

/** only an empty category (no products, no sub-categories) can be deleted */
export function deleteCategory(ctx: Ctx, input: { id: string }): void {
  inTx(ctx, (tx) => {
    const c = tx.select().from(t.categories).where(eq(t.categories.id, input.id)).get() ?? notFound('The category')
    if (tx.select({ id: t.products.id }).from(t.products).where(eq(t.products.categoryId, c.id)).get()) refuse('The category still has products')
    if (tx.select({ id: t.categories.id }).from(t.categories).where(eq(t.categories.parentId, c.id)).get()) refuse('The category still has sub-categories')
    tx.delete(t.categories).where(eq(t.categories.id, c.id)).run()
    audit(tx, ctx, 'category.delete', c.id, { before: { ar: c.nameAr, en: c.nameEn } })
  })
}

export function addUnitDef(ctx: Ctx, input: Omit<UnitDef, 'id' | 'builtIn'>): UnitDef {
  return inTx(ctx, (tx) => {
    const name = cleanName(input.name)
    if (!name.ar) refuse('The unit needs an Arabic name')
    const row = { id: newId(), nameAr: name.ar, nameEn: name.en, saleType: input.saleType, symbolAr: input.symbol?.ar ?? null, symbolEn: input.symbol?.en ?? null, builtIn: false, createdAt: iso(ctx.now()) }
    tx.insert(t.unitDefs).values(row).run()
    audit(tx, ctx, 'unit.add', row.id, { after: name })
    return unitDefOut(row)
  })
}

/* ------------------------------ products ------------------------------ */

/** what the product editor sends: a product without its timestamps; new ones and new units have no id yet */
export interface ProductInput extends Omit<Product, 'id' | 'units' | 'createdAt' | 'updatedAt' | 'expiresOn'> {
  id?: string
  /** null takes the expiry date off; left out keeps the one on record */
  expiresOn?: string | null
  units: (Omit<ProductUnit, 'id'> & { id?: string })[]
}

/** an internal EAN-13 in the GS1 in-store range (prefix 20), from a gapless counter, never one already in use */
export function internalBarcode(tx: Tx): string {
  for (;;) {
    const body = `20${pad(nextSeq(tx, 'internal_barcode'), 10)}`
    const code = body + ean13CheckDigit(body)
    if (!tx.select({ id: t.productUnits.id }).from(t.productUnits).where(and(eq(t.productUnits.barcode, code), isNull(t.productUnits.removedAt))).get()) return code
  }
}

const isMoney = (v: number) => Number.isInteger(v) && v >= 0

function checkProduct(tx: Tx, input: ProductInput, productId: string): void {
  if (!input.name.ar.trim()) refuse('The product needs an Arabic name')
  if (!tx.select({ id: t.categories.id }).from(t.categories).where(eq(t.categories.id, input.categoryId)).get()) refuse('Choose a category for the product')
  if (!input.units.length) refuse('The product needs at least one unit')
  if (input.plu) {
    const clash = tx.select({ id: t.products.id }).from(t.products).where(and(eq(t.products.plu, input.plu), ne(t.products.id, productId))).get()
    if (clash) refuse(`The short code ${input.plu} is already used by another product`)
  }
  const seen = new Set<string>()
  for (const u of input.units) {
    if (!u.name.ar.trim()) refuse('Every unit needs a name')
    if (!isMoney(u.price) || !isMoney(u.minPrice) || !isMoney(u.cost)) refuse('Prices and costs must be zero or more')
    if (u.minPrice > u.price) refuse('The lowest price cannot be above the selling price')
    const code = u.barcode?.trim()
    if (!code) continue
    if (seen.has(code)) refuse(`The barcode ${code} is used twice in this product`)
    seen.add(code)
    const owner = tx
      .select({ productId: t.productUnits.productId })
      .from(t.productUnits)
      .where(and(eq(t.productUnits.barcode, code), isNull(t.productUnits.removedAt), ne(t.productUnits.productId, productId)))
      .get()
    if (owner) refuse(`The barcode ${code} already belongs to another product`)
  }
  if (input.stock !== null && (!Number.isInteger(input.stock) || input.stock < 0)) refuse('The opening quantity must be zero or more')
  checkExpiry(input.expiresOn, input.expiryWarnDays)
}

/** an expiry date is a real day; the warning period is one the owner offered (1, 2, 2½ or 3 months) */
function checkExpiry(expiresOn: string | null | undefined, warnDays: number | undefined): void {
  if (expiresOn && !isDay(expiresOn)) refuse('The expiry date is not a valid date')
  if (warnDays !== undefined && !(EXPIRY_WARN_DAYS as readonly number[]).includes(warnDays)) refuse('Choose how early to be warned: one, two, two and a half or three months')
}

/**
 * Saves a product with all its units in one go. A unit without a barcode gets
 * an internal one (prefix 20) and the screen is told which, so labels can be
 * printed. Price, lowest price and cost changes are logged. Stock is never set
 * here except the opening quantity of a new product (one «opening» movement).
 */
export function saveProduct(ctx: Ctx, input: ProductInput & { opKey?: string }): { product: Product; generated: { unitId: string; barcode: string }[] } {
  return inTx(ctx, (tx) => {
    const now = iso(ctx.now())
    // a new product has no id yet; an id that is not in the database is refused rather than invented
    const existing = input.id ? (tx.select().from(t.products).where(eq(t.products.id, input.id)).get() ?? notFound('The product')) : undefined
    const productId = existing?.id ?? newId()
    const generated: { unitId: string; barcode: string }[] = []
    const { id: savedId, repeated } = once(tx, ctx, input.opKey, 'product.save', () => {
      checkProduct(tx, input, productId)
      const fields = {
        nameAr: input.name.ar.trim(),
        nameEn: input.name.en.trim(),
        search: normalizeArabic(`${input.name.ar} ${input.name.en}`),
        categoryId: input.categoryId,
        plu: input.plu?.trim() || null,
        taxRate: input.taxRate,
        reorderAt: input.stock === null ? null : (input.reorderAt ?? null),
        quick: !!input.quick,
        active: input.active,
        avgCost: input.avgCost ?? true,
        priceEntry: input.priceEntry ?? 'inclusive',
        note: input.note?.trim() || null,
        // a save that does not mention the expiry date (an import, an older screen) keeps the one on record
        expiresOn: input.expiresOn === undefined ? (existing?.expiresOn ?? null) : input.expiresOn || null,
        expiryWarnDays: input.expiryWarnDays ?? existing?.expiryWarnDays ?? DEFAULT_WARN_DAYS,
        updatedAt: now,
        updatedBy: ctx.userId
      }
      if (existing) {
        // tracking switched on starts from the quantity typed (owner, 2026-11-28), recorded as the opening
        // stock below; switched off keeps the movements but stops counting; a tracked quantity is never set here
        const stock = input.stock === null ? null : existing.stock === null ? input.stock : existing.stock
        tx.update(t.products).set({ ...fields, stock }).where(eq(t.products.id, productId)).run()
      } else {
        tx.insert(t.products).values({ id: productId, ...fields, stock: input.stock, createdAt: now, createdBy: ctx.userId }).run()
      }

      const oldUnits = tx.select().from(t.productUnits).where(and(eq(t.productUnits.productId, productId), isNull(t.productUnits.removedAt))).all()
      const kept = new Set<string>()
      input.units.forEach((u, position) => {
        const old = u.id ? oldUnits.find((o) => o.id === u.id) : undefined
        const unitId = old?.id ?? newId()
        let barcode = u.barcode?.trim() || null
        if (!barcode) {
          barcode = internalBarcode(tx)
          generated.push({ unitId, barcode })
        }
        const row = {
          position,
          defId: u.defId ?? null,
          nameAr: u.name.ar.trim(),
          nameEn: u.name.en.trim(),
          saleType: u.saleType,
          symbolAr: u.symbol?.ar ?? null,
          symbolEn: u.symbol?.en ?? null,
          factor: position === 0 ? 1000 : u.factor === null ? null : Math.round(u.factor * 1000),
          barcode,
          price: u.price,
          minPrice: u.minPrice,
          cost: u.cost
        }
        if (old) {
          kept.add(old.id)
          tx.update(t.productUnits).set(row).where(eq(t.productUnits.id, old.id)).run()
          for (const [field, before, after] of [
            ['price', old.price, u.price],
            ['min_price', old.minPrice, u.minPrice],
            ['cost', old.cost, u.cost]
          ] as const)
            if (before !== after) tx.insert(t.priceChanges).values({ id: newId(), productId, unitId: old.id, field, oldValue: before, newValue: after, source: 'edit', at: now, userId: ctx.userId }).run()
        } else {
          tx.insert(t.productUnits).values({ id: unitId, productId, ...row }).run()
        }
      })
      // a unit taken off stays for the invoices that sold it
      for (const o of oldUnits) if (!kept.has(o.id)) tx.update(t.productUnits).set({ removedAt: now }).where(eq(t.productUnits.id, o.id)).run()

      // a new product's opening quantity, or the quantity an untracked product starts counting from
      if ((!existing || existing.stock === null) && input.stock) {
        const baseCost = input.units[0]?.cost ?? 0
        tx.insert(t.stockMoves).values({ id: newId(), productId, qty: input.stock, kind: 'opening', reason: 'opening stock', unitCost: baseCost, at: now, userId: ctx.userId }).run()
      }
      audit(tx, ctx, existing ? 'product.edit' : 'product.add', productId, { after: { name: fields.nameAr, units: input.units.length } })
      return productId
    })
    const product = productById(tx, savedId) ?? notFound('The product')
    return { product, generated: repeated ? [] : generated }
  })
}

/**
 * Another unit becomes the base (stock) unit (owner, 2026-11-27). `perOld` is
 * how many of the old base unit make one of the new one (10 × «100 جرام» in a
 * «كيلو»). The quantity on hand, the reorder level and every unit's content are
 * converted, and one stock line of kind «unit» (its ref is the old base unit)
 * records the change, so the stock history still adds up: the lines before it
 * stay in the old unit. A purchase entered before the change can no longer be
 * cancelled (cancelPurchase), because its stock was counted in the old unit;
 * returns, sales and credit notes use today's contents and stay right. A
 * product that does not count stock may leave `perOld` out: the other units'
 * contents are then forgotten and asked again at the next purchase.
 */
export function rebaseProduct(ctx: Ctx, input: { productId: string; unitId: string; perOld?: number; opKey?: string }): Product {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'product.rebase', () => {
      const p = tx.select().from(t.products).where(eq(t.products.id, input.productId)).get() ?? notFound('The product')
      const units = tx
        .select()
        .from(t.productUnits)
        .where(and(eq(t.productUnits.productId, p.id), isNull(t.productUnits.removedAt)))
        .orderBy(asc(t.productUnits.position))
        .all()
      const old = units[0]
      const next = units.find((u) => u.id === input.unitId) ?? notFound('The unit')
      if (next.id === old.id) refuse('That unit is already the base unit')
      const tracked = p.stock !== null
      let f: number | null = null
      if (input.perOld !== undefined) {
        if (!Number.isFinite(input.perOld) || input.perOld <= 0 || input.perOld > 1_000_000) refuse('How many of the old unit make one new unit must be more than zero')
        // thousandths, like every content
        f = Math.round(input.perOld * 1000) / 1000
        if (f <= 0) refuse('How many of the old unit make one new unit must be more than zero')
      } else if (tracked) refuse('Type how many of the old unit make one new unit, so the stock can be converted')

      // contents are kept in thousandths of the base unit: the old base (1000) becomes 1000 / f of the new one
      const factorOf = (u: (typeof units)[number]): number | null => {
        if (u.id === next.id) return 1000
        if (f === null || u.factor === null) return null
        const v = Math.round(u.factor / f)
        if (v < 1) refuse(`One ${u.nameAr} would be less than a thousandth of a ${next.nameAr}`)
        return v
      }
      const order = [next, ...units.filter((u) => u.id !== next.id)]
      order.forEach((u, position) => {
        tx.update(t.productUnits).set({ position, factor: factorOf(u) }).where(eq(t.productUnits.id, u.id)).run()
      })

      const now = iso(ctx.now())
      const convert = (q: number | null) => (q === null || f === null ? q : Math.round(q / f))
      const stock = convert(p.stock)
      const reorderAt = convert(p.reorderAt)
      tx.update(t.products).set({ stock, reorderAt, updatedAt: now, updatedBy: ctx.userId }).where(eq(t.products.id, p.id)).run()
      if (tracked) {
        // recorded even when nothing is on hand: it marks where the history changes unit
        tx.insert(t.stockMoves)
          .values({ id: newId(), productId: p.id, qty: stock! - p.stock!, kind: 'unit', refType: 'unit', refId: old.id, reason: `${f} × ${old.nameAr} = 1 ${next.nameAr}`, unitCost: null, at: now, userId: ctx.userId, shiftId: null })
          .run()
      }
      audit(tx, ctx, 'product.rebase', p.id, { before: { base: old.nameAr, stock: p.stock }, after: { base: next.nameAr, stock, perOld: f } })
      return p.id
    })
    return productById(tx, id) ?? notFound('The product')
  })
}

/* ------------------------- a whole catalogue ------------------------- */

/**
 * Writes a whole catalogue into an empty shop, keeping the ids it is given.
 * The screens cannot reach it (no operation runs it): the tests use it to set
 * a shop up with known products. A real shop's products come from the product
 * form or from an Excel sheet (services/importProducts.ts).
 */
export function importCatalog(ctx: Ctx, input: { categories: Category[]; unitDefs: UnitDef[]; products: Product[] }): { products: number; categories: number } {
  return inTx(ctx, (tx) => {
    if (tx.select({ id: t.products.id }).from(t.products).get() || tx.select({ id: t.categories.id }).from(t.categories).get()) refuse('The shop already has products or categories')
    const now = iso(ctx.now())
    // main categories first, so every sub-category finds its parent
    const cats = [...input.categories].sort((a, b) => Number(!!a.parentId) - Number(!!b.parentId))
    for (const c of cats) {
      const name = cleanName(c.name)
      if (!name.ar) refuse('Every category needs an Arabic name')
      tx.insert(t.categories).values({ id: c.id, nameAr: name.ar, nameEn: name.en, parentId: c.parentId ?? null, createdAt: now, createdBy: ctx.userId }).run()
    }
    const known = new Set(tx.select({ id: t.unitDefs.id }).from(t.unitDefs).all().map((d) => d.id))
    for (const d of input.unitDefs) {
      if (known.has(d.id)) continue
      tx.insert(t.unitDefs).values({ id: d.id, nameAr: d.name.ar.trim(), nameEn: d.name.en.trim(), saleType: d.saleType, symbolAr: d.symbol?.ar ?? null, symbolEn: d.symbol?.en ?? null, builtIn: false, createdAt: now }).run()
      known.add(d.id)
    }
    for (const p of input.products) {
      checkProduct(tx, p, p.id)
      tx.insert(t.products)
        .values({
          id: p.id,
          nameAr: p.name.ar.trim(),
          nameEn: p.name.en.trim(),
          search: normalizeArabic(`${p.name.ar} ${p.name.en}`),
          categoryId: p.categoryId,
          plu: p.plu?.trim() || null,
          taxRate: p.taxRate,
          stock: p.stock,
          reorderAt: p.stock === null ? null : (p.reorderAt ?? null),
          quick: !!p.quick,
          active: p.active,
          avgCost: p.avgCost ?? true,
          priceEntry: p.priceEntry ?? 'inclusive',
          note: p.note?.trim() || null,
          createdAt: p.createdAt ?? now,
          createdBy: ctx.userId,
          updatedAt: now,
          updatedBy: ctx.userId
        })
        .run()
      p.units.forEach((u, position) =>
        tx
          .insert(t.productUnits)
          .values({
            id: u.id,
            productId: p.id,
            position,
            defId: u.defId && known.has(u.defId) ? u.defId : null,
            nameAr: u.name.ar.trim(),
            nameEn: u.name.en.trim(),
            saleType: u.saleType,
            symbolAr: u.symbol?.ar ?? null,
            symbolEn: u.symbol?.en ?? null,
            factor: position === 0 ? 1000 : u.factor === null ? null : Math.round(u.factor * 1000),
            barcode: u.barcode?.trim() || null,
            price: u.price,
            minPrice: u.minPrice,
            cost: u.cost
          })
          .run()
      )
      if (p.stock) tx.insert(t.stockMoves).values({ id: newId(), productId: p.id, qty: p.stock, kind: 'opening', reason: 'opening stock', unitCost: p.units[0]?.cost ?? 0, at: now, userId: ctx.userId }).run()
    }
    audit(tx, ctx, 'catalog.import', null, { detail: `${input.products.length} products, ${input.categories.length} categories` })
    return { products: input.products.length, categories: input.categories.length }
  })
}

/**
 * The expiry date and the warning period of one product, from the inventory
 * page (owner, 2026-11-28). A null date takes the date off (the product has
 * none, or its expired stock was thrown away and no new date is known yet).
 */
export function setExpiry(ctx: Ctx, input: { productId: string; expiresOn: string | null; warnDays: number; opKey?: string }): Product {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'product.expiry', () => {
      const p = tx.select().from(t.products).where(eq(t.products.id, input.productId)).get() ?? notFound('The product')
      checkExpiry(input.expiresOn, input.warnDays)
      const expiresOn = input.expiresOn || null
      tx.update(t.products).set({ expiresOn, expiryWarnDays: input.warnDays, updatedAt: iso(ctx.now()), updatedBy: ctx.userId }).where(eq(t.products.id, p.id)).run()
      audit(tx, ctx, 'product.expiry', p.id, { before: { expiresOn: p.expiresOn, warnDays: p.expiryWarnDays }, after: { expiresOn, warnDays: input.warnDays } })
      return p.id
    })
    return productById(tx, id) ?? notFound('The product')
  })
}

/* ------------------------------- stock ------------------------------- */

/** a movement that changes stock and nothing else; untracked products keep no count */
export function moveStock(tx: Tx, ctx: Ctx, m: { productId: string; qty: number; kind: (typeof t.STOCK_KINDS)[number]; refType?: string; refId?: string; reason?: string; unitCost?: number | null; shiftId?: string | null }): string | null {
  if (m.qty === 0) return null
  const p = tx.select({ stock: t.products.stock }).from(t.products).where(eq(t.products.id, m.productId)).get() ?? notFound('The product')
  if (p.stock === null) return null
  const id = newId()
  tx.insert(t.stockMoves)
    .values({ id, productId: m.productId, qty: m.qty, kind: m.kind, refType: m.refType ?? null, refId: m.refId ?? null, reason: m.reason ?? null, unitCost: m.unitCost ?? null, at: iso(ctx.now()), userId: ctx.userId, shiftId: m.shiftId ?? null })
    .run()
  tx.update(t.products)
    .set({ stock: p.stock + m.qty })
    .where(eq(t.products.id, m.productId))
    .run()
  return id
}

/** cost of one base unit now (the base unit's cost) */
export function baseCost(tx: Tx, productId: string): number | null {
  const u = tx
    .select({ cost: t.productUnits.cost })
    .from(t.productUnits)
    .where(and(eq(t.productUnits.productId, productId), eq(t.productUnits.position, 0), isNull(t.productUnits.removedAt)))
    .get()
  return u?.cost ?? null
}

export interface StockChange {
  productId: string
  /** signed, in base units */
  qty: number
  kind: StockMoveKind
  reason: string
}

const moveOut = (m: typeof t.stockMoves.$inferSelect): StockMove => ({ id: m.id, productId: m.productId, at: m.at, kind: m.kind as StockMoveKind, qty: m.qty, reason: m.reason ?? '', userId: m.userId ?? '' })

/**
 * Stock counts, damage and other adjustments: one movement each with its
 * reason, never a direct edit. A stock count saves all its differences in one
 * step, so either the whole count is saved or none of it.
 *
 * A product that does not track its stock («غير متتبع») starts tracking with
 * its first count (owner, 2026-11-28): the count is the quantity found, from
 * zero, so it is recorded as one «count» movement of that quantity (none when
 * the shelf is empty). Damage and other removals need a count first.
 */
export function adjustStockMany(ctx: Ctx, input: { items: StockChange[]; opKey?: string }): { moves: StockMove[]; stock: { productId: string; stock: number | null }[] } {
  return inTx(ctx, (tx) => {
    if (!input.items.length) refuse('Nothing was changed')
    const { id } = once(tx, ctx, input.opKey, 'stock.adjust', () => {
      const ids: string[] = []
      for (const item of input.items) {
        if (!Number.isInteger(item.qty)) refuse('The quantity to add or remove cannot be zero')
        if (!item.reason.trim()) refuse('Write the reason for the change')
        const p = tx.select().from(t.products).where(eq(t.products.id, item.productId)).get() ?? notFound('The product')
        if (p.stock === null) {
          if (item.kind !== 'count') refuse('This product does not track stock yet: count it first')
          if (item.qty < 0) refuse('The counted quantity cannot be below zero')
          tx.update(t.products).set({ stock: 0, updatedAt: iso(ctx.now()), updatedBy: ctx.userId }).where(eq(t.products.id, p.id)).run()
          if (item.qty > 0) ids.push(moveStock(tx, ctx, { productId: p.id, qty: item.qty, kind: 'count', reason: item.reason.trim(), unitCost: baseCost(tx, p.id) })!)
          audit(tx, ctx, 'stock.adjust', p.id, { detail: `tracking started at ${item.qty} ${item.reason.trim()}` })
          continue
        }
        if (item.qty === 0) refuse('The quantity to add or remove cannot be zero')
        ids.push(moveStock(tx, ctx, { productId: p.id, qty: item.qty, kind: item.kind, reason: item.reason.trim(), unitCost: baseCost(tx, p.id) })!)
        audit(tx, ctx, 'stock.adjust', p.id, { detail: `${item.qty} ${item.reason.trim()}` })
      }
      return ids.join(',')
    })
    const moves = id
      .split(',')
      .filter(Boolean)
      .map((moveId) => tx.select().from(t.stockMoves).where(eq(t.stockMoves.id, moveId)).get() ?? notFound('The stock movement'))
      .map(moveOut)
    // every product in the request, also one that only started tracking at zero (no movement)
    const stock = [...new Set(input.items.map((i) => i.productId))].map((productId) => ({ productId, stock: tx.select({ stock: t.products.stock }).from(t.products).where(eq(t.products.id, productId)).get()?.stock ?? null }))
    return { moves, stock }
  })
}

/** one adjustment of one product */
export const adjustStock = (ctx: Ctx, input: StockChange & { opKey?: string }): StockMove => adjustStockMany(ctx, { items: [input], opKey: input.opKey }).moves[0]

export function listStockMoves(ctx: Ctx, input: { productId?: string }): StockMove[] {
  const q = ctx.db.select().from(t.stockMoves)
  const rows = (input.productId ? q.where(eq(t.stockMoves.productId, input.productId)) : q).orderBy(asc(t.stockMoves.at)).all()
  return rows
    .filter((m) => m.kind === 'count' || m.kind === 'damaged' || m.kind === 'expired' || m.kind === 'other')
    .map(moveOut)
}

/**
 * One product's movements as they were recorded, newest first, each with the
 * number of the document that caused it. The quantity on hand is never edited
 * directly, so this list always adds up to it.
 */
export function stockHistory(ctx: Ctx, input: { productId: string; limit?: number }): StockHistoryRow[] {
  const db = ctx.db
  const rows = db
    .select()
    .from(t.stockMoves)
    .where(eq(t.stockMoves.productId, input.productId))
    .orderBy(desc(t.stockMoves.at), desc(t.stockMoves.id))
    .limit(Math.min(input.limit ?? 300, 2000))
    .all()
  const idsOf = (type: string) => [...new Set(rows.filter((m) => m.refType === type && m.refId).map((m) => m.refId!))]
  const numbers = (ids: string[], table: typeof t.invoices | typeof t.purchases | typeof t.purchaseReturns) =>
    new Map(ids.length ? db.select({ id: table.id, number: table.number }).from(table).where(inArray(table.id, ids)).all().map((r) => [r.id, r.number]) : [])
  const invoiceNo = numbers(idsOf('invoice'), t.invoices)
  const purchaseNo = numbers(idsOf('purchase'), t.purchases)
  const returnNo = numbers(idsOf('purchase-return'), t.purchaseReturns)
  const noteIds = idsOf('credit-note')
  const notes = new Map(noteIds.length ? db.select({ id: t.creditNotes.id, number: t.creditNotes.number, invoiceId: t.creditNotes.invoiceId }).from(t.creditNotes).where(inArray(t.creditNotes.id, noteIds)).all().map((n) => [n.id, n]) : [])
  const noteInvoiceNo = numbers([...new Set([...notes.values()].map((n) => n.invoiceId))], t.invoices)
  // a base-unit change names the unit the lines before it are in (kept even when the unit was taken off later)
  const fromIds = [...new Set(rows.filter((m) => m.kind === 'unit' && m.refId).map((m) => m.refId!))]
  const fromUnits = new Map(
    fromIds.length
      ? db
          .select()
          .from(t.productUnits)
          .where(inArray(t.productUnits.id, fromIds))
          .all()
          .map((u) => [u.id, { name: { ar: u.nameAr, en: u.nameEn }, saleType: u.saleType, symbol: bi(u.symbolAr, u.symbolEn) }] as const)
      : []
  )
  return rows.map((m) => {
    let ref: StockHistoryRow['ref']
    if (m.refId && m.refType === 'invoice' && invoiceNo.has(m.refId)) ref = { type: 'invoice', number: invoiceNo.get(m.refId)! }
    else if (m.refId && m.refType === 'purchase' && purchaseNo.has(m.refId)) ref = { type: 'purchase', number: purchaseNo.get(m.refId)! }
    else if (m.refId && m.refType === 'purchase-return' && returnNo.has(m.refId)) ref = { type: 'purchase-return', number: returnNo.get(m.refId)! }
    else if (m.refId && m.refType === 'credit-note' && notes.has(m.refId)) {
      const n = notes.get(m.refId)!
      ref = { type: 'credit-note', number: n.number, invoiceNumber: noteInvoiceNo.get(n.invoiceId) }
    }
    const from = m.kind === 'unit' && m.refId ? fromUnits.get(m.refId) : undefined
    return { id: m.id, at: m.at, kind: m.kind, qty: m.qty, reason: m.reason ?? undefined, ref, ...(from ? { from } : {}) }
  })
}
