import type { Halalas } from './money'
import type { ClosingAdjust, PaymentMethod, Shift } from './types'

/**
 * Daily-closing rules shared by the screens and the database (owner, 2026-11-04):
 * the closing is checked against total sales (cash + card + transfer); money
 * paid out of the drawer and refunds are added back to what was entered, debt
 * payments received are taken off, and one «الفارق» compares the two.
 */
export type PayIn = 'cash' | 'mada' | 'transfer'
export const PAY_IN: PayIn[] = ['cash', 'mada', 'transfer']

/** the drawer movements that are not sales, in the order the closing lists them */
export const ADJUST_KEYS = ['expenses', 'suppliers', 'payroll', 'refunds', 'collections'] as const satisfies readonly (keyof ClosingAdjust)[]
/** paid-out and refunded money is added back to what was entered; debt payments are taken off */
export const adjustSign = (k: keyof ClosingAdjust) => (k === 'collections' ? -1 : 1)

export const adjustNet = (a?: ClosingAdjust): Halalas => (a ? ADJUST_KEYS.reduce((s, k) => s + adjustSign(k) * a[k], 0) : 0)

/** entered + adjustments − total sales: negative is a shortage */
export const closingDifference = (entered: Halalas, adjust: ClosingAdjust | undefined, salesTotal: Halalas): Halalas => entered + adjustNet(adjust) - salesTotal

/** a closing as it stands now: its last documented correction if there is one, else the original close */
export function closingNow(c: NonNullable<Shift['closing']>) {
  const last = c.corrections?.at(-1)
  const counted = last ? last.counted : (Object.fromEntries(PAY_IN.map((k) => [k, c.methods ? c.methods[k].counted : k === 'cash' ? c.counted : 0])) as Record<PayIn, Halalas>)
  const total = last ? last.total : c.counted
  return { expected: c.expected, counted, total, difference: closingDifference(total, c.adjust, c.expected), corrected: !!last }
}

/** what moved through one shift, summed from its records (the database and the screens read the same shape) */
export interface ShiftFigures {
  from: string
  to: string
  openingFloat: Halalas
  invoices: number
  sales: Record<PaymentMethod, Halalas>
  /** what the sales brought in by cash, card and transfer; sales on account stay on the customer's account */
  salesTotal: Halalas
  refunds: Record<PaymentMethod, Halalas>
  /** debt payments received from customers during the shift */
  collections: Record<PayIn, Halalas>
  /** paid out of the drawer */
  supplierPaidCash: Halalas
  purchasesPaidCash: Halalas
  expensesCash: Halalas
  expensesOther: Halalas
  /** salaries paid in cash */
  payrollCash: Halalas
  /** cash the whole drawer should hold, opening float included (the home page shows it) */
  expected: Halalas
}

/** what each way of paying should hold at the end of the shift, the opening float left out of the drawer */
export function heldByMethod(fig: ShiftFigures): Record<PayIn, Halalas> {
  return {
    cash: fig.expected - fig.openingFloat,
    mada: fig.sales.mada - fig.refunds.mada + fig.collections.mada,
    transfer: fig.sales.transfer - fig.refunds.transfer + fig.collections.transfer
  }
}

export function adjustOf(fig: ShiftFigures): ClosingAdjust {
  return {
    expenses: fig.expensesCash,
    suppliers: fig.supplierPaidCash + fig.purchasesPaidCash,
    payroll: fig.payrollCash,
    refunds: fig.refunds.cash + fig.refunds.mada + fig.refunds.transfer,
    collections: fig.collections.cash + fig.collections.mada + fig.collections.transfer
  }
}
