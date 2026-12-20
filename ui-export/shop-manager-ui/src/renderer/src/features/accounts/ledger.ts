import type { Account, AccountTx, CurrencyCode } from '@/data/types'
import type { Ink } from '@/components/ui/Plate'
import type { Halalas } from '@/lib/money'
import { accountBalance } from '@/store/db'

/**
 * Tijarty rules, in one place:
 *  balance = opening balance + debts − payments (never stored);
 *  positive on a debtor account = they owe us; on a creditor account = we owe them;
 *  negative = an overpayment in favour of the other side, shown in green.
 */
export function balanceInk(a: Account, balance: Halalas): Ink {
  if (balance < 0) return 'cash'
  if (balance === 0) return 'rail'
  return a.type === 'debtor' ? 'credit' : 'owe'
}

export function balanceLabelKey(a: Account, balance: Halalas) {
  if (balance === 0) return 'bal.zero' as const
  if (a.type === 'debtor') return balance > 0 ? ('bal.debtorPos' as const) : ('bal.debtorNeg' as const)
  return balance > 0 ? ('bal.creditorPos' as const) : ('bal.creditorNeg' as const)
}

export const balanceTextClass = (a: Account, balance: Halalas) => (balance < 0 ? 'text-cash' : balance === 0 ? 'text-ink-3' : a.type === 'debtor' ? 'text-credit' : 'text-owe')

/**
 * A purchase (creditor account) or a sale (debtor account) shown in the
 * statement for the record. Its value never moves the balance by itself:
 * only its unpaid part does, through the debt linked to it.
 */
export interface StatementDoc {
  type: 'purchase' | 'purchase-return' | 'invoice'
  id: string
  number: string
  date: string
  total: Halalas
  /** what was paid on the spot, e.g. ['cash'] */
  paidBy: string[]
  cancelled?: boolean
}

export interface StatementRow {
  id: string
  date: string
  kind: 'opening' | 'debt' | 'payment' | 'doc'
  amount: Halalas
  balance: Halalas
  tx?: AccountTx
  doc?: StatementDoc
}

const ts = (d: string) => new Date(d.length === 10 ? d + 'T00:00:00' : d).getTime()

/**
 * Chronological statement with the balance after each line. The running
 * balance always starts from the beginning of the history, so a date range
 * shows correct balances (the part before the range is carried forward).
 */
export function statement(a: Account, txs: AccountTx[], from?: string, to?: string, docs: StatementDoc[] = []) {
  const all: StatementRow[] = []
  if (a.openingBalance) all.push({ id: 'opening', date: a.openingBalance.date, kind: 'opening', amount: a.openingBalance.amount, balance: 0 })
  const used = new Set<string>()
  const own = txs.filter((t) => t.accountId === a.id)
  for (const t of own) {
    // a purchase or sale pairs with its debt; a return to the supplier pairs with its deduction
    const doc = t.ref ? docs.find((d) => d.number === t.ref!.number && !used.has(d.id) && (d.type === 'purchase-return' ? t.kind === 'payment' : t.kind === 'debt')) : undefined
    if (doc) used.add(doc.id)
    all.push({ id: t.id, date: t.date, kind: t.kind, amount: t.amount, balance: 0, tx: t, doc })
  }
  for (const d of docs) if (!used.has(d.id)) all.push({ id: `doc-${d.id}`, date: d.date, kind: 'doc', amount: 0, balance: 0, doc: d })
  all.sort((x, y) => (x.kind === 'opening' ? -1 : y.kind === 'opening' ? 1 : ts(x.date) - ts(y.date) || (x.tx?.enteredAt ?? x.date).localeCompare(y.tx?.enteredAt ?? y.date)))

  let b = 0
  for (const r of all) {
    if (r.kind === 'debt' || r.kind === 'opening') b += r.amount
    else if (r.kind === 'payment') b -= r.amount
    r.balance = b
  }
  const fromT = from ? ts(from) : -Infinity
  const toT = to ? ts(to) + 86_399_999 : Infinity
  const rows = all.filter((r) => ts(r.date) >= fromT && ts(r.date) <= toT)
  const before = all.filter((r) => ts(r.date) < fromT)
  const carried = before.length ? before[before.length - 1].balance : null
  const debts = rows.filter((r) => r.kind === 'debt' || r.kind === 'opening').reduce((s, r) => s + r.amount, 0)
  const payments = rows.filter((r) => r.kind === 'payment').reduce((s, r) => s + r.amount, 0)
  const docsTotal = rows.filter((r) => r.doc && !r.doc.cancelled).reduce((s, r) => s + (r.doc!.type === 'purchase-return' ? -r.doc!.total : r.doc!.total), 0)
  const endBalance = rows.length ? rows[rows.length - 1].balance : carried ?? 0
  return { rows, carried, debts, payments, docsTotal, endBalance }
}

/** what is owed to us and what we owe, per currency; currencies are never mixed */
export function sideTotals(accounts: Account[], txs: AccountTx[]) {
  const out = new Map<CurrencyCode, { owedToUs: Halalas; weOwe: Halalas }>()
  for (const a of accounts) {
    const b = accountBalance(a, txs)
    const cur = out.get(a.currency) ?? { owedToUs: 0, weOwe: 0 }
    if (a.type === 'debtor') {
      if (b > 0) cur.owedToUs += b
      else cur.weOwe += -b
    } else {
      if (b > 0) cur.weOwe += b
      else cur.owedToUs += -b
    }
    out.set(a.currency, cur)
  }
  return [...out.entries()].sort(([x], [y]) => (x === 'SAR' ? -1 : y === 'SAR' ? 1 : x.localeCompare(y)))
}

export const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const dayStr = (iso: string) => {
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** business date chosen in a date field → stored timestamp (now for today, midday for a past day) */
export const dateToIso = (day: string) => (day === todayStr() ? new Date().toISOString() : new Date(day + 'T12:00:00').toISOString())
