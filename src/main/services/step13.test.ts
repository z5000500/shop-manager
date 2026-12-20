import { describe, expect, it } from 'vitest'
import { addAccount } from './accounts'
import { addCategory, getCatalog, rebaseProduct, saveProduct, stockHistory } from './catalog'
import { addPurchase, addPurchaseReturn, cancelPurchase } from './purchases'
import { returnItems, sell } from './sales'
import { openShift } from './shifts'
import { testShop } from './testing'

/**
 * Making another unit the base (stock) unit (owner, 2026-11-27): «عيدروس» is
 * counted in packs of 100 g, a kilo holds 10 packs and a carton 24; the owner
 * wants the kilo to be the base unit.
 */
function shop(tracked = true) {
  const s = testShop()
  const c = addCategory(s.ctx, { name: { ar: 'حلويات', en: 'Sweets' } })
  const p = saveProduct(s.ctx, {
    name: { ar: 'عيدروس', en: 'Idroos' },
    categoryId: c.id,
    taxRate: 1500,
    stock: tracked ? 50_000 : null,
    reorderAt: tracked ? 20_000 : undefined,
    active: true,
    avgCost: true,
    units: [
      { name: { ar: '100 جرام', en: '100 g' }, saleType: 'piece', factor: 1, barcode: '6282000000016', price: 500, minPrice: 450, cost: 300 },
      { name: { ar: 'كيلو', en: 'Kilo' }, saleType: 'weight', factor: 10, barcode: '6282000000023', price: 4500, minPrice: 4000, cost: 3000 },
      { name: { ar: 'كرتون', en: 'Carton' }, saleType: 'piece', factor: 24, barcode: '6282000000030', price: 11_000, minPrice: 10_000, cost: 7000 }
    ]
  }).product
  const supplier = addAccount(s.ctx, { account: { type: 'creditor', currency: 'SAR' }, newContact: { name: 'مصنع الحلويات', kind: 'supplier', categoryId: 'suppliers' } })
  openShift(s.ctx, { openingFloat: 50_000 })
  const product = () => getCatalog(s.ctx).products.find((x) => x.id === p.id)!
  const unit = (ar: string) => p.units.find((u) => u.name.ar === ar)!.id
  return { ...s, p, supplier, product, pack: { productId: p.id, unitId: unit('100 جرام') }, kilo: { productId: p.id, unitId: unit('كيلو') }, carton: { productId: p.id, unitId: unit('كرتون') } }
}

