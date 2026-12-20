import { create } from 'zustand'
import * as demo from '@/data/demo'
import type { Bilingual, Category, Product, ProductUnit, UnitDef } from '@/data/types'
import { generateInternalBarcode } from '@/lib/barcode'
import { addTax } from '@/lib/money'
import { call, hasDatabase } from '@/lib/bridge'
import { BUILTIN_UNITS } from '../../../shared/units'

// the units every shop starts with are shared with the database, which creates them for a new shop
export { BUILTIN_UNITS }

const KG_SYMBOL: Bilingual = { ar: 'كجم', en: 'kg' }

/** the short symbol printed beside a measured quantity (كجم، لتر …) */
export const unitSymbol = (u: Pick<ProductUnit, 'symbol' | 'saleType' | 'name'>): Bilingual => u.symbol ?? (u.saleType === 'weight' ? KG_SYMBOL : u.name)

function guessDef(name: Bilingual): string | undefined {
  const base = name.ar.split(' (')[0]
  return BUILTIN_UNITS.find((d) => d.name.ar === base)?.id
}

/**
 * DEMO: the sub-categories one shop might create. Every shop builds its own
 * categories and sub-categories; nothing here is fixed in the app.
 */
const DEMO_SUBS: (Category & { match: RegExp })[] = [
  { id: 'veg-v', parentId: 'veg', name: { ar: 'خضار', en: 'Vegetables' }, match: /طماطم|خيار|بطاطس|بصل/ },
  { id: 'veg-f', parentId: 'veg', name: { ar: 'فواكه', en: 'Fruit' }, match: /موز|ليمون|تفاح/ },
  { id: 'dates-d', parentId: 'dates', name: { ar: 'تمور', en: 'Dates' }, match: /تمر/ },
  { id: 'dates-n', parentId: 'dates', name: { ar: 'مكسرات', en: 'Nuts' }, match: /مكسرات|لوز/ },
  { id: 'bakery-b', parentId: 'bakery', name: { ar: 'خبز', en: 'Bread' }, match: /خبز/ },
  { id: 'bakery-p', parentId: 'bakery', name: { ar: 'معجنات', en: 'Pastries' }, match: /كرواسون/ },
  { id: 'dairy-m', parentId: 'dairy', name: { ar: 'حليب ولبن', en: 'Milk & laban' }, match: /حليب|لبن|زبادي/ },
  { id: 'dairy-c', parentId: 'dairy', name: { ar: 'أجبان', en: 'Cheese' }, match: /جبن/ },
  { id: 'dairy-e', parentId: 'dairy', name: { ar: 'بيض', en: 'Eggs' }, match: /بيض/ },
  { id: 'drinks-w', parentId: 'drinks', name: { ar: 'مياه', en: 'Water' }, match: /مياه/ },
  { id: 'drinks-s', parentId: 'drinks', name: { ar: 'مشروبات غازية', en: 'Soft drinks' }, match: /غازي/ },
  { id: 'drinks-j', parentId: 'drinks', name: { ar: 'عصائر', en: 'Juice' }, match: /عصير/ },
  { id: 'drinks-h', parentId: 'drinks', name: { ar: 'شاي وقهوة', en: 'Tea & coffee' }, match: /شاي|قهوة/ },
  { id: 'pantry-s', parentId: 'pantry', name: { ar: 'أرز وسكر', en: 'Rice & sugar' }, match: /رز|سكر/ },
  { id: 'pantry-o', parentId: 'pantry', name: { ar: 'زيوت', en: 'Oils' }, match: /زيت/ },
  { id: 'pantry-c', parentId: 'pantry', name: { ar: 'معلبات ومعكرونة', en: 'Cans & pasta' }, match: /معجون|تونة|معكرونة/ },
  { id: 'snacks-c', parentId: 'snacks', name: { ar: 'شيبس', en: 'Chips' }, match: /شيبس/ },
  { id: 'snacks-b', parentId: 'snacks', name: { ar: 'بسكويت', en: 'Biscuits' }, match: /بسكويت/ },
  { id: 'frozen-f', parentId: 'frozen', name: { ar: 'أسماك', en: 'Fish' }, match: /سمك/ },
  { id: 'frozen-p', parentId: 'frozen', name: { ar: 'دواجن', en: 'Poultry' }, match: /دجاج/ },
  { id: 'cleaning-d', parentId: 'cleaning', name: { ar: 'منظفات', en: 'Detergents' }, match: /سائل|صابون/ },
  { id: 'cleaning-p', parentId: 'cleaning', name: { ar: 'مناديل', en: 'Tissues' }, match: /مناديل/ }
]

