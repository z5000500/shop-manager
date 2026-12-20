import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { signedAmount } from '../../shared/payroll'
import * as t from '../db/schema'
import { addAccount, addTx, getAccounts } from './accounts'
import { addCategory, getCatalog, saveProduct } from './catalog'
import { addExpense, addExpenseCategory } from './expenses'
import { addEmployee, addPayroll, ensureAccruals, getPayroll, updateEmployee } from './payroll'
import { addPurchase, addPurchaseReturn, cancelPurchase, getPurchases } from './purchases'
import { closeShift, getShiftFigures, openShift } from './shifts'
import { testShop } from './testing'

function shop(avgCost = true) {
  const s = testShop()
  const c = addCategory(s.ctx, { name: { ar: 'مشروبات', en: 'Drinks' } })
  const water = saveProduct(s.ctx, {
    name: { ar: 'مياه', en: 'Water' },
    categoryId: c.id,
    taxRate: 1500,
    stock: 10_000,
    active: true,
    avgCost,
    units: [
      { name: { ar: 'حبة', en: 'Piece' }, saleType: 'piece', factor: 1, barcode: '6282000000016', price: 150, minPrice: 120, cost: 100 },
      { name: { ar: 'كرتون', en: 'Carton' }, saleType: 'piece', factor: null, barcode: '6282000000023', price: 1500, minPrice: 1400, cost: 1100 }
    ]
  }).product
  const supplier = addAccount(s.ctx, { account: { type: 'creditor', currency: 'SAR' }, newContact: { name: 'شركة المياه', kind: 'supplier', categoryId: 'suppliers' } })
  const shift = openShift(s.ctx, { openingFloat: 50_000 })
  const product = () => getCatalog(s.ctx).products.find((p) => p.id === water.id)!
  const balance = () => s.db.select().from(t.accounts).where(eq(t.accounts.id, supplier.id)).get()!.balance
  return { ...s, water, supplier, shift, product, balance, piece: { productId: water.id, unitId: water.units[0].id }, carton: { productId: water.id, unitId: water.units[1].id } }
}

