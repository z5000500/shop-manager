import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { isEan13 } from '../../shared/barcode'
import * as t from '../db/schema'
import { addAccount, addTx, deleteAccount, deleteTx, getAccounts, postDocumentEntry, updateAccount, updateTx } from './accounts'
import { addCategory, adjustStock, deleteCategory, getCatalog, saveProduct, type ProductInput } from './catalog'
import { getShiftFigures, openShift } from './shifts'
import { getShop, saveSetting, saveShopCard } from './shop'
import { testShop } from './testing'

const milk = (categoryId: string, extra: Partial<ProductInput> = {}): ProductInput => ({
  name: { ar: 'حليب طازج 1 لتر', en: 'Fresh milk 1 L' },
  categoryId,
  taxRate: 1500,
  stock: 24_000,
  reorderAt: 6_000,
  quick: true,
  active: true,
  avgCost: true,
  priceEntry: 'inclusive',
  units: [
    { name: { ar: 'حبة', en: 'Piece' }, saleType: 'piece', defId: 'piece', factor: 1, barcode: '6281234567890', price: 650, minPrice: 600, cost: 520 },
    { name: { ar: 'كرتون', en: 'Carton' }, saleType: 'piece', defId: 'carton', factor: null, price: 7200, minPrice: 7000, cost: 6000 }
  ],
  ...extra
})

describe('shop card and settings', () => {
  it('saves only what changed and logs the old value', () => {
    const s = testShop()
    const card = saveShopCard(s.ctx, { name: { ar: 'تموينات الريّان', en: 'Al Rayyan Grocery' }, vatNumber: '300123456700003', closingTime: '02:00' })
    expect(card).toMatchObject({ name: { ar: 'تموينات الريّان' }, vatNumber: '300123456700003', closingTime: '02:00', taxRate: 1500 })
    saveShopCard(s.ctx, { vatNumber: '300123456700003' })
    const edits = s.db.select().from(t.auditLog).where(eq(t.auditLog.action, 'shop.edit')).all()
    expect(edits).toHaveLength(1)
    expect(JSON.parse(edits[0].before!)).toEqual({ nameAr: '', nameEn: '', vatNumber: '', closingTime: '00:00' })
  })

  it('refuses an impossible VAT rate or end-of-day time', () => {
    const s = testShop()
    expect(() => saveShopCard(s.ctx, { taxRate: 20000 })).toThrow(/VAT rate/)
    expect(() => saveShopCard(s.ctx, { closingTime: '25:00' })).toThrow(/end of the business day/)
  })

  it('keeps settings as values the screens own', () => {
    const s = testShop()
    saveSetting(s.ctx, { key: 'avgCostDefault', value: false })
    saveSetting(s.ctx, { key: 'receipt', value: { width: 80, blocks: [] } })
    expect(getShop(s.ctx).settings).toEqual({ avgCostDefault: false, receipt: { width: 80, blocks: [] } })
  })
})

