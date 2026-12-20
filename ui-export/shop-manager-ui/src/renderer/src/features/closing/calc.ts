import type { Shift } from '@/data/types'
import type { useDb } from '@/store/db'
import type { ShiftFigures } from '../../../../shared/closing'

// the closing rules themselves live in src/shared so the database applies the same ones
export { ADJUST_KEYS, PAY_IN, adjustNet, adjustOf, adjustSign, closingNow, heldByMethod, type PayIn, type ShiftFigures } from '../../../../shared/closing'

type Db = ReturnType<typeof useDb.getState>
const zero = () => ({ cash: 0, mada: 0, transfer: 0, credit: 0 })

/**
 * What the drawer should hold at the end of a shift. Sales are kept apart
 * from collections (spec §20.2): only money that really came in as cash
 * counts, and only cash that really went out is taken off.
 */
export function shiftFigures(shift: Shift, db: Db, endAt?: string): ShiftFigures {
  const next = db.shifts.filter((s) => s.openedAt > shift.openedAt).sort((a, b) => a.openedAt.localeCompare(b.openedAt))[0]
  const from = shift.openedAt
  // a shift ends when it is closed or when the next one opens, whichever comes first,
  // so a day closed late never takes in the sales of the day after it
  const to = endAt ?? [shift.closedAt, next?.openedAt].filter((x): x is string => !!x).sort()[0] ?? new Date().toISOString()
  const inside = (at: string) => at >= from && at < to
  const accountType = (id: string) => (db.accounts.find((a) => a.id === id) ?? db.deletedAccounts.find((a) => a.id === id))?.type

  const sales = zero()
  let invoices = 0
  // an edited invoice is carried in full by the invoice that replaced it
  for (const inv of db.invoices)
    if (inside(inv.issuedAt) && inv.status !== 'replaced') {
      invoices++
      for (const p of inv.payments) sales[p.method] += p.amount
    }
  const refunds = zero()
  for (const n of db.creditNotes) if (inside(n.at) && n.kind !== 'replace') for (const r of n.refund) refunds[r.method] += r.amount

  const collections = { cash: 0, mada: 0, transfer: 0 }
  let supplierPaidCash = 0
  for (const t of db.transactions) {
    if (t.kind !== 'payment' || t.ref || !t.method || !inside(t.enteredAt)) continue
    const type = accountType(t.accountId)
    if (type === 'debtor') collections[t.method] += t.amount
    else if (type === 'creditor' && t.method === 'cash') supplierPaidCash += t.amount
  }
  let purchasesPaidCash = 0
  for (const p of db.purchases) if (inside(p.enteredAt) && p.status === 'received') for (const x of p.paid) if (x.method === 'cash') purchasesPaidCash += x.amount
  let expensesCash = 0
  let expensesOther = 0
  for (const e of db.expenses) if (inside(e.date)) e.method === 'cash' ? (expensesCash += e.amount) : (expensesOther += e.amount)

  let payrollCash = 0
  for (const p of db.payroll) if (inside(p.enteredAt) && p.method === 'cash' && (p.kind === 'payment' || p.kind === 'advance')) payrollCash += p.amount

  const expected = shift.openingFloat + sales.cash - refunds.cash + collections.cash - supplierPaidCash - purchasesPaidCash - expensesCash - payrollCash
  return {
    from,
    to,
    openingFloat: shift.openingFloat,
    invoices,
    sales,
    salesTotal: sales.cash + sales.mada + sales.transfer,
    refunds,
    collections,
    supplierPaidCash,
    purchasesPaidCash,
    expensesCash,
    expensesOther,
    payrollCash,
    expected
  }
}
