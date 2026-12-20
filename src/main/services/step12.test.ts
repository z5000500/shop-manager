import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import * as t from '../db/schema'
import { addAccount, addTx, getAccounts } from './accounts'
import { getShiftFigures, openShift } from './shifts'
import { testShop } from './testing'
import { addVoucher, cancelVoucher, getVouchers, voucherEntries } from './vouchers'

/** three suppliers we owe, one customer who owes us, and an open shift */
function shop() {
  const s = testShop()
  const supplier = (name: string, owed: number) => {
    const a = addAccount(s.ctx, { account: { type: 'creditor', currency: 'SAR' }, newContact: { name, kind: 'supplier', categoryId: 'suppliers' } })
    addTx(s.ctx, { accountId: a.id, kind: 'debt', amount: owed, date: '2026-11-03' })
    return a
  }
  const abu = supplier('شركة أبو خويل', 200_000)
  const khudair = supplier('محمد الخضير', 30_000)
  const rep = supplier('المندوب خدور', 10_000)
  const customer = addAccount(s.ctx, { account: { type: 'debtor', currency: 'SAR' }, newContact: { name: 'أم خالد', kind: 'customer', categoryId: 'customers' } })
  addTx(s.ctx, { accountId: customer.id, kind: 'debt', amount: 50_000, date: '2026-11-03' })
  const shift = openShift(s.ctx, { openingFloat: 100_000 })
  const balance = (id: string) => s.db.select().from(t.accounts).where(eq(t.accounts.id, id)).get()!.balance
  return { ...s, abu, khudair, rep, customer, shift, balance }
}

