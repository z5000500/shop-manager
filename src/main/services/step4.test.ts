import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import * as t from '../db/schema'
import { addAccount, addTx, getAccounts } from './accounts'
import { addCategory, getCatalog, saveProduct } from './catalog'
import { cancelInvoice, getSales, replaceInvoice, reprint, returnItems, sell, type SaleInput } from './sales'
import { closeShift, correctClosing, getShiftFigures, getShifts, openShift } from './shifts'
import { saveSetting } from './shop'
import { testShop } from './testing'

/** a shop with two products, a customer account and an open shift with 500.00 in the drawer */
function shopWithStock() {
  const s = testShop()
  const c = addCategory(s.ctx, { name: { ar: 'ألبان', en: 'Dairy' } })
  const milk = saveProduct(s.ctx, {
    name: { ar: 'حليب', en: 'Milk' },
    categoryId: c.id,
    taxRate: 1500,
    stock: 50_000,
    active: true,
    units: [
      { name: { ar: 'حبة', en: 'Piece' }, saleType: 'piece', factor: 1, barcode: '6281000000011', price: 650, minPrice: 600, cost: 500 },
      { name: { ar: 'كرتون', en: 'Carton' }, saleType: 'piece', factor: 12, barcode: '6281000000028', price: 7200, minPrice: 7000, cost: 6000 }
    ]
  }).product
  const dates = saveProduct(s.ctx, {
    name: { ar: 'تمر سكري', en: 'Sukkari dates' },
    categoryId: c.id,
    taxRate: 1500,
    stock: 10_000,
    active: true,
    units: [{ name: { ar: 'كيلو', en: 'Kilogram' }, saleType: 'weight', factor: 1, barcode: '6281000000035', price: 3200, minPrice: 3000, cost: 2400 }]
  }).product
  const customer = addAccount(s.ctx, { account: { type: 'debtor', currency: 'SAR' }, newContact: { name: 'سالم', kind: 'customer', categoryId: 'customers' } })
  const shift = openShift(s.ctx, { openingFloat: 50_000 })
  const piece = { productId: milk.id, unitId: milk.units[0].id }
  const carton = { productId: milk.id, unitId: milk.units[1].id }
  const kilo = { productId: dates.id, unitId: dates.units[0].id }
  const stock = (id: string) => getCatalog(s.ctx).products.find((p) => p.id === id)!.stock
  const balance = () => s.db.select().from(t.accounts).where(eq(t.accounts.id, customer.id)).get()!.balance
  return { ...s, milk, dates, customer, shift, piece, carton, kilo, stock, balance }
}

const cashSale = (lines: SaleInput['lines'], total: number, extra: Partial<SaleInput> = {}): SaleInput => ({ lines, discount: 0, payments: [{ method: 'cash', amount: total }], ...extra })