describe('purchases', () => {
  it('only the unpaid part becomes a debt on the supplier; stock comes in; cash paid leaves the drawer', () => {
    const s = shop()
    const p = addPurchase(s.ctx, { supplierAccountId: s.supplier.id, supplierRef: 'INV-77', date: '2026-11-04', lines: [{ ...s.piece, qty: 20_000, cost: 120 }], paid: [{ method: 'cash', amount: 1000 }] })
    expect(p).toMatchObject({ number: 'P-0001', total: 2400, credit: 1400, status: 'received' })
    expect(p.net + p.tax).toBe(2400)
    expect(s.balance()).toBe(1400)
    expect(getAccounts(s.ctx).transactions).toMatchObject([{ kind: 'debt', amount: 1400, ref: { type: 'purchase', number: 'P-0001' } }])
    expect(s.product().stock).toBe(30_000)
    expect(getShiftFigures(s.ctx, { shiftId: s.shift.id }).purchasesPaidCash).toBe(1000)
    expect(() => addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ ...s.piece, qty: 1000, cost: 100 }], paid: [{ method: 'cash', amount: 200 }] })).toThrow(/More was paid/)
  })

  it('a line total typed from the supplier invoice is kept exactly; one that does not match the quantity and cost is refused', () => {
    const s = shop()
    // 3 pieces for 10.00: cost 3.33 a piece, the line still 10.00 as on the paper
    const p = addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ ...s.piece, qty: 3000, cost: 333, gross: 1000 }], paid: [] })
    expect(p.lines[0]).toMatchObject({ cost: 333, gross: 1000 })
    expect(p.lines[0].net + p.lines[0].tax).toBe(1000)
    expect(p.total).toBe(1000)
    expect(s.balance()).toBe(1000)
    expect(() => addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ ...s.piece, qty: 3000, cost: 333, gross: 1100 }], paid: [] })).toThrow(/does not match/)
  })

  it('weighted average: 10 at 1.00 + 20 at 1.30 → 1.20 a piece; a carton whose content is typed follows', () => {
    const s = shop()
    addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ ...s.piece, qty: 20_000, cost: 130 }], paid: [] })
    expect(s.product().units[0].cost).toBe(120)
    // 2 cartons of 12 at 13.20 (1.10 a piece): content typed now and kept on the product
    addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ ...s.carton, qty: 2000, cost: 1320, factor: 12 }], paid: [] })
    const p = s.product()
    expect(p.stock).toBe(54_000)
    // (30 × 1.20 + 24 × 1.10) ÷ 54 = 1.1556 → 1.16
    expect(p.units[0].cost).toBe(116)
    expect(p.units[1]).toMatchObject({ factor: 12, cost: 1392 })
    expect(s.db.select().from(t.priceChanges).where(eq(t.priceChanges.source, 'purchase')).all().length).toBeGreaterThan(0)
  })

  it('«متوسط التكلفة» off: the cost stays exactly as typed, whatever the purchase price', () => {
    const off = shop(false)
    addPurchase(off.ctx, { supplierAccountId: off.supplier.id, date: '2026-11-04', lines: [{ ...off.piece, qty: 10_000, cost: 200 }], paid: [] })
    expect(off.product().units[0].cost).toBe(100)
    expect(off.product().stock).toBe(20_000)
  })

  it('a supplier in another currency never moves the shop’s costs', () => {
    const s = shop()
    const usd = addAccount(s.ctx, { account: { type: 'creditor', currency: 'USD' }, newContact: { name: 'Import Co', kind: 'company', categoryId: 'suppliers' } })
    const p = addPurchase(s.ctx, { supplierAccountId: usd.id, date: '2026-11-04', lines: [{ ...s.piece, qty: 10_000, cost: 40 }], paid: [] })
    expect(p.currency).toBe('USD')
    expect(s.product().units[0].cost).toBe(100)
    expect(s.product().stock).toBe(20_000)
  })

  it('cancelling takes the stock out and the unpaid part off the balance, with the reason', () => {
    const s = shop()
    const p = addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ ...s.piece, qty: 5000, cost: 100 }], paid: [{ method: 'transfer', amount: 100 }] })
    expect(() => cancelPurchase(s.ctx, { id: p.id, reason: ' ' })).toThrow(/reason/)
    const c = cancelPurchase(s.ctx, { id: p.id, reason: 'فاتورة مكررة' })
    expect(c).toMatchObject({ status: 'cancelled', cancelReason: 'فاتورة مكررة' })
    expect(s.balance()).toBe(0)
    expect(s.product().stock).toBe(10_000)
    expect(() => s.db.delete(t.purchases).run()).toThrow(/never deleted/)
  })

  it('paying a supplier in cash from the drawer lowers the balance once and shows in the closing', () => {
    const s = shop()
    addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ ...s.piece, qty: 10_000, cost: 100 }], paid: [] })
    addTx(s.ctx, { accountId: s.supplier.id, kind: 'payment', amount: 600, date: '2026-11-04', method: 'cash' })
    addTx(s.ctx, { accountId: s.supplier.id, kind: 'payment', amount: 400, date: '2026-11-04', method: 'transfer' })
    expect(s.balance()).toBe(0)
    const fig = getShiftFigures(s.ctx, { shiftId: s.shift.id })
    expect(fig.supplierPaidCash).toBe(600)
    expect(fig.expected).toBe(50_000 - 600)
  })

  it('a return deducts its whole value from the supplier and takes the goods out of stock', () => {
    const s = shop()
    const p = addPurchase(s.ctx, { supplierAccountId: s.supplier.id, date: '2026-11-04', lines: [{ ...s.piece, qty: 10_000, cost: 100 }], paid: [] })
    const r = addPurchaseReturn(s.ctx, { supplierAccountId: s.supplier.id, purchaseId: p.id, date: '2026-11-04', lines: [{ ...s.piece, qty: 3000, cost: 100 }], reason: 'منتهي' })
    expect(r).toMatchObject({ number: 'R-0001', total: 300, purchaseNumber: 'P-0001' })
    expect(s.balance()).toBe(700)
    expect(s.product().stock).toBe(17_000)
    expect(getPurchases(s.ctx).purchaseReturns).toHaveLength(1)
    expect(() => cancelPurchase(s.ctx, { id: p.id, reason: 'x' })).toThrow(/already returned/)
  })
})

