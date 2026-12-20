import { describe, expect, it } from 'vitest'
import { addAccount } from './accounts'
import { addCategory, adjustStockMany, getCatalog, listStockMoves, saveProduct } from './catalog'
import { addExpense, addExpenseCategory, expenseEntries } from './expenses'
import { addEmployee, entriesOf, updateEmployee } from './payroll'
import { addPurchase, addPurchaseReturn, cancelPurchase, getPurchases, purchaseEffects } from './purchases'
import { openShift } from './shifts'
import { testShop } from './testing'

/** phases 4.5-4.7: what the purchase, inventory, expense and salary screens get back from the database */

function shop() {
  const s = testShop()
  const c = addCategory(s.ctx, { name: { ar: 'مشروبات', en: 'Drinks' } })
  const make = (ar: string, barcode: string, stock: number | null) =>
    saveProduct(s.ctx, {
      name: { ar, en: ar },
      categoryId: c.id,
      taxRate: 1500,
      stock,
      active: true,
      avgCost: true,
      units: [
        { name: { ar: 'حبة', en: 'Piece' }, saleType: 'piece', factor: 1, barcode, price: 150, minPrice: 120, cost: 100 },
        { name: { ar: 'كرتون', en: 'Carton' }, saleType: 'piece', factor: null, barcode: `${barcode.slice(0, -1)}9`, price: 1500, minPrice: 1400, cost: 1100 }
      ]
    }).product
  const water = make('مياه', '6282000000016', 10_000)
  const juice = make('عصير', '6282000000023', 5_000)
  const bread = make('خبز', '6282000000030', null)
  const supplier = addAccount(s.ctx, { account: { type: 'creditor', currency: 'SAR' }, newContact: { name: 'شركة المياه', kind: 'supplier', categoryId: 'suppliers' } })
  return { ...s, water, juice, bread, supplier }
}

describe('purchases, as the screens see them', () => {
  it('a purchase gives back its debt and its products with the new stock, cost and unit content', () => {
    const s = shop()
    const p = addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ productId: s.water.id, unitId: s.water.units[1].id, qty: 2000, cost: 1560, factor: 12 }], paid: [] })
    const fx = purchaseEffects(s.db, { purchaseIds: [p.id], returnIds: [] })
    expect(fx.entries).toMatchObject([{ kind: 'debt', amount: 3120, ref: { type: 'purchase', number: 'P-0001' } }])
    expect(fx.products).toHaveLength(1)
    // 10 at 1.00 + 24 at 1.30 → (1000 + 3120) ÷ 34 = 1.21
    expect(fx.products[0]).toMatchObject({ id: s.water.id, stock: 34_000 })
    expect(fx.products[0].units[0].cost).toBe(121)
    expect(fx.products[0].units[1]).toMatchObject({ factor: 12, cost: 1452 })
  })

  it('a cancellation gives back both entries and says when it happened', () => {
    const s = shop()
    const p = addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ productId: s.water.id, unitId: s.water.units[0].id, qty: 5000, cost: 100 }], paid: [] })
    s.later(30)
    const cancelled = cancelPurchase(s.ctx, { id: p.id, reason: 'فاتورة مكررة' })
    expect(cancelled).toMatchObject({ status: 'cancelled', cancelReason: 'فاتورة مكررة', cancelledAt: '2026-11-04T08:30:00.000Z' })
    const fx = purchaseEffects(s.db, { purchaseIds: [p.id], returnIds: [] })
    expect(fx.entries.map((e) => e.kind).sort()).toEqual(['debt', 'payment'])
    expect(fx.products[0].stock).toBe(10_000)
    expect(getPurchases(s.ctx).purchases[0].cancelledAt).toBe('2026-11-04T08:30:00.000Z')
  })

  it('a cancellation takes the purchase back out of the cost', () => {
    const s = shop()
    const cost = () => getCatalog(s.ctx).products.find((p) => p.id === s.water.id)!.units[0].cost
    const line = (qty: number, c: number) => [{ productId: s.water.id, unitId: s.water.units[0].id, qty, cost: c }]
    // 10 at 1.00 + 20 at 1.30 → 1.20; cancelled at once → exactly 1.00 again
    const first = addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: line(20_000, 130), paid: [] })
    expect(cost()).toBe(120)
    cancelPurchase(s.ctx, { id: first.id, reason: 'مكررة' })
    expect(cost()).toBe(100)
    // two purchases, the older one cancelled later: its value leaves the average
    const a = addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: line(20_000, 130), paid: [] })
    addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: line(10_000, 160), paid: [] })
    // (30 × 1.20 + 10 × 1.60) ÷ 40 = 1.30
    expect(cost()).toBe(130)
    cancelPurchase(s.ctx, { id: a.id, reason: 'خطأ في الإدخال' })
    // (40 × 1.30 − 26.00) ÷ 20 = 1.30: what is left is 10 at 1.00 and 10 at 1.60
    expect(cost()).toBe(130)
    expect(getCatalog(s.ctx).products.find((p) => p.id === s.water.id)!.stock).toBe(20_000)
  })

  it('a return to the supplier gives back its deduction and the lower stock', () => {
    const s = shop()
    const r = addPurchaseReturn(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ productId: s.juice.id, unitId: s.juice.units[0].id, qty: 2000, cost: 100 }], reason: 'تالف' })
    const fx = purchaseEffects(s.db, { purchaseIds: [], returnIds: [r.id] })
    expect(fx.entries).toMatchObject([{ kind: 'payment', amount: 200, ref: { type: 'purchase-return', number: 'R-0001' } }])
    expect(fx.products).toMatchObject([{ id: s.juice.id, stock: 3_000 }])
  })
})