describe('selling', () => {
  it('a cash sale: totals from the shelf prices, stock out, one invoice in the open shift', () => {
    const s = shopWithStock()
    const inv = sell(s.ctx, cashSale([{ ...s.piece, qty: 3000, unitPrice: 650 }, { ...s.kilo, qty: 750, unitPrice: 3200 }], 1950 + 2400, { tendered: 5000 }))
    expect(inv).toMatchObject({ number: '000001', total: 4350, status: 'paid', tendered: 5000, change: 650 })
    expect(inv.net + inv.tax).toBe(4350)
    expect(inv.lines.map((l) => [l.gross, l.net + l.tax])).toEqual([
      [1950, 1950],
      [2400, 2400]
    ])
    expect(s.stock(s.milk.id)).toBe(47_000)
    expect(s.stock(s.dates.id)).toBe(9_250)
    expect(s.db.select().from(t.invoices).get()!.shiftId).toBe(s.shift.id)
  })

  it('a carton takes twelve pieces out of stock', () => {
    const s = shopWithStock()
    sell(s.ctx, cashSale([{ ...s.carton, qty: 2000, unitPrice: 7200 }], 14_400))
    expect(s.stock(s.milk.id)).toBe(26_000)
  })

  it('card, mixed and credit: payments must add up; the credit part is one debt linked to the invoice', () => {
    const s = shopWithStock()
    const line = [{ ...s.piece, qty: 10_000, unitPrice: 650 }]
    expect(() => sell(s.ctx, { lines: line, discount: 0, payments: [{ method: 'cash', amount: 6000 }] })).toThrow(/must equal the invoice total/)
    expect(() => sell(s.ctx, { lines: line, discount: 0, payments: [{ method: 'credit', amount: 6500 }] })).toThrow(/Choose the customer/)
    const card = sell(s.ctx, { lines: line, discount: 0, payments: [{ method: 'mada', amount: 6500 }] })
    expect(card.status).toBe('paid')
    const mixed = sell(s.ctx, { lines: line, discount: 0, customerAccountId: s.customer.id, payments: [{ method: 'cash', amount: 2000 }, { method: 'mada', amount: 1500 }, { method: 'credit', amount: 3000 }] })
    expect(mixed.status).toBe('partial')
    expect(s.balance()).toBe(3000)
    expect(getAccounts(s.ctx).transactions).toMatchObject([{ kind: 'debt', amount: 3000, ref: { type: 'invoice', number: mixed.number } }])
  })

  it('spreads an invoice discount over the lines, exact to the halala', () => {
    const s = shopWithStock()
    const inv = sell(s.ctx, { lines: [{ ...s.piece, qty: 1000, unitPrice: 650 }, { ...s.kilo, qty: 1000, unitPrice: 3200 }], discount: 100, payments: [{ method: 'cash', amount: 3750 }] })
    expect(inv.total).toBe(3750)
    expect(inv.lines.reduce((a, l) => a + l.discount, 0)).toBe(100)
    expect(inv.lines.reduce((a, l) => a + l.net + l.tax, 0)).toBe(3750)
  })

  it('below the lowest price needs approval, or is blocked by the shop’s policy', () => {
    const s = shopWithStock()
    const cheap = [{ ...s.piece, qty: 1000, unitPrice: 550 }]
    expect(() => sell(s.ctx, cashSale(cheap, 550))).toThrow(/manager’s approval/)
    expect(sell(s.ctx, cashSale([{ ...cheap[0], approvedBelowMin: true }], 550)).total).toBe(550)
    saveSetting(s.ctx, { key: 'belowMinPolicy', value: 'block' })
    expect(() => sell(s.ctx, cashSale([{ ...cheap[0], approvedBelowMin: true }], 550))).toThrow(/cannot be sold below/)
  })

  it('pressing «إتمام البيع» twice saves one invoice', () => {
    const s = shopWithStock()
    const input = { ...cashSale([{ ...s.piece, qty: 1000, unitPrice: 650 }], 650), opKey: 'sale-1' }
    const a = sell(s.ctx, input)
    const b = sell(s.ctx, input)
    expect(b.id).toBe(a.id)
    expect(getSales(s.ctx).invoices).toHaveLength(1)
    expect(s.stock(s.milk.id)).toBe(49_000)
  })

  it('needs an open shift', () => {
    const s = shopWithStock()
    closeShift(s.ctx, { shiftId: s.shift.id, entered: { cash: 0, mada: 0, transfer: 0 } })
    expect(() => sell(s.ctx, cashSale([{ ...s.piece, qty: 1000, unitPrice: 650 }], 650))).toThrow(/Open a shift first/)
    expect(s.stock(s.milk.id)).toBe(50_000)
  })

  it('a reprint only counts', () => {
    const s = shopWithStock()
    const inv = sell(s.ctx, cashSale([{ ...s.piece, qty: 1000, unitPrice: 650 }], 650))
    expect(reprint(s.ctx, { invoiceId: inv.id }).reprints).toBe(1)
  })
})