/** demo catalogue, normalised: every unit linked to a shop unit and carrying a barcode */
function seedProducts(): Product[] {
  const taken = new Set<string>()
  for (const p of demo.products) for (const u of p.units) if (u.barcode) taken.add(u.barcode)
  let s = 7
  const seeded = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
  return demo.products.map((p) => ({
    ...p,
    categoryId: DEMO_SUBS.find((c) => c.parentId === p.categoryId && c.match.test(p.name.ar))?.id ?? p.categoryId,
    priceEntry: 'inclusive',
    createdAt: new Date(Date.now() - 200 * 86_400_000).toISOString(),
    units: p.units.map((u) => {
      const defId = guessDef(u.name)
      const barcode = u.barcode ?? generateInternalBarcode(taken, seeded)
      taken.add(barcode)
      // the owner enters cost as paid, VAT included
      return { ...u, defId, barcode, cost: addTax(u.cost, p.taxRate).gross, symbol: u.saleType === 'weight' ? KG_SYMBOL : undefined }
    })
  }))
}

interface CatalogState {
  products: Product[]
  categories: Category[]
  unitDefs: UnitDef[]
  /** saved in the shop's database first (desktop app), then shown; throws when it is refused */
  saveProduct: (p: Product) => Promise<Product>
  /**
   * Another unit becomes the base (stock) unit (owner, 2026-11-27): `perOld`
   * old units make one new one; stock, reorder level and contents are
   * converted. Applied at once; throws when it is refused.
   */
  rebase: (productId: string, unitId: string, perOld: number | null) => Promise<Product>
  /** a product's expiry date ('YYYY-MM-DD', null = none) and how many days before it to warn (owner, 2026-11-28) */
  setExpiry: (productId: string, expiresOn: string | null, warnDays: number) => Promise<Product>
  addUnitDef: (d: Omit<UnitDef, 'id'>) => Promise<UnitDef>
  addCategory: (name: Bilingual, parentId?: string) => Promise<Category>
  renameCategory: (id: string, name: Bilingual) => Promise<void>
  /** only an empty category (no products, no sub-categories) can be deleted */
  deleteCategory: (id: string) => Promise<boolean>
  /** browser preview only: add or remove stock in base units; untracked products are left alone (the database moves stock itself) */
  adjustStock: (productId: string, delta: number) => void
  /** browser preview only: a cost moved by a purchase, or a unit's content learnt from one */
  updateUnit: (productId: string, unitId: string, patch: Partial<ProductUnit>) => void
  /** stock as the database counts it after a sale, return or edit */
  setStock: (list: { productId: string; stock: number | null }[]) => void
  /** products as the database holds them after a purchase, a return or a count (stock, cost, unit content) */
  setProducts: (list: Product[]) => void
}

const localId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** the browser preview's base-unit change, worked out like the database does it (services/catalog.ts rebaseProduct) */
function rebasedLocally(p: Product, unitId: string, perOld: number | null): Product {
  const next = p.units.find((u) => u.id === unitId)
  if (!next) throw new Error('The unit was not found')
  const factorOf = (u: ProductUnit) => (u.id === unitId ? 1 : perOld === null || u.factor === null ? null : Math.round((u.factor * 1000) / perOld) / 1000)
  const convert = <T extends number | null | undefined>(q: T): T => (q === null || q === undefined || perOld === null ? q : (Math.round(q / perOld) as T))
  return {
    ...p,
    units: [next, ...p.units.filter((u) => u.id !== unitId)].map((u) => ({ ...u, factor: factorOf(u) })),
    stock: convert(p.stock),
    reorderAt: convert(p.reorderAt),
    updatedAt: new Date().toISOString()
  }
}

/**
 * The products, categories and units. In the desktop app they come from the
 * shop's database (phase 4.2, store/connect.ts) and every change is saved there
 * first; the browser preview keeps working on the demo catalogue alone.
 */
