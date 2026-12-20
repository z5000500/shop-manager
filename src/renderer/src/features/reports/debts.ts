import type { Account, AccountTx, AccountType, Contact, CurrencyCode } from '@/data/types'
import type { Halalas } from '@/lib/money'
import { accountBalance } from '@/store/db'
import { dayStr } from '@/features/accounts/ledger'
import type { PairDatum } from '@/components/charts/PairColumns'

/**
 * «الديون والدفعات» (owner, 2026-11-28): every debt and payment of one side,
 * customers (what they owe the shop) or suppliers (what the shop owes them):
 * what is outstanding now, what was added and paid in the period, and each
 * account with its balance and its last payment. Amounts in another currency
 * are never added to riyals; they are counted per currency.
 */

export interface DebtRow {
  account: Account
  name: string
  currency: CurrencyCode
  /** now: positive = still owed (to the shop for a customer, by the shop for a supplier) */
  balance: Halalas
  /** debts recorded in the period */
  debts: Halalas
  /** payments recorded in the period */
  payments: Halalas
  /** the last payment ever, 'YYYY-MM-DD…'; null = never paid */
  lastPayment: string | null
}

export interface CurrencyTotals {
  currency: CurrencyCode
  outstanding: Halalas
  debts: Halalas
  payments: Halalas
}

const ts = (d: string) => new Date(d.length === 10 ? `${d}T00:00:00` : d).getTime()
export const DAY = 86_400_000

export function debtsFigures(side: AccountType, accounts: Account[], contacts: Contact[], txs: AccountTx[], from: number, now: number = Date.now()) {
  const mine = accounts.filter((a) => a.type === side && !a.deletedAt)
  const ids = new Set(mine.map((a) => a.id))
  const own = txs.filter((x) => ids.has(x.accountId))
  const rows: DebtRow[] = mine.map((a) => {
    const list = own.filter((x) => x.accountId === a.id)
    const inRange = list.filter((x) => ts(x.date) >= from)
    const lastPayment = list.filter((x) => x.kind === 'payment').reduce<string | null>((last, x) => (!last || ts(x.date) > ts(last) ? x.date : last), null)
    return {
      account: a,
      name: contacts.find((c) => c.id === a.contactId)?.name ?? '',
      currency: a.currency,
      balance: accountBalance(a, txs),
      debts: inRange.filter((x) => x.kind === 'debt').reduce((s, x) => s + x.amount, 0),
      payments: inRange.filter((x) => x.kind === 'payment').reduce((s, x) => s + x.amount, 0),
      lastPayment
    }
  })
  rows.sort((x, y) => (x.currency === y.currency ? y.balance - x.balance : x.currency === 'SAR' ? -1 : y.currency === 'SAR' ? 1 : x.currency.localeCompare(y.currency)))

  const totals = new Map<CurrencyCode, CurrencyTotals>()
  for (const r of rows) {
    const c = totals.get(r.currency) ?? { currency: r.currency, outstanding: 0, debts: 0, payments: 0 }
    c.outstanding += Math.max(r.balance, 0)
    c.debts += r.debts
    c.payments += r.payments
    totals.set(r.currency, c)
  }
  const sar = totals.get('SAR') ?? { currency: 'SAR' as CurrencyCode, outstanding: 0, debts: 0, payments: 0 }
  const riyalRows = rows.filter((r) => r.currency === 'SAR')

  // debts and payments in riyals, day by day across the period
  const days = new Map<string, PairDatum>()
  const span = Math.max(1, Math.ceil((now - from) / DAY))
  for (let k = span - 1; k >= 0; k--) {
    const key = dayStr(new Date(now - k * DAY).toISOString())
    days.set(key, { key, label: '', a: 0, b: 0 })
  }
  const riyalIds = new Set(riyalRows.map((r) => r.account.id))
  for (const x of own) {
    if (!riyalIds.has(x.accountId) || ts(x.date) < from) continue
    const d = days.get(dayStr(x.date))
    if (!d) continue
    if (x.kind === 'debt') d.a += x.amount
    else d.b += x.amount
  }

  return {
    rows,
    sar,
    /** every other currency, each counted on its own */
    others: [...totals.values()].filter((c) => c.currency !== 'SAR'),
    /** overpayments in riyals (the other side owes this back) */
    credit: riyalRows.reduce((s, r) => s + Math.max(-r.balance, 0), 0),
    owing: riyalRows.filter((r) => r.balance > 0).length,
    /** accounts still owing with no payment for 30 days or more */
    late: rows.filter((r) => r.balance > 0 && (!r.lastPayment || now - ts(r.lastPayment) >= 30 * DAY)).length,
    days: [...days.values()]
  }
}