describe('returns, cancellations and edits', () => {
  it('a partial return: credit note for that part, sellable goods back to stock, the original untouched', () => {
    const s = shopWithStock()
    const inv = sell(s.ctx, cashSale([{ ...s.piece, qty: 4000, unitPrice: 650 }], 2600))
    const note = returnItems(s.ctx, { invoiceId: inv.id, picks: [{ index: 0, qty: 1000, restock: 'sellable' }], refund: [{ method: 'cash', amount: 650 }], reason: 'تالف' })
    expect(note).toMatchObject({ kind: 'return', number: 'CN-000001', invoiceNumber: inv.number, total: 650 })
    expect(s.stock(s.milk.id)).toBe(47_000)
    const after = getSales(s.ctx).invoices[0]
    expect(after).toMatchObject({ status: 'partially-returned', total: 2600 })
    expect(() => returnItems(s.ctx, { invoiceId: inv.id, picks: [{ index: 0, qty: 4000, restock: 'none' }], refund: [{ method: 'cash', amount: 2600 }], reason: 'x' })).toThrow(/left to give back/)
    expect(() => returnItems(s.ctx, { invoiceId: inv.id, picks: [{ index: 0, qty: 1000, restock: 'none' }], refund: [{ method: 'cash', amount: 100 }], reason: 'x' })).toThrow(/must equal the credit note/)
  })

  it('giving everything back, piece by piece, credits the invoice total exactly', () => {
    const s = shopWithStock()
    const inv = sell(s.ctx, { lines: [{ ...s.piece, qty: 3000, unitPrice: 650 }], discount: 100, payments: [{ method: 'cash', amount: 1850 }] })
    const parts = [1000, 1000, 1000].map((qty, i) => {
      const preview = Math.round((1850 * qty) / 3000)
      const amount = i === 2 ? 1850 - 2 * preview : preview
      return returnItems(s.ctx, { invoiceId: inv.id, picks: [{ index: 0, qty, restock: 'damaged' }], refund: [{ method: 'cash', amount }], reason: 'إرجاع' }).total
    })
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1850)
    expect(getSales(s.ctx).invoices[0].status).toBe('returned')
    // damaged goods do not come back to stock
    expect(s.stock(s.milk.id)).toBe(47_000)
  })

  it('cancelling reverses what is left the way it was paid, including the credit debt', () => {
    const s = shopWithStock()
    const inv = sell(s.ctx, { lines: [{ ...s.piece, qty: 2000, unitPrice: 650 }], discount: 0, customerAccountId: s.customer.id, payments: [{ method: 'cash', amount: 300 }, { method: 'credit', amount: 1000 }] })
    expect(s.balance()).toBe(1000)
    const note = cancelInvoice(s.ctx, { invoiceId: inv.id, reason: 'خطأ' })
    expect(note.refund).toEqual([
      { method: 'cash', amount: 300 },
      { method: 'credit', amount: 1000 }
    ])
    expect(s.balance()).toBe(0)
    expect(s.stock(s.milk.id)).toBe(50_000)
    expect(getSales(s.ctx).invoices[0].status).toBe('cancelled')
    expect(() => cancelInvoice(s.ctx, { invoiceId: inv.id, reason: 'again' })).toThrow(/cancelled/)
  })

  it('an edit is a credit note for the original + a new invoice that replaces it', () => {
    const s = shopWithStock()
    const inv = sell(s.ctx, cashSale([{ ...s.piece, qty: 2000, unitPrice: 650 }], 1300))
    const next = replaceInvoice(s.ctx, { originalId: inv.id, draft: cashSale([{ ...s.piece, qty: 3000, unitPrice: 650 }], 1950), reason: 'زيادة حبة' })
    expect(next).toMatchObject({ number: '000002', total: 1950, replaces: { id: inv.id, number: '000001' } })
    const { invoices, creditNotes } = getSales(s.ctx)
    expect(invoices[0]).toMatchObject({ status: 'replaced', replacedBy: { id: next.id, number: '000002' }, total: 1300 })
    expect(creditNotes).toMatchObject([{ kind: 'replace', total: 1300 }])
    expect(s.stock(s.milk.id)).toBe(47_000)
    // ZATCA: one unbroken counter over invoices and credit notes
    expect(s.db.select({ c: t.invoices.counter }).from(t.invoices).all().map((r) => r.c)).toEqual([1, 3])
    expect(s.db.select({ c: t.creditNotes.counter }).from(t.creditNotes).get()!.c).toBe(2)
  })
})