describe('vouchers', () => {
  it('a payment voucher of 1500 pays three suppliers: each balance drops by its line, the cash leaves the drawer', () => {
    const s = shop()
    const v = addVoucher(s.ctx, { kind: 'payment', date: '2026-11-04', lines: [{ accountId: s.abu.id, amount: 130_000 }, { accountId: s.khudair.id, amount: 10_000 }, { accountId: s.rep.id, amount: 10_000 }], paid: [{ method: 'cash', amount: 150_000 }] })
    expect(v).toMatchObject({ number: 'PV-0001', kind: 'payment', total: 150_000, status: 'posted', currency: 'SAR' })
    expect(v.lines).toHaveLength(3)
    expect(s.balance(s.abu.id)).toBe(70_000)
    expect(s.balance(s.khudair.id)).toBe(20_000)
    expect(s.balance(s.rep.id)).toBe(0)
    const entries = voucherEntries(s.db, [v.id])
    expect(entries).toHaveLength(3)
    expect(entries.every((e) => e.kind === 'payment' && e.ref?.type === 'voucher' && e.ref.number === 'PV-0001' && e.method === 'cash')).toBe(true)
    // the statement shows the voucher on each account
    expect(getAccounts(s.ctx).transactions.filter((x) => x.ref?.number === 'PV-0001')).toHaveLength(3)
    expect(getShiftFigures(s.ctx, { shiftId: s.shift.id }).supplierPaidCash).toBe(150_000)
    expect(getVouchers(s.ctx)).toHaveLength(1)
  })

  it('paid part in cash and part by transfer: the cash goes to the first lines, so the closing counts only the cash', () => {
    const s = shop()
    const v = addVoucher(s.ctx, { kind: 'payment', date: '2026-11-04', lines: [{ accountId: s.abu.id, amount: 100_000 }, { accountId: s.khudair.id, amount: 20_000 }], paid: [{ method: 'cash', amount: 60_000 }, { method: 'transfer', amount: 60_000 }] })
    expect(v.paid).toEqual([{ method: 'cash', amount: 60_000 }, { method: 'transfer', amount: 60_000 }])
    const entries = voucherEntries(s.db, [v.id])
    expect(entries.map((e) => [e.accountId === s.abu.id ? 'abu' : 'khudair', e.method, e.amount])).toEqual([
      ['abu', 'cash', 60_000],
      ['abu', 'transfer', 40_000],
      ['khudair', 'transfer', 20_000]
    ])
    expect(s.balance(s.abu.id)).toBe(100_000)
    expect(getShiftFigures(s.ctx, { shiftId: s.shift.id }).supplierPaidCash).toBe(60_000)
  })

  it('refuses a total that does not match, a customer on a payment voucher, and a future date', () => {
    const s = shop()
    expect(() => addVoucher(s.ctx, { kind: 'payment', date: '2026-11-04', lines: [{ accountId: s.abu.id, amount: 1000 }], paid: [{ method: 'cash', amount: 900 }] })).toThrow(/add up/)
    expect(() => addVoucher(s.ctx, { kind: 'payment', date: '2026-11-04', lines: [{ accountId: s.customer.id, amount: 1000 }], paid: [{ method: 'cash', amount: 1000 }] })).toThrow(/supplier/)
    expect(() => addVoucher(s.ctx, { kind: 'receipt', date: '2026-11-04', lines: [{ accountId: s.abu.id, amount: 1000 }], paid: [{ method: 'cash', amount: 1000 }] })).toThrow(/customer/)
    expect(() => addVoucher(s.ctx, { kind: 'payment', date: '2026-12-01', lines: [{ accountId: s.abu.id, amount: 1000 }], paid: [{ method: 'cash', amount: 1000 }] })).toThrow()
    expect(() => addVoucher(s.ctx, { kind: 'payment', date: '2026-11-04', lines: [], paid: [] })).toThrow(/no lines/)
    expect(s.balance(s.abu.id)).toBe(200_000)
  })

  it('a receipt voucher takes money from a customer: the balance drops and the cash is a collection of the shift', () => {
    const s = shop()
    const v = addVoucher(s.ctx, { kind: 'receipt', date: '2026-11-04', lines: [{ accountId: s.customer.id, amount: 20_000, note: 'دفعة' }], paid: [{ method: 'cash', amount: 20_000 }] })
    expect(v.number).toBe('RV-0001')
    expect(s.balance(s.customer.id)).toBe(30_000)
    expect(getShiftFigures(s.ctx, { shiftId: s.shift.id }).collections.cash).toBe(20_000)
  })

  it('cancelling puts the money back: balances return, the drawer gets its cash back, and the same key never cancels twice', () => {
    const s = shop()
    const v = addVoucher(s.ctx, { kind: 'payment', date: '2026-11-04', lines: [{ accountId: s.abu.id, amount: 50_000 }], paid: [{ method: 'cash', amount: 50_000 }], opKey: 'v1' })
    expect(addVoucher(s.ctx, { kind: 'payment', date: '2026-11-04', lines: [{ accountId: s.abu.id, amount: 50_000 }], paid: [{ method: 'cash', amount: 50_000 }], opKey: 'v1' }).id).toBe(v.id)
    expect(s.balance(s.abu.id)).toBe(150_000)
    expect(() => cancelVoucher(s.ctx, { id: v.id, reason: ' ' })).toThrow(/reason/)
    const c = cancelVoucher(s.ctx, { id: v.id, reason: 'خطأ في الإدخال', opKey: 'c1' })
    expect(c).toMatchObject({ status: 'cancelled', cancelReason: 'خطأ في الإدخال' })
    expect(s.balance(s.abu.id)).toBe(200_000)
    expect(voucherEntries(s.db, [v.id]).map((e) => e.kind)).toEqual(['payment', 'debt'])
    expect(getShiftFigures(s.ctx, { shiftId: s.shift.id }).supplierPaidCash).toBe(0)
    expect(() => cancelVoucher(s.ctx, { id: v.id, reason: 'مرة ثانية' })).toThrow(/already/)
  })

  it('cash needs an open shift today; an older voucher is history', () => {
    const s = testShop()
    const a = addAccount(s.ctx, { account: { type: 'creditor', currency: 'SAR' }, newContact: { name: 'مورد', kind: 'supplier', categoryId: 'suppliers' } })
    addTx(s.ctx, { accountId: a.id, kind: 'debt', amount: 10_000, date: '2026-11-01' })
    expect(() => addVoucher(s.ctx, { kind: 'payment', date: '2026-11-04', lines: [{ accountId: a.id, amount: 1000 }], paid: [{ method: 'cash', amount: 1000 }] })).toThrow(/shift/)
    const old = addVoucher(s.ctx, { kind: 'payment', date: '2026-11-01', lines: [{ accountId: a.id, amount: 1000 }], paid: [{ method: 'cash', amount: 1000 }] })
    expect(old.status).toBe('posted')
    expect(s.db.select().from(t.accounts).where(eq(t.accounts.id, a.id)).get()!.balance).toBe(9000)
  })
})