describe('making another unit the base unit', () => {
  it('converts the stock, the reorder level and every content, and one stock line records it', () => {
    const s = shop()
    const after = rebaseProduct(s.ctx, { productId: s.p.id, unitId: s.kilo.unitId, perOld: 10 })
    expect(after.units.map((u) => [u.name.ar, u.factor])).toEqual([
      ['كيلو', 1],
      ['100 جرام', 0.1],
      ['كرتون', 2.4]
    ])
    // 50 packs = 5 kilos; reorder at 20 packs = 2 kilos
    expect(after.stock).toBe(5000)
    expect(after.reorderAt).toBe(2000)
    // prices and costs stay on their own units
    expect(after.units.map((u) => u.price)).toEqual([4500, 500, 11_000])
    const history = stockHistory(s.ctx, { productId: s.p.id })
    expect(history[0]).toMatchObject({ kind: 'unit', qty: -45_000, reason: '10 × 100 جرام = 1 كيلو', from: { name: { ar: '100 جرام', en: '100 g' }, saleType: 'piece' } })
    // the history still adds up to the stock on hand
    expect(history.reduce((a, m) => a + m.qty, 0)).toBe(5000)
  })

  it('after the change a sale of packs takes tenths of a kilo, and a return of an earlier invoice comes back in kilos', () => {
    const s = shop()
    const before = sell(s.ctx, { lines: [{ ...s.pack, qty: 2000, unitPrice: 500 }], discount: 0, payments: [{ method: 'cash', amount: 1000 }] })
    expect(s.product().stock).toBe(48_000)
    s.later(5)
    rebaseProduct(s.ctx, { productId: s.p.id, unitId: s.kilo.unitId, perOld: 10 })
    expect(s.product().stock).toBe(4800)
    sell(s.ctx, { lines: [{ ...s.pack, qty: 3000, unitPrice: 500 }], discount: 0, payments: [{ method: 'cash', amount: 1500 }] })
    expect(s.product().stock).toBe(4500)
    returnItems(s.ctx, { invoiceId: before.id, picks: [{ index: 0, qty: 1000, restock: 'sellable' }], refund: [{ method: 'cash', amount: 500 }], reason: 'غيّر رأيه' })
    expect(s.product().stock).toBe(4600)
  })

  it('a purchase entered before the change cannot be cancelled, but its goods can be returned; a later purchase cancels as usual', () => {
    const s = shop()
    const old = addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ ...s.pack, qty: 10_000, cost: 300 }], paid: [] })
    expect(s.product().stock).toBe(60_000)
    s.later(5)
    rebaseProduct(s.ctx, { productId: s.p.id, unitId: s.kilo.unitId, perOld: 10 })
    expect(s.product().stock).toBe(6000)
    expect(() => cancelPurchase(s.ctx, { id: old.id, reason: 'خطأ' })).toThrow(/base unit .* changed after this purchase/)
    expect(s.product().stock).toBe(6000)
    // a return counts with today's contents: 5 packs are half a kilo
    addPurchaseReturn(s.ctx, { supplierAccountId: s.supplier.id, purchaseId: old.id, date: '2026-11-04', lines: [{ ...s.pack, qty: 5000, cost: 300 }], reason: 'تالف' })
    expect(s.product().stock).toBe(5500)
    s.later(5)
    const fresh = addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ ...s.kilo, qty: 2000, cost: 3000 }], paid: [] })
    expect(s.product().stock).toBe(7500)
    cancelPurchase(s.ctx, { id: fresh.id, reason: 'خطأ' })
    expect(s.product().stock).toBe(5500)
  })

  it('refuses the unit that is already the base, a missing or zero content when stock is counted; a repeated request changes nothing twice', () => {
    const s = shop()
    expect(() => rebaseProduct(s.ctx, { productId: s.p.id, unitId: s.pack.unitId, perOld: 1 })).toThrow(/already the base/)
    expect(() => rebaseProduct(s.ctx, { productId: s.p.id, unitId: s.kilo.unitId })).toThrow(/Type how many/)
    expect(() => rebaseProduct(s.ctx, { productId: s.p.id, unitId: s.kilo.unitId, perOld: 0 })).toThrow(/more than zero/)
    expect(s.product().units[0].name.ar).toBe('100 جرام')
    rebaseProduct(s.ctx, { productId: s.p.id, unitId: s.kilo.unitId, perOld: 10, opKey: 'rb-1' })
    rebaseProduct(s.ctx, { productId: s.p.id, unitId: s.kilo.unitId, perOld: 10, opKey: 'rb-1' })
    expect(s.product().stock).toBe(5000)
    expect(stockHistory(s.ctx, { productId: s.p.id }).filter((m) => m.kind === 'unit')).toHaveLength(1)
  })

  it('a product that does not count stock may change its base unit without a content: the other contents are forgotten', () => {
    const s = shop(false)
    const after = rebaseProduct(s.ctx, { productId: s.p.id, unitId: s.carton.unitId })
    expect(after.units.map((u) => [u.name.ar, u.factor])).toEqual([
      ['كرتون', 1],
      ['100 جرام', null],
      ['كيلو', null]
    ])
    expect(after.stock).toBeNull()
    expect(stockHistory(s.ctx, { productId: s.p.id })).toHaveLength(0)
  })
})
