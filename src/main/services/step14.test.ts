import { describe, expect, it } from 'vitest'
import { addCategory, adjustStockMany, getCatalog, saveProduct, stockHistory, type ProductInput } from './catalog'
import { sell } from './sales'
import { openShift } from './shifts'
import { testShop } from './testing'

/**
 * Untracked products on the inventory page (owner, 2026-11-28): every product
 * shows there, «غير متتبع» ones too, and the first count of one starts
 * counting its stock. The product form may start it too, with the quantity
 * typed when tracking is switched on.
 */
function shop() {
  const s = testShop()
  const c = addCategory(s.ctx, { name: { ar: 'مخبوزات', en: 'Bakery' } })
  const input = (ar: string, barcode: string, stock: number | null): ProductInput => ({
    name: { ar, en: ar },
    categoryId: c.id,
    taxRate: 1500,
    stock,
    active: true,
    avgCost: true,
    units: [{ name: { ar: 'حبة', en: 'Piece' }, saleType: 'piece', factor: 1, barcode, price: 200, minPrice: 200, cost: 120 }]
  })
  const bread = saveProduct(s.ctx, input('خبز', '6280000000101', null)).product
  const milk = saveProduct(s.ctx, input('حليب', '6280000000102', 10_000)).product
  openShift(s.ctx, { openingFloat: 0 })
  const stockOf = (id: string) => getCatalog(s.ctx).products.find((p) => p.id === id)!.stock
  return { ...s, input, bread, milk, stockOf }
}

describe('untracked products start counting with their first count', () => {
  it('a count of 12 starts the stock at 12 with one count line', () => {
    const s = shop()
    expect(s.stockOf(s.bread.id)).toBeNull()
    const r = adjustStockMany(s.ctx, { items: [{ productId: s.bread.id, qty: 12_000, kind: 'count', reason: 'بدء التتبع' }] })
    expect(r.stock).toEqual([{ productId: s.bread.id, stock: 12_000 }])
    expect(r.moves).toHaveLength(1)
    expect(r.moves[0]).toMatchObject({ productId: s.bread.id, qty: 12_000, kind: 'count', reason: 'بدء التتبع' })
    expect(s.stockOf(s.bread.id)).toBe(12_000)
    const history = stockHistory(s.ctx, { productId: s.bread.id })
    expect(history.reduce((a, m) => a + m.qty, 0)).toBe(12_000)
    // from now on a sale takes from it
    sell(s.ctx, { lines: [{ productId: s.bread.id, unitId: s.bread.units[0].id, qty: 3000, unitPrice: 200 }], discount: 0, payments: [{ method: 'cash', amount: 600 }] })
    expect(s.stockOf(s.bread.id)).toBe(9000)
  })

  it('a count of zero starts tracking with no line', () => {
    const s = shop()
    const r = adjustStockMany(s.ctx, { items: [{ productId: s.bread.id, qty: 0, kind: 'count', reason: 'بدء التتبع' }], opKey: 'zero-1' })
    expect(r.moves).toEqual([])
    expect(r.stock).toEqual([{ productId: s.bread.id, stock: 0 }])
    expect(stockHistory(s.ctx, { productId: s.bread.id })).toEqual([])
    // sent twice (a double click): the same answer, nothing more
    expect(adjustStockMany(s.ctx, { items: [{ productId: s.bread.id, qty: 0, kind: 'count', reason: 'بدء التتبع' }], opKey: 'zero-1' }).stock).toEqual([{ productId: s.bread.id, stock: 0 }])
  })

  it('a stock count can hold tracked and untracked products together, all or nothing', () => {
    const s = shop()
    const r = adjustStockMany(s.ctx, {
      items: [
        { productId: s.milk.id, qty: -2000, kind: 'count', reason: 'جرد' },
        { productId: s.bread.id, qty: 5000, kind: 'count', reason: 'جرد' }
      ]
    })
    expect(r.stock).toEqual([
      { productId: s.milk.id, stock: 8000 },
      { productId: s.bread.id, stock: 5000 }
    ])
    // one wrong line refuses the whole count
    const loaf = saveProduct(s.ctx, s.input('صامولي', '6280000000103', null)).product
    expect(() =>
      adjustStockMany(s.ctx, {
        items: [
          { productId: s.milk.id, qty: 1000, kind: 'count', reason: 'جرد' },
          { productId: loaf.id, qty: -1000, kind: 'count', reason: 'جرد' }
        ]
      })
    ).toThrow(/below zero/)
    expect(s.stockOf(s.milk.id)).toBe(8000)
    expect(s.stockOf(loaf.id)).toBeNull()
  })

  it('damage or another removal needs a count first', () => {
    const s = shop()
    expect(() => adjustStockMany(s.ctx, { items: [{ productId: s.bread.id, qty: -1000, kind: 'damaged', reason: 'تالف' }] })).toThrow(/count it first/)
    expect(() => adjustStockMany(s.ctx, { items: [{ productId: s.bread.id, qty: 1000, kind: 'other', reason: 'x' }] })).toThrow(/count it first/)
    // a tracked product still refuses a change of nothing
    expect(() => adjustStockMany(s.ctx, { items: [{ productId: s.milk.id, qty: 0, kind: 'count', reason: 'جرد' }] })).toThrow(/cannot be zero/)
  })
})

describe('the product form starts tracking with the quantity typed', () => {
  it('switching tracking on keeps the typed quantity as the opening stock', () => {
    const s = shop()
    const saved = saveProduct(s.ctx, { ...s.input('خبز', '6280000000101', 7000), id: s.bread.id, units: [{ ...s.bread.units[0] }] }).product
    expect(saved.stock).toBe(7000)
    const history = stockHistory(s.ctx, { productId: s.bread.id })
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({ kind: 'opening', qty: 7000 })
  })

  it('a tracked quantity is never set by the form', () => {
    const s = shop()
    const saved = saveProduct(s.ctx, { ...s.input('حليب', '6280000000102', 99_000), id: s.milk.id, units: [{ ...s.milk.units[0] }] }).product
    expect(saved.stock).toBe(10_000)
    expect(stockHistory(s.ctx, { productId: s.milk.id })).toHaveLength(1)
  })
})