export const useCatalog = create<CatalogState>()((set, get) => ({
  products: seedProducts(),
  categories: [...demo.categories, ...DEMO_SUBS.map((c) => ({ id: c.id, name: c.name, parentId: c.parentId }))],
  unitDefs: BUILTIN_UNITS,
  saveProduct: async (p) => {
    let saved: Product
    if (hasDatabase) {
      const old = get().products.find((x) => x.id === p.id)
      const known = new Set(old?.units.map((u) => u.id))
      const { id, units, createdAt: _c, updatedAt: _u, ...rest } = p
      const r = await call('product.save', {
        ...rest,
        // the screens always hold the product's expiry date: none on screen means none in the database
        expiresOn: rest.expiresOn ?? null,
        id: old ? id : undefined,
        // units the screen just made get their id from the database
        units: units.map(({ id: unitId, ...u }) => (known.has(unitId) ? { ...u, id: unitId } : u)),
        opKey: localId('op')
      })
      saved = r.product
    } else {
      saved = { ...p, updatedAt: new Date().toISOString(), createdAt: p.createdAt ?? new Date().toISOString() }
    }
    set((s) => {
      const exists = s.products.some((x) => x.id === saved.id)
      return { products: exists ? s.products.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...s.products] }
    })
    return saved
  },
  rebase: async (productId, unitId, perOld) => {
    const saved = hasDatabase
      ? await call('product.rebase', { productId, unitId, ...(perOld ? { perOld } : {}), opKey: localId('op') })
      : rebasedLocally(get().products.find((x) => x.id === productId)!, unitId, perOld)
    set((s) => ({ products: s.products.map((x) => (x.id === saved.id ? saved : x)) }))
    return saved
  },
  setExpiry: async (productId, expiresOn, warnDays) => {
    const p = get().products.find((x) => x.id === productId)
    if (!p) throw new Error('The product was not found')
    const saved = hasDatabase ? await call('product.expiry', { productId, expiresOn, warnDays, opKey: localId('op') }) : { ...p, expiresOn: expiresOn ?? undefined, expiryWarnDays: warnDays, updatedAt: new Date().toISOString() }
    set((s) => ({ products: s.products.map((x) => (x.id === saved.id ? saved : x)) }))
    return saved
  },
  addUnitDef: async (d) => {
    const def: UnitDef = hasDatabase ? await call('unit.add', { name: d.name, saleType: d.saleType, symbol: d.symbol }) : { ...d, id: localId('ud') }
    set((s) => ({ unitDefs: [...s.unitDefs, def] }))
    return def
  },
  addCategory: async (name, parentId) => {
    const c: Category = hasDatabase ? await call('category.add', { name, parentId }) : { id: localId('cat'), name, parentId }
    set((s) => ({ categories: [...s.categories, c] }))
    return c
  },
  renameCategory: async (id, name) => {
    if (hasDatabase) await call('category.rename', { id, name })
    set((s) => ({ categories: s.categories.map((c) => (c.id === id ? { ...c, name } : c)) }))
  },
  deleteCategory: async (id) => {
    const s = get()
    if (s.products.some((p) => p.categoryId === id) || s.categories.some((c) => c.parentId === id)) return false
    if (hasDatabase) await call('category.delete', { id })
    set((x) => ({ categories: x.categories.filter((c) => c.id !== id) }))
    return true
  },
  adjustStock: (productId, delta) => set((s) => ({ products: s.products.map((p) => (p.id === productId && p.stock !== null ? { ...p, stock: p.stock + delta } : p)) })),
  setStock: (list) => {
    if (!list.length) return
    const next = new Map(list.map((x) => [x.productId, x.stock]))
    set((s) => ({ products: s.products.map((p) => (next.has(p.id) ? { ...p, stock: next.get(p.id)! } : p)) }))
  },
  setProducts: (list) => {
    if (!list.length) return
    const next = new Map(list.map((p) => [p.id, p]))
    set((s) => ({ products: s.products.map((p) => next.get(p.id) ?? p) }))
  },
  updateUnit: (productId, unitId, patch) => set((s) => ({ products: s.products.map((p) => (p.id === productId ? { ...p, units: p.units.map((u) => (u.id === unitId ? { ...u, ...patch } : u)) } : p)) }))
}))

/** main category of a product's category (itself when it is a main one) */
export const mainOf = (categories: Category[], id: string): Category | undefined => {
  const c = categories.find((x) => x.id === id)
  return c?.parentId ? categories.find((x) => x.id === c.parentId) : c
}
export const subOf = (categories: Category[], id: string): Category | undefined => {
  const c = categories.find((x) => x.id === id)
  return c?.parentId ? c : undefined
}

export const allBarcodes = (products: Product[], exceptProductId?: string): Map<string, Product> => {
  const m = new Map<string, Product>()
  for (const p of products) if (p.id !== exceptProductId) for (const u of p.units) if (u.barcode) m.set(u.barcode, p)
  return m
}

/**
 * Quantity in base (stock) units for a quantity of one of the product's units:
 * the base unit counts as is; another unit needs its known content, otherwise
 * null (we never invent a conversion).
 */
export function baseQty(productId: string, unit: { id?: string; name?: Bilingual }, qty: number): number | null {
  const p = useCatalog.getState().products.find((x) => x.id === productId)
  if (!p) return null
  const i = p.units.findIndex((u) => (unit.id ? u.id === unit.id : u.name.ar === unit.name?.ar))
  if (i === 0) return qty
  const u = p.units[i]
  return u?.factor ? qty * u.factor : null
}