describe('shifts and the daily closing', () => {
  it('sums the shift’s own records: sales, refunds, collections and what left the drawer', () => {
    const s = shopWithStock()
    sell(s.ctx, cashSale([{ ...s.piece, qty: 10_000, unitPrice: 650 }], 6500))
    sell(s.ctx, { lines: [{ ...s.kilo, qty: 1000, unitPrice: 3200 }], discount: 0, payments: [{ method: 'mada', amount: 3200 }] })
    const credit = sell(s.ctx, { lines: [{ ...s.piece, qty: 2000, unitPrice: 650 }], discount: 0, customerAccountId: s.customer.id, payments: [{ method: 'credit', amount: 1300 }] })
    const ret = sell(s.ctx, cashSale([{ ...s.piece, qty: 1000, unitPrice: 650 }], 650))
    returnItems(s.ctx, { invoiceId: ret.id, picks: [{ index: 0, qty: 1000, restock: 'sellable' }], refund: [{ method: 'cash', amount: 650 }], reason: 'x' })
    addTx(s.ctx, { accountId: s.customer.id, kind: 'payment', amount: 1000, date: '2026-11-04', method: 'cash' })
    const fig = getShiftFigures(s.ctx, { shiftId: s.shift.id })
    expect(fig.sales).toEqual({ cash: 7150, mada: 3200, transfer: 0, credit: 1300 })
    expect(fig.salesTotal).toBe(10_350)
    expect(fig.refunds.cash).toBe(650)
    expect(fig.collections.cash).toBe(1000)
    expect(fig.invoices).toBe(4)
    // the drawer: float + cash sales − cash refunds + cash collections
    expect(fig.expected).toBe(50_000 + 7150 - 650 + 1000)
    expect(credit.status).toBe('credit')
  })

  it('a matched close: drawer without the float + card, adjusted, difference 0', () => {
    const s = shopWithStock()
    sell(s.ctx, cashSale([{ ...s.piece, qty: 10_000, unitPrice: 650 }], 6500))
    sell(s.ctx, { lines: [{ ...s.kilo, qty: 1000, unitPrice: 3200 }], discount: 0, payments: [{ method: 'mada', amount: 3200 }] })
    addTx(s.ctx, { accountId: s.customer.id, kind: 'payment', amount: 1000, date: '2026-11-04', method: 'cash' })
    // drawer holds 6500 sales + 1000 collected (float left out): the collection is taken off
    const closed = closeShift(s.ctx, { shiftId: s.shift.id, entered: { cash: 7500, mada: 3200, transfer: null } })
    expect(closed.closing).toMatchObject({ expected: 9700, counted: 10_700, difference: 0, adjust: { collections: 1000, refunds: 0 } })
    expect(closed.closedAt).toBeTruthy()
    expect(() => closeShift(s.ctx, { shiftId: s.shift.id, entered: { cash: 0, mada: 0, transfer: 0 } })).toThrow(/already closed/)
  })

  it('a difference needs a reason; a closed day is corrected by a documented correction, never rewritten', () => {
    const s = shopWithStock()
    sell(s.ctx, cashSale([{ ...s.piece, qty: 10_000, unitPrice: 650 }], 6500))
    expect(() => closeShift(s.ctx, { shiftId: s.shift.id, entered: { cash: 6480, mada: null, transfer: null } })).toThrow(/reason/)
    const closed = closeShift(s.ctx, { shiftId: s.shift.id, entered: { cash: 6480, mada: null, transfer: null }, note: 'خطأ في الباقي' })
    expect(closed.closing!.difference).toBe(-20)
    expect(() => correctClosing(s.ctx, { shiftId: s.shift.id, counted: { cash: 6480, mada: 0, transfer: 0 }, reason: 'x' })).toThrow(/No amount was changed/)
    const fixed = correctClosing(s.ctx, { shiftId: s.shift.id, counted: { cash: 6500, mada: 0, transfer: 0 }, reason: 'مبلغ وُجد لاحقًا' })
    expect(fixed.closing).toMatchObject({ difference: -20, counted: 6480, corrections: [{ total: 6500, difference: 0, reason: 'مبلغ وُجد لاحقًا' }] })
    // the closing row itself cannot be changed, even by mistake
    expect(() => s.db.update(t.shiftClosings).set({ difference: 0 }).run()).toThrow(/never altered/)
  })

  it('nothing typed: no adjustment lines, the difference is minus total sales', () => {
    const s = shopWithStock()
    sell(s.ctx, cashSale([{ ...s.piece, qty: 1000, unitPrice: 650 }], 650))
    const closed = closeShift(s.ctx, { shiftId: s.shift.id, entered: { cash: null, mada: null, transfer: null }, note: 'لم يُعد' })
    expect(closed.closing).toMatchObject({ difference: -650, adjust: undefined })
  })

  it('a new shift ends the old one: later money goes to the new shift, and an edit of an old sale counts only its difference', () => {
    const s = shopWithStock()
    const inv = sell(s.ctx, cashSale([{ ...s.piece, qty: 2000, unitPrice: 650 }], 1300))
    closeShift(s.ctx, { shiftId: s.shift.id, entered: { cash: 1300, mada: null, transfer: null } })
    s.later(24 * 60)
    const day2 = openShift(s.ctx, { openingFloat: 50_000 })
    replaceInvoice(s.ctx, { originalId: inv.id, draft: cashSale([{ ...s.piece, qty: 1000, unitPrice: 650 }], 650), reason: 'حبة واحدة فقط' })
    const fig = getShiftFigures(s.ctx, { shiftId: day2.id })
    // the customer got 6.50 back today; yesterday's closed figures do not move
    expect(fig.sales.cash).toBe(-650)
    expect(fig.invoices).toBe(0)
    expect(getShifts(s.ctx).find((x) => x.id === s.shift.id)!.closing!.expected).toBe(1300)
  })

  it('opening a shift while another is open ends the older one (warned in the screen, allowed)', () => {
    const s = shopWithStock()
    s.later(60)
    const next = openShift(s.ctx, { openingFloat: 0 })
    sell(s.ctx, cashSale([{ ...s.piece, qty: 1000, unitPrice: 650 }], 650))
    expect(getShiftFigures(s.ctx, { shiftId: s.shift.id }).salesTotal).toBe(0)
    expect(getShiftFigures(s.ctx, { shiftId: next.id }).salesTotal).toBe(650)
    expect(getShifts(s.ctx).filter((x) => !x.closedAt)).toHaveLength(2)
  })
})