describe('a stock count', () => {
  it('saves all its differences in one step and gives back the new stock', () => {
    const s = shop()
    const r = adjustStockMany(s.ctx, {
      items: [
        { productId: s.water.id, qty: -1500, kind: 'count', reason: 'جرد' },
        { productId: s.juice.id, qty: 2000, kind: 'count', reason: 'جرد' }
      ],
      opKey: 'count-1'
    })
    expect(r.moves).toMatchObject([
      { productId: s.water.id, qty: -1500, kind: 'count' },
      { productId: s.juice.id, qty: 2000, kind: 'count' }
    ])
    expect(r.stock).toEqual([
      { productId: s.water.id, stock: 8_500 },
      { productId: s.juice.id, stock: 7_000 }
    ])
    // pressing «حفظ الجرد» twice saves once
    const again = adjustStockMany(s.ctx, { items: [{ productId: s.water.id, qty: -1500, kind: 'count', reason: 'جرد' }], opKey: 'count-1' })
    expect(again.moves.map((m) => m.id)).toEqual(r.moves.map((m) => m.id))
    expect(getCatalog(s.ctx).products.find((p) => p.id === s.water.id)!.stock).toBe(8_500)
    expect(listStockMoves(s.ctx, {})).toHaveLength(2)
  })

  it('saves nothing when one line is refused', () => {
    const s = shop()
    expect(() =>
      adjustStockMany(s.ctx, {
        items: [
          { productId: s.water.id, qty: -1000, kind: 'damaged', reason: 'كسر' },
          // an untracked product may start with a count (step 14), never with a removal
          { productId: s.bread.id, qty: -1000, kind: 'damaged', reason: 'تالف' }
        ]
      })
    ).toThrow(/does not track stock yet/)
    expect(getCatalog(s.ctx).products.find((p) => p.id === s.water.id)!.stock).toBe(10_000)
    expect(listStockMoves(s.ctx, {})).toHaveLength(0)
  })
})

describe('expenses and salaries, as the screens see them', () => {
  it('an expense on credit gives back its one debt; a cash one gives back none', () => {
    const s = shop()
    openShift(s.ctx, { openingFloat: 0 })
    const cat = addExpenseCategory(s.ctx, { name: { ar: 'كهرباء', en: 'Electricity' } })
    const onCredit = addExpense(s.ctx, { categoryId: cat.id, amount: 45_000, method: 'credit', accountId: s.supplier.id, date: '2026-11-04' })
    expect(expenseEntries(s.db, onCredit.id)).toMatchObject([{ kind: 'debt', amount: 45_000, ref: { type: 'expense', number: 'E-0001' } }])
    const cash = addExpense(s.ctx, { categoryId: cat.id, amount: 2_000, method: 'cash', date: '2026-11-04' })
    expect(expenseEntries(s.db, cash.id)).toEqual([])
  })

  it('a new employee whose first salary is due today comes back with it; a detail and the sign-in link can be cleared', () => {
    const s = shop()
    const e = addEmployee(s.ctx, { name: 'سالم', phone: '0500000000', salary: 300_000, startDate: '2026-10-04', firstPayDate: '2026-11-04', userId: s.ownerId })
    expect(entriesOf(s.ctx, e.id)).toMatchObject([{ kind: 'accrual', amount: 300_000, period: '2026-11' }])
    const changed = updateEmployee(s.ctx, { id: e.id, patch: { phone: '', userId: null, salary: 320_000 } })
    expect(changed).toMatchObject({ salary: 320_000 })
    expect(changed.phone).toBeUndefined()
    expect(changed.userId).toBeUndefined()
  })
})