describe('expenses', () => {
  it('cash today comes out of the drawer in the shift; on credit it is one debt on a creditor account', () => {
    const s = shop()
    const bags = addExpenseCategory(s.ctx, { name: { ar: 'أكياس', en: 'Bags' } })
    const withdrawal = addExpenseCategory(s.ctx, { name: { ar: 'سحب المدير', en: 'Owner withdrawal' } })
    addExpense(s.ctx, { categoryId: bags.id, amount: 1500, method: 'cash', date: '2026-11-04' })
    addExpense(s.ctx, { categoryId: withdrawal.id, amount: 20_000, method: 'cash', date: '2026-11-04', note: 'سحب' })
    const e = addExpense(s.ctx, { categoryId: bags.id, amount: 3000, method: 'credit', accountId: s.supplier.id, date: '2026-11-04' })
    expect(e.number).toBe('E-0003')
    expect(s.balance()).toBe(3000)
    const fig = getShiftFigures(s.ctx, { shiftId: s.shift.id })
    expect(fig.expensesCash).toBe(21_500)
    expect(fig.expensesOther).toBe(3000)
    expect(() => addExpense(s.ctx, { categoryId: bags.id, amount: 100, method: 'credit', date: '2026-11-04' })).toThrow(/Choose the account/)
    // the closing adds what was paid out back to what was counted
    const closed = closeShift(s.ctx, { shiftId: s.shift.id, entered: { cash: 0, mada: null, transfer: null }, note: 'تجربة' })
    expect(closed.closing).toMatchObject({ difference: 21_500, adjust: { expenses: 21_500 } })
  })
})

describe('salaries', () => {
  it('recorded on the first salary day and the same day every month, once; days the app was closed are caught up', () => {
    const s = shop()
    const e = addEmployee(s.ctx, { name: 'أحمد سالم', salary: 300_000, startDate: '2026-09-04', firstPayDate: '2026-09-04' })
    // 4 Sep, 4 Oct, 4 Nov
    let entries = getPayroll(s.ctx).payroll.filter((p) => p.kind === 'accrual')
    expect(entries.map((p) => p.period)).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(ensureAccruals(s.ctx)).toBe(0)
    // the app stays closed until 5 January
    s.setClock('2027-01-05T09:00:00.000Z')
    expect(ensureAccruals(s.ctx)).toBe(2)
    entries = getPayroll(s.ctx).payroll.filter((p) => p.kind === 'accrual')
    expect(entries.map((p) => p.period)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01'])
    expect(entries.every((p) => p.employeeId === e.id && p.amount === 300_000)).toBe(true)
  })

  it('no salary for a pay day inside a pause', () => {
    const s = shop()
    const e = addEmployee(s.ctx, { name: 'يوسف', salary: 200_000, startDate: '2026-10-10', firstPayDate: '2026-10-10' })
    updateEmployee(s.ctx, { id: e.id, patch: { pauses: [{ from: '2026-11-01', to: '2026-12-31', reason: 'إجازة بدون راتب' }] } })
    s.setClock('2027-01-15T09:00:00.000Z')
    ensureAccruals(s.ctx)
    expect(getPayroll(s.ctx).payroll.map((p) => p.period)).toEqual(['2026-10', '2027-01'])
  })

  it('salary and bonus are owed (negative), payment and deduction bring it to zero; a deduction needs a reason', () => {
    const s = shop()
    const e = addEmployee(s.ctx, { name: 'أحمد', salary: 300_000, startDate: '2026-11-04', firstPayDate: '2026-11-04' })
    addPayroll(s.ctx, { employeeId: e.id, kind: 'bonus', amount: 20_000, date: '2026-11-04' })
    expect(() => addPayroll(s.ctx, { employeeId: e.id, kind: 'deduction', amount: 10_000, date: '2026-11-04' })).toThrow(/reason/)
    addPayroll(s.ctx, { employeeId: e.id, kind: 'deduction', amount: 10_000, date: '2026-11-04', note: 'غياب يوم' })
    addPayroll(s.ctx, { employeeId: e.id, kind: 'payment', amount: 310_000, date: '2026-11-04', method: 'cash' })
    const owed = getPayroll(s.ctx).payroll.reduce((b, p) => b + signedAmount(p), 0)
    expect(owed).toBe(0)
    expect(getShiftFigures(s.ctx, { shiftId: s.shift.id }).payrollCash).toBe(310_000)
    expect(() => updateEmployee(s.ctx, { id: e.id, patch: { firstPayDate: '2026-11-10' } })).toThrow(/cannot change/)
  })
})