describe('products', () => {
  it('saves a product with its units, gives a unit without a barcode an internal one, and records the opening stock', () => {
    const s = testShop()
    const dairy = addCategory(s.ctx, { name: { ar: 'ألبان', en: 'Dairy' } })
    const { product, generated } = saveProduct(s.ctx, milk(dairy.id))
    expect(product.units.map((u) => u.name.ar)).toEqual(['حبة', 'كرتون'])
    expect(product.units[0]).toMatchObject({ factor: 1, barcode: '6281234567890', price: 650, cost: 520 })
    expect(generated).toHaveLength(1)
    expect(generated[0].barcode.startsWith('20')).toBe(true)
    expect(isEan13(generated[0].barcode)).toBe(true)
    expect(product.units[1].barcode).toBe(generated[0].barcode)
    expect(product.stock).toBe(24_000)
    expect(s.db.select().from(t.stockMoves).all()).toMatchObject([{ kind: 'opening', qty: 24_000, unitCost: 520 }])
  })

  it('never gives the same barcode to two products', () => {
    const s = testShop()
    const c = addCategory(s.ctx, { name: { ar: 'ألبان', en: 'Dairy' } })
    saveProduct(s.ctx, milk(c.id))
    expect(() => saveProduct(s.ctx, milk(c.id, { name: { ar: 'لبن', en: 'Laban' } }))).toThrow(/already belongs to another product/)
  })

  it('logs price and cost changes and keeps a removed unit for old invoices', () => {
    const s = testShop()
    const c = addCategory(s.ctx, { name: { ar: 'ألبان', en: 'Dairy' } })
    const { product } = saveProduct(s.ctx, milk(c.id))
    s.later(60)
    const edited = saveProduct(s.ctx, { ...product, units: [{ ...product.units[0], price: 700 }] }).product
    expect(edited.units).toHaveLength(1)
    expect(edited.stock).toBe(24_000)
    expect(s.db.select().from(t.priceChanges).all()).toMatchObject([{ field: 'price', oldValue: 650, newValue: 700, source: 'edit' }])
    expect(s.db.select().from(t.productUnits).all().filter((u) => u.removedAt)).toHaveLength(1)
  })

  it('saves once when the button is pressed twice', () => {
    const s = testShop()
    const c = addCategory(s.ctx, { name: { ar: 'ألبان', en: 'Dairy' } })
    const a = saveProduct(s.ctx, { ...milk(c.id), opKey: 'k-1' })
    const b = saveProduct(s.ctx, { ...milk(c.id), opKey: 'k-1' })
    expect(b.product.id).toBe(a.product.id)
    expect(getCatalog(s.ctx).products).toHaveLength(1)
  })

  it('deletes only an empty category', () => {
    const s = testShop()
    const c = addCategory(s.ctx, { name: { ar: 'ألبان', en: 'Dairy' } })
    const sub = addCategory(s.ctx, { name: { ar: 'أجبان', en: 'Cheese' }, parentId: c.id })
    expect(() => addCategory(s.ctx, { name: { ar: 'x', en: 'x' }, parentId: sub.id })).toThrow(/sub-category/)
    expect(() => deleteCategory(s.ctx, { id: c.id })).toThrow(/sub-categories/)
    deleteCategory(s.ctx, { id: sub.id })
    saveProduct(s.ctx, milk(c.id))
    expect(() => deleteCategory(s.ctx, { id: c.id })).toThrow(/still has products/)
  })

  it('changes stock only through a movement with a reason', () => {
    const s = testShop()
    const c = addCategory(s.ctx, { name: { ar: 'ألبان', en: 'Dairy' } })
    const { product } = saveProduct(s.ctx, milk(c.id))
    expect(() => adjustStock(s.ctx, { productId: product.id, qty: -2000, kind: 'damaged', reason: '  ' })).toThrow(/reason/)
    const move = adjustStock(s.ctx, { productId: product.id, qty: -2000, kind: 'damaged', reason: 'كسر' })
    expect(move).toMatchObject({ qty: -2000, kind: 'damaged', reason: 'كسر' })
    expect(getCatalog(s.ctx).products[0].stock).toBe(22_000)
    const untracked = saveProduct(s.ctx, { ...milk(c.id), name: { ar: 'خبز', en: 'Bread' }, stock: null, units: [{ ...milk(c.id).units[0], barcode: '6280000000001' }] }).product
    // an untracked product starts with a count only (step 14), never with a removal
    expect(() => adjustStock(s.ctx, { productId: untracked.id, qty: -1000, kind: 'damaged', reason: 'كسر' })).toThrow(/does not track stock yet/)
  })
})

describe('accounts and debts (Tijarty rules)', () => {
  const open = () => {
    const s = testShop()
    const acc = addAccount(s.ctx, { account: { type: 'debtor', currency: 'SAR', openingBalance: { amount: 10_000, date: '2026-11-01' } }, newContact: { name: 'سالم العتيبي', kind: 'customer', phone: '0551112233', categoryId: 'customers' } })
    return { ...s, acc }
  }
  const balance = (s: ReturnType<typeof open>) => s.db.select().from(t.accounts).where(eq(t.accounts.id, s.acc.id)).get()!.balance

  it('balance = opening + debts − payments, recounted on every change', () => {
    const s = open()
    openShift(s.ctx, { openingFloat: 0 })
    addTx(s.ctx, { accountId: s.acc.id, kind: 'debt', amount: 5_000, date: '2026-11-03' })
    const pay = addTx(s.ctx, { accountId: s.acc.id, kind: 'payment', amount: 3_000, date: '2026-11-04', method: 'cash' })
    expect(balance(s)).toBe(12_000)
    updateTx(s.ctx, { id: pay.id, patch: { amount: 4_000 } })
    expect(balance(s)).toBe(11_000)
    deleteTx(s.ctx, { id: pay.id })
    expect(balance(s)).toBe(15_000)
    expect(getAccounts(s.ctx).transactions).toHaveLength(1)
    // the deleted entry stays in the database, marked
    expect(s.db.select().from(t.accountTx).all()).toHaveLength(2)
  })

  it('cash received today needs an open shift; an entry for an earlier day is history and in no closing', () => {
    const s = open()
    expect(() => addTx(s.ctx, { accountId: s.acc.id, kind: 'payment', amount: 1_000, date: '2026-11-04', method: 'cash' })).toThrow(/Open a shift first/)
    // copied from the paper notebook: dated last week, no shift needed
    addTx(s.ctx, { accountId: s.acc.id, kind: 'payment', amount: 1_000, date: '2026-10-28', method: 'cash' })
    const shift = openShift(s.ctx, { openingFloat: 0 })
    addTx(s.ctx, { accountId: s.acc.id, kind: 'payment', amount: 2_000, date: '2026-11-04', method: 'cash' })
    addTx(s.ctx, { accountId: s.acc.id, kind: 'payment', amount: 500, date: '2026-10-30', method: 'cash' })
    expect(getShiftFigures(s.ctx, { shiftId: shift.id }).collections.cash).toBe(2_000)
    expect(balance(s)).toBe(6_500)
  })

  it('refuses a future date, a zero amount and a second account of the same kind and currency', () => {
    const s = open()
    expect(() => addTx(s.ctx, { accountId: s.acc.id, kind: 'debt', amount: 100, date: '2026-11-05' })).toThrow(/future/)
    expect(() => addTx(s.ctx, { accountId: s.acc.id, kind: 'debt', amount: 0, date: '2026-11-04' })).toThrow(/more than zero/)
    expect(() => addAccount(s.ctx, { account: { contactId: s.acc.contactId, type: 'debtor', currency: 'SAR' } })).toThrow(/already has an account/)
    // the same person may also be a creditor, kept apart
    expect(addAccount(s.ctx, { account: { contactId: s.acc.contactId, type: 'creditor', currency: 'SAR' } }).type).toBe('creditor')
  })

  it('an entry made by a document changes only with its document', () => {
    const s = open()
    s.db.transaction((tx) => postDocumentEntry(tx, s.ctx, { accountId: s.acc.id, kind: 'debt', amount: 2_500, date: '2026-11-04T09:00:00.000Z', refType: 'invoice', refId: 'i1', refNumber: '000001' }))
    const entry = getAccounts(s.ctx).transactions[0]
    expect(entry.ref).toEqual({ type: 'invoice', number: '000001' })
    expect(() => updateTx(s.ctx, { id: entry.id, patch: { amount: 1 } })).toThrow(/belongs to invoice/)
    expect(() => deleteTx(s.ctx, { id: entry.id })).toThrow(/belongs to invoice/)
  })

  it('keeps the kind and currency once there are entries; a deleted account is kept, hidden', () => {
    const s = open()
    addTx(s.ctx, { accountId: s.acc.id, kind: 'debt', amount: 100, date: '2026-11-04' })
    expect(() => updateAccount(s.ctx, { id: s.acc.id, patch: { currency: 'USD' } })).toThrow(/cannot change/)
    expect(updateAccount(s.ctx, { id: s.acc.id, patch: { creditLimit: 50_000 } }).creditLimit).toBe(50_000)
    deleteAccount(s.ctx, { id: s.acc.id })
    const all = getAccounts(s.ctx)
    expect(all.accounts).toHaveLength(0)
    expect(all.deletedAccounts[0].id).toBe(s.acc.id)
    expect(() => addTx(s.ctx, { accountId: s.acc.id, kind: 'debt', amount: 100, date: '2026-11-04' })).toThrow(/deleted/)
  })
})
