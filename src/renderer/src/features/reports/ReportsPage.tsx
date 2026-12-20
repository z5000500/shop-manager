import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { BadgePercent, Boxes, ChartColumn, HandCoins, IdCard, Lock, Package, PencilLine, ScrollText, UsersRound, Wallet, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { countOf, useMessages } from '@/lib/i18n/messages'
import { DAY_FORMS } from '@/features/inventory/expiry'
import { fmtLongDate, fmtShortDate } from '@/lib/format'
import { fmtCount, fmtMoney, fmtWeight, type Halalas } from '@/lib/money'
import type { AccountType, PaymentMethod } from '@/data/types'
import { dayStartOf, employeeBalance, userName, useDb } from '@/store/db'
import { mainOf, useCatalog } from '@/store/catalog'
import { useSettings } from '@/store/settings'
import { hasDatabase } from '@/lib/bridge'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Money } from '@/components/ui/Money'
import { Segmented } from '@/components/ui/Segmented'
import { ExportMenu, qty, sar, type ExportTable } from '@/components/ui/ExportMenu'
import { INK_HEX } from '@/components/ui/Plate'
import { SplitBar } from '@/components/charts/SplitBar'
import { Columns } from '@/components/charts/Columns'
import { Bars, type BarRow } from '@/components/charts/Bars'
import { PairColumns } from '@/components/charts/PairColumns'
import { SignedColumns } from '@/components/charts/SignedColumns'
import { ADJUST_KEYS, adjustSign, closingNow } from '@/features/closing/calc'
import { RM } from './messages'
import { AuditReport } from './AuditReport'
import { DAY as DAY_MS, debtsFigures } from './debts'

const signedMoney = (v: Halalas) => `${v < 0 ? '−' : '+'}${fmtMoney(Math.abs(v))}`

type Report = 'sales' | 'products' | 'cashiers' | 'vat' | 'debts' | 'stock' | 'expenses' | 'payroll' | 'closings' | 'audit'
type Range = 'today' | '7' | '30' | 'month'
const REPORTS: { id: Report; icon: LucideIcon }[] = [
  { id: 'sales', icon: ChartColumn },
  { id: 'products', icon: Package },
  { id: 'cashiers', icon: UsersRound },
  { id: 'vat', icon: BadgePercent },
  { id: 'debts', icon: HandCoins },
  { id: 'stock', icon: Boxes },
  { id: 'expenses', icon: Wallet },
  { id: 'payroll', icon: IdCard },
  { id: 'closings', icon: Lock },
  { id: 'audit', icon: ScrollText }
]
const METHODS: PaymentMethod[] = ['cash', 'mada', 'credit', 'transfer']
const DAY = 86_400_000

function rangeStart(r: Range): number {
  const now = new Date()
  if (r === 'today') return dayStartOf(useDb.getState().shifts)
  if (r === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return d.getTime() - (Number(r) - 1) * DAY
}
const dayKey = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** The numbers the owner reviews: sales, VAT, stock, expenses, payroll and closings, for a chosen period. */
export function ReportsPage() {
  const { t, lang, pick } = useI18n()
  const m = useMessages(RM)
  const [params, setParams] = useSearchParams()
  const report = (REPORTS.find((r) => r.id === params.get('r'))?.id ?? 'sales') as Report
  const [range, setRange] = useState<Range>('30')
  const db = useDb()
  const products = useCatalog((s) => s.products)
  const categories = useCatalog((s) => s.categories)
  const from = rangeStart(range)
  const inRange = (iso: string) => new Date(iso).getTime() >= from

  const sales = useMemo(() => {
    const invs = db.invoices.filter((i) => inRange(i.issuedAt) && i.status !== 'replaced')
    const notes = db.creditNotes.filter((n) => inRange(n.at) && n.kind !== 'replace')
    const gross = invs.reduce((s, i) => s + i.total, 0)
    const returns = notes.reduce((s, n) => s + n.total, 0)
    const byMethod = Object.fromEntries(METHODS.map((k) => [k, 0])) as Record<PaymentMethod, Halalas>
    for (const i of invs) for (const p of i.payments) byMethod[p.method] += p.amount
    for (const n of notes) for (const r of n.refund) byMethod[r.method] -= r.amount
    const days = new Map<string, Halalas>()
    const span = Math.max(1, Math.ceil((Date.now() - from) / DAY))
    for (let k = span - 1; k >= 0; k--) days.set(dayKey(new Date(Date.now() - k * DAY).toISOString()), 0)
    for (const i of invs) days.set(dayKey(i.issuedAt), (days.get(dayKey(i.issuedAt)) ?? 0) + i.total)
    for (const n of notes) days.set(dayKey(n.at), (days.get(dayKey(n.at)) ?? 0) - n.total)
    const products = new Map<string, { name: string; qty: number; weighed: boolean; value: Halalas }>()
    for (const i of invs)
      for (const l of i.lines) {
        const cur = products.get(l.productId) ?? { name: pick(l.name), qty: 0, weighed: l.saleType === 'weight', value: 0 }
        cur.qty += l.qty
        cur.value += l.gross - l.discount
        products.set(l.productId, cur)
      }
    const cashiers = new Map<string, { count: number; total: Halalas }>()
    for (const i of invs) {
      const c = cashiers.get(i.cashierId) ?? { count: 0, total: 0 }
      c.count++
      c.total += i.total
      cashiers.set(i.cashierId, c)
    }
    return {
      gross,
      returns,
      net: gross - returns,
      count: invs.length,
      avg: invs.length ? Math.round(gross / invs.length) : 0,
      discounts: invs.reduce((s, i) => s + i.discount, 0),
      outputVat: invs.reduce((s, i) => s + i.tax, 0),
      returnsVat: notes.reduce((s, n) => s + n.tax, 0),
      byMethod,
      days: [...days.entries()].map(([k, v]) => ({ key: k, label: fmtShortDate(k + 'T12:00:00', lang, 'g').slice(0, 5), value: Math.max(v, 0) })),
      products: [...products.entries()].sort((a, b) => b[1].value - a[1].value),
      cashiers: [...cashiers.entries()].sort((a, b) => b[1].total - a[1].total)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.invoices, db.creditNotes, from, lang])

  // debts and payments: customers or suppliers, the side chosen at the top of the report
  const [debtSide, setDebtSide] = useState<AccountType>('debtor')
  const debts = useMemo(() => {
    const f = debtsFigures(debtSide, db.accounts, db.contacts, db.transactions, from)
    return { ...f, days: f.days.map((d) => ({ ...d, label: fmtShortDate(d.key + 'T12:00:00', lang, 'g').slice(0, 5) })) }
  }, [debtSide, db.accounts, db.contacts, db.transactions, from, lang])

  const inputVat = db.purchases.filter((p) => inRange(p.date) && p.status === 'received' && p.currency === 'SAR').reduce((s, p) => s + p.tax, 0)
  const inputReturns = db.purchaseReturns.filter((r) => inRange(r.date) && r.currency === 'SAR').reduce((s, r) => s + r.tax, 0)
  const netVat = sales.outputVat - sales.returnsVat - (inputVat - inputReturns)

  /** the report on screen as a table, for PDF and Excel */
  const exported = (): ExportTable => {
    const period = ['stock', 'payroll'].includes(report) ? fmtShortDate(new Date().toISOString(), lang, 'g') : m(`range.${range}`)
    const base = { title: m(`r.${report}`), subtitle: period }
    const payLabel = (k: PaymentMethod) => t(k === 'mada' ? 'pay.madaShort' : (`pay.${k}` as 'pay.cash'))
    if (report === 'sales')
      return {
        ...base,
        columns: [{ label: m('byDay') }, { label: m('net'), money: true }],
        rows: [
          ...sales.days.map((d) => [d.key, sar(d.value)]),
          [m('gross'), sar(sales.gross)],
          [m('returns'), sar(sales.returns)],
          [m('discounts'), sar(sales.discounts)],
          [m('outputVat'), sar(sales.outputVat - sales.returnsVat)],
          [m('invoices'), sales.count],
          ...METHODS.map((k) => [payLabel(k), sar(sales.byMethod[k])])
        ],
        footer: [m('net'), sar(sales.net)]
      }
    if (report === 'products')
      return {
        ...base,
        columns: [{ label: m('col.product') }, { label: m('col.qty') }, { label: m('col.value'), money: true }, { label: m('col.share') }],
        rows: sales.products.map(([, p]) => [p.name, qty(p.qty), sar(p.value), sales.gross ? `${((p.value / sales.gross) * 100).toFixed(1)}%` : '']),
        footer: [m('gross'), null, sar(sales.gross), null]
      }
    if (report === 'cashiers')
      return {
        ...base,
        columns: [{ label: m('col.cashier') }, { label: m('col.count') }, { label: m('col.total'), money: true }, { label: m('col.avg'), money: true }],
        rows: sales.cashiers.map(([id, c]) => [userName(id) || id, c.count, sar(c.total), sar(Math.round(c.total / c.count))])
      }
    if (report === 'vat')
      return {
        ...base,
        columns: [{ label: m('r.vat') }, { label: m('col.value'), money: true }],
        rows: [
          [m('vat.output'), sar(sales.outputVat)],
          [m('vat.outputReturns'), sar(-sales.returnsVat)],
          [m('vat.input'), sar(inputVat)],
          [m('vat.inputReturns'), sar(-inputReturns)]
        ],
        footer: [netVat >= 0 ? m('vat.net') : m('vat.netRefund'), sar(Math.abs(netVat))]
      }
    if (report === 'debts') {
      const customers = debtSide === 'debtor'
      return {
        ...base,
        title: `${m('r.debts')} · ${m(customers ? 'd.customers' : 'd.suppliers')}`,
        columns: [{ label: m('col.account') }, { label: m('col.currency') }, { label: m('col.balance'), money: true }, { label: m('col.debts'), money: true }, { label: m('col.payments'), money: true }, { label: m('col.lastPayment') }],
        rows: debts.rows.map((r) => [r.name, r.currency === 'SAR' ? t('cur.SAR') : r.currency, sar(r.balance), sar(r.debts), sar(r.payments), r.lastPayment ? fmtShortDate(r.lastPayment, lang, 'g') : m('d.never')]),
        // riyals only: another currency is never added to them
        footer: [m(customers ? 'd.outCustomers' : 'd.outSuppliers'), t('cur.SAR'), sar(debts.sar.outstanding), sar(debts.sar.debts), sar(debts.sar.payments), null]
      }
    }
    if (report === 'stock') {
      const tracked = products.filter((p) => p.active && p.stock !== null)
      const value = (p: (typeof products)[number]) => Math.round(((p.stock ?? 0) * (p.units[0]?.cost ?? 0)) / 1000)
      return {
        ...base,
        columns: [{ label: m('col.product') }, { label: m('col.category') }, { label: m('col.qty') }, { label: m('col.value'), money: true }],
        rows: tracked.map((p) => [pick(p.name), pick(mainOf(categories, p.categoryId)?.name ?? { ar: '', en: '' }), qty(p.stock ?? 0), sar(value(p))]),
        footer: [m('stock.total'), null, null, sar(tracked.reduce((s, p) => s + value(p), 0))]
      }
    }
    if (report === 'expenses') {
      const list = db.expenses.filter((e) => inRange(e.date))
      return {
        ...base,
        columns: [{ label: m('col.date') }, { label: m('col.category') }, { label: m('col.value'), money: true }],
        rows: list.map((e) => [fmtShortDate(e.date, lang, 'g'), pick(db.expenseCategories.find((c) => c.id === e.categoryId)?.name ?? { ar: '', en: '' }) + (e.note ? ` · ${e.note}` : ''), sar(e.amount)]),
        footer: [m('exp.total'), null, sar(list.reduce((s, e) => s + e.amount, 0))]
      }
    }
    if (report === 'payroll')
      return {
        ...base,
        columns: [{ label: m('col.employee') }, { label: m('col.accrued'), money: true }, { label: m('col.paid'), money: true }, { label: m('col.owed'), money: true }],
        rows: db.employees.map((e) => {
          const own = db.payroll.filter((p) => p.employeeId === e.id)
          const acc = own.filter((p) => p.kind === 'accrual' || p.kind === 'bonus').reduce((s, p) => s + p.amount, 0)
          const paid = own.filter((p) => p.kind !== 'accrual' && p.kind !== 'bonus').reduce((s, p) => s + p.amount, 0)
          return [e.name, sar(acc), sar(paid), sar(paid - acc)]
        })
      }
    // the daily closings, as they stand after any correction
    return {
      ...base,
      columns: [{ label: m('col.date') }, { label: m('col.by') }, { label: m('col.sales'), money: true }, { label: m('col.counted'), money: true }, { label: m('col.diff'), money: true }],
      rows: db.shifts
        .filter((s) => s.closing && new Date(s.openedAt).getTime() >= from)
        .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
        .map((s) => {
          const c = closingNow(s.closing!)
          return [s.businessDate, userName(s.closing!.closedBy), sar(c.expected), sar(c.total), sar(c.difference)]
        })
    }
  }

  return (
    <div className="flex h-full min-h-0">
      <nav className="w-[236px] shrink-0 border-e border-rule-soft bg-paper px-4 py-8 short:py-6" aria-label={m('r.sales')}>
        <ul className="grid gap-1">
          {REPORTS.map(({ id, icon: Icon }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => setParams({ r: id }, { replace: true })}
                aria-current={report === id}
                className={cn('flex min-h-11 w-full items-center gap-3 rounded-lg px-4 py-2 text-start text-sm transition-colors', report === id ? 'bg-select font-semibold text-ink' : 'text-ink-2 hover:bg-paper-2 hover:text-ink')}
              >
                <Icon className="size-[18px] shrink-0" strokeWidth={1.75} />
                {m(`r.${id}`)}
              </button>
            </li>
          ))}
        </ul>
        {!hasDatabase && <p className="mt-6 px-4 text-xs leading-5 text-ink-3">{m('demo')}</p>}
      </nav>

      <div className="min-w-0 flex-1 overflow-y-auto bg-paper">
        <div className="mx-auto grid max-w-[1160px] gap-12 px-10 py-8 text-[13px] short:gap-10 short:px-8 short:py-6">
          <header className="flex flex-wrap items-center gap-4">
            <h2 className="flex-1 text-xl font-semibold text-ink">{m(`r.${report}`)}</h2>
            {!['stock', 'payroll', 'audit'].includes(report) && <Segmented value={range} onChange={setRange} options={(['today', '7', '30', 'month'] as const).map((r) => ({ value: r, label: m(`range.${r}`) }))} />}
            {report !== 'audit' && <ExportMenu table={exported} />}
          </header>

          {report === 'sales' && (
            <>
              {/* four figures in a row when they fit, fewer per row on a narrow window */}
              <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-x-8 gap-y-7">
                <Kpi label={m('net')} value={<Money value={sales.net} className="text-[22px] font-semibold text-ink" />} />
                <Kpi label={m('invoices')} value={<span className="num text-[22px] font-semibold text-ink">{sales.count}</span>} />
                <Kpi label={m('avg')} value={<Money value={sales.avg} className="text-[22px] font-semibold text-ink" />} />
                <Kpi label={m('outputVat')} value={<Money value={sales.outputVat - sales.returnsVat} className="text-[22px] font-semibold text-ink" />} />
                <Kpi label={m('gross')} value={<Money value={sales.gross} className="text-[15px] font-semibold text-ink-2" />} />
                <Kpi label={m('returns')} value={<Money value={sales.returns} className="text-[15px] font-semibold text-owe" />} />
                <Kpi label={m('discounts')} value={<Money value={sales.discounts} className="text-[15px] font-semibold text-ink-2" />} />
                <Kpi label="" value={null} />
              </div>
              <Panel title={m('byDay')}>{sales.days.length ? <Columns data={sales.days} label={m('byDay')} /> : <Empty />}</Panel>
              <Panel title={m('byMethod')}>
                <SplitBar parts={METHODS.map((k) => ({ key: k, label: t(k === 'mada' ? 'pay.madaShort' : (`pay.${k}` as 'pay.cash')), value: Math.max(sales.byMethod[k], 0), color: INK_HEX[k] }))} />
                <ul className="mt-5 grid gap-3">
                  {METHODS.map((k) => (
                    <li key={k} className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
                      <span className="size-2.5 rounded-[3px]" style={{ background: INK_HEX[k] }} />
                      <span className="text-ink-2">{t(k === 'mada' ? 'pay.madaShort' : (`pay.${k}` as 'pay.cash'))}</span>
                      <Money value={sales.byMethod[k]} className="font-semibold text-ink" />
                    </li>
                  ))}
                </ul>
              </Panel>
            </>
          )}

          {/* each report opens with its chart; the table under it is what PDF and Excel keep (owner, 2026-11-28) */}
          {report === 'products' && sales.products.length > 0 && (
            <Panel title={m('ch.products')}>
              <Bars
                label={m('ch.products')}
                rows={sales.products.slice(0, 10).map(([id, p]) => ({
                  key: id,
                  label: p.name,
                  a: p.value,
                  value: `${fmtMoney(p.value)} ${t('cur.SAR')}`,
                  note: m('ch.note', { qty: p.weighed ? `${fmtWeight(p.qty)} ${t('common.kg')}` : fmtCount(p.qty), share: sales.gross ? `${((p.value / sales.gross) * 100).toFixed(1)}%` : '' })
                }))}
              />
            </Panel>
          )}
          {report === 'products' && (
            <Panel title={m('r.products')}>
              {sales.products.length === 0 ? (
                <Empty />
              ) : (
                <Table head={[m('col.product'), m('col.qty'), m('col.value'), m('col.share')]}>
                  {sales.products.slice(0, 40).map(([id, p]) => {
                    const share = sales.gross ? p.value / sales.gross : 0
                    return (
                      <tr key={id} className="border-t border-rule-soft">
                        <td className="py-3 pe-3 text-ink">{p.name}</td>
                        <td className="num py-3 pe-3 text-end text-ink-2">{p.weighed ? fmtWeight(p.qty) : fmtCount(p.qty)}</td>
                        <td className="py-3 pe-3 text-end">
                          <Money value={p.value} className="font-semibold text-ink" />
                        </td>
                        <td className="w-40 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <span className="h-1.5 w-20 overflow-hidden rounded-full bg-paper-2">
                              <span className="block h-full rounded-full bg-rail" style={{ width: `${Math.min(share * 100 * 4, 100)}%` }} />
                            </span>
                            <span className="num w-12 text-end text-ink-2">{(share * 100).toFixed(1)}%</span>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </Table>
              )}
            </Panel>
          )}

          {report === 'cashiers' && (
            <Panel title={m('r.cashiers')}>
              {sales.cashiers.length === 0 ? (
                <Empty />
              ) : (
                <>
                <div className="mb-8">
                  <Bars
                    label={m('r.cashiers')}
                    rows={sales.cashiers.map(([id, c]) => ({ key: id, label: userName(id) || id, a: c.total, value: `${fmtMoney(c.total)} ${t('cur.SAR')}`, note: m('ch.cashierNote', { n: c.count, avg: fmtMoney(Math.round(c.total / c.count)) }) }))}
                  />
                </div>
                <Table head={[m('col.cashier'), m('col.count'), m('col.total'), m('col.avg')]}>
                  {sales.cashiers.map(([id, c]) => (
                    <tr key={id} className="border-t border-rule-soft">
                      <td className="py-3 pe-3 text-ink">{userName(id) || id}</td>
                      <td className="num py-3 pe-3 text-end text-ink-2">{c.count}</td>
                      <td className="py-3 pe-3 text-end">
                        <Money value={c.total} className="font-semibold text-ink" />
                      </td>
                      <td className="py-3 text-end">
                        <Money value={Math.round(c.total / c.count)} className="text-ink-2" />
                      </td>
                    </tr>
                  ))}
                </Table>
                </>
              )}
            </Panel>
          )}

          {report === 'vat' && (
            <Panel title={m('ch.vat')}>
              <Bars
                label={m('ch.vat')}
                rows={[
                  { key: 'out', label: m('vat.outputNet'), a: Math.max(sales.outputVat - sales.returnsVat, 0), value: `${fmtMoney(sales.outputVat - sales.returnsVat)} ${t('cur.SAR')}` },
                  { key: 'in', label: m('vat.inputNet'), a: Math.max(inputVat - inputReturns, 0), value: `${fmtMoney(inputVat - inputReturns)} ${t('cur.SAR')}` }
                ]}
              />
            </Panel>
          )}
          {report === 'vat' && (
            <Panel title={m('r.vat')}>
              <dl className="grid max-w-xl gap-3">
                <Line k={m('vat.output')} v={<Money value={sales.outputVat} className="text-ink" />} />
                <Line k={`− ${m('vat.outputReturns')}`} v={<Money value={sales.returnsVat} className="text-owe" />} />
                <Line k={m('vat.input')} v={<Money value={inputVat} className="text-ink" />} top />
                <Line k={`− ${m('vat.inputReturns')}`} v={<Money value={inputReturns} className="text-owe" />} />
                <Line k={<span className="font-semibold text-ink">{netVat >= 0 ? m('vat.net') : m('vat.netRefund')}</span>} v={<Money value={Math.abs(netVat)} className="text-[17px] font-semibold text-ink" />} top />
              </dl>
              <p className="mt-6 max-w-xl text-xs leading-relaxed text-ink-3">{m('vat.note')}</p>
            </Panel>
          )}

          {report === 'debts' && <DebtsReport side={debtSide} onSide={setDebtSide} f={debts} />}

          {report === 'stock' && <StockReport products={products} categories={categories} />}

          {report === 'expenses' && (
            <Panel title={m('r.expenses')}>
              {(() => {
                const list = db.expenses.filter((e) => inRange(e.date))
                // salaries are an expense too: what was recorded for the period, less deductions
                const salaries = db.payroll.filter((p) => inRange(p.date) && (p.kind === 'accrual' || p.kind === 'bonus' || p.kind === 'deduction')).reduce((s, p) => s + (p.kind === 'deduction' ? -p.amount : p.amount), 0)
                const rows = [
                  ...db.expenseCategories.map((c) => ({ c, v: list.filter((e) => e.categoryId === c.id).reduce((s, e) => s + e.amount, 0) })),
                  { c: { id: 'ex-salaries', name: { ar: 'رواتب', en: 'Salaries' } }, v: salaries }
                ].filter((x) => x.v)
                const total = rows.reduce((s, x) => s + x.v, 0)
                if (!rows.length) return <Empty />
                return (
                  <>
                  <div className="mb-8">
                    <Bars
                      label={m('ch.expenses')}
                      rows={[...rows].sort((a, b) => b.v - a.v).map(({ c, v }) => ({ key: c.id, label: pick(c.name), a: Math.max(v, 0), value: `${fmtMoney(v)} ${t('cur.SAR')}`, note: `${((v / total) * 100).toFixed(1)}%` }))}
                    />
                  </div>
                  <Table head={[m('col.category'), m('col.value'), m('col.share')]} foot={[m('exp.total'), <Money key="t" value={total} className="font-semibold text-ink" />, '']}>
                    {rows
                      .sort((a, b) => b.v - a.v)
                      .map(({ c, v }) => (
                        <tr key={c.id} className="border-t border-rule-soft">
                          <td className="py-3 pe-3 text-ink">{pick(c.name)}</td>
                          <td className="py-3 pe-3 text-end">
                            <Money value={v} className="font-semibold text-ink" />
                          </td>
                          <td className="num py-3 text-end text-ink-2">{((v / total) * 100).toFixed(1)}%</td>
                        </tr>
                      ))}
                  </Table>
                  </>
                )
              })()}
            </Panel>
          )}

          {report === 'payroll' && db.employees.length > 0 && (
            <Panel title={m('ch.payroll')}>
              <Bars
                label={m('ch.payroll')}
                series={[m('col.accrued'), m('col.paid')]}
                rows={db.employees.map((e) => {
                  const own = db.payroll.filter((p) => p.employeeId === e.id)
                  const acc = own.filter((p) => p.kind === 'accrual' || p.kind === 'bonus').reduce((s, p) => s + p.amount, 0)
                  const paid = own.filter((p) => p.kind !== 'accrual' && p.kind !== 'bonus').reduce((s, p) => s + p.amount, 0)
                  return { key: e.id, label: e.name, a: Math.abs(acc), b: Math.abs(paid), value: `${fmtMoney(Math.abs(paid - acc))} ${t('cur.SAR')}`, note: m('ch.payNote', { acc: fmtMoney(Math.abs(acc)), paid: fmtMoney(Math.abs(paid)) }) }
                })}
              />
            </Panel>
          )}
          {report === 'payroll' && (
            <Panel title={m('r.payroll')}>
              <Table head={[m('col.employee'), m('col.accrued'), m('col.paid'), m('col.owed')]} foot={[m('pay.total'), '', '', <Money key="t" value={db.employees.reduce((s, e) => s + Math.min(employeeBalance(e.id, db.payroll), 0), 0)} className="font-semibold text-owe" />]}>
                {db.employees.map((e) => {
                  const own = db.payroll.filter((p) => p.employeeId === e.id)
                  const acc = own.filter((p) => p.kind === 'accrual' || p.kind === 'bonus').reduce((s, p) => s + p.amount, 0)
                  const paid = own.filter((p) => p.kind !== 'accrual' && p.kind !== 'bonus').reduce((s, p) => s + p.amount, 0)
                  return (
                    <tr key={e.id} className="border-t border-rule-soft">
                      <td className="py-3 pe-3 text-ink">{e.name}</td>
                      <td className="py-3 pe-3 text-end">
                        <Money value={acc} className="text-ink-2" />
                      </td>
                      <td className="py-3 pe-3 text-end">
                        <Money value={paid} className="text-cash" />
                      </td>
                      <td className="py-3 text-end">
                        <Money value={paid - acc} className={cn('font-semibold', paid - acc < 0 ? 'text-owe' : 'text-ink')} />
                      </td>
                    </tr>
                  )
                })}
              </Table>
            </Panel>
          )}

          {report === 'closings' && <ClosingsReport from={from} />}

          {report === 'audit' && <AuditReport />}
        </div>
      </div>
    </div>
  )

  function StockReport({ products: list, categories: cats }: { products: typeof products; categories: typeof categories }) {
    const tracked = list.filter((p) => p.active && p.stock !== null)
    const value = (p: (typeof list)[number]) => Math.round(((p.stock ?? 0) * (p.units[0]?.cost ?? 0)) / 1000)
    const rows = cats
      .filter((c) => !c.parentId)
      .map((c) => {
        const ps = tracked.filter((p) => mainOf(cats, p.categoryId)?.id === c.id)
        return { c, n: ps.length, v: ps.reduce((s, p) => s + value(p), 0) }
      })
      .filter((x) => x.n)
      .sort((a, b) => b.v - a.v)
    const total = rows.reduce((s, x) => s + x.v, 0)
    const low = tracked.filter((p) => p.reorderAt !== undefined && (p.stock ?? 0) <= p.reorderAt && (p.stock ?? 0) > 0).length
    const out = tracked.filter((p) => (p.stock ?? 0) <= 0).length
    return (
      <>
        <div className="grid grid-cols-3 gap-x-10 gap-y-7">
          <Kpi label={m('stock.total')} value={<Money value={total} className="text-[22px] font-semibold text-ink" />} />
          <Kpi label={m('stock.low')} value={<span className="num text-[22px] font-semibold text-warn">{low}</span>} />
          <Kpi label={m('stock.out')} value={<span className="num text-[22px] font-semibold text-owe">{out}</span>} />
        </div>
        {rows.length > 0 && (
          <Panel title={m('ch.stock')}>
            <Bars label={m('ch.stock')} rows={rows.map(({ c, n, v }) => ({ key: c.id, label: pick(c.name), a: v, value: `${fmtMoney(v)} ${t('cur.SAR')}`, note: `${n} · ${total ? ((v / total) * 100).toFixed(1) : '0.0'}%` }))} />
          </Panel>
        )}
        <Panel title={m('r.stock')}>
          <Table head={[m('col.category'), m('col.items'), m('col.value'), m('col.share')]}>
            {rows.map(({ c, n, v }) => (
              <tr key={c.id} className="border-t border-rule-soft">
                <td className="py-3 pe-3 text-ink">{pick(c.name)}</td>
                <td className="num py-3 pe-3 text-end text-ink-2">{n}</td>
                <td className="py-3 pe-3 text-end">
                  <Money value={v} className="font-semibold text-ink" />
                </td>
                <td className="num py-3 text-end text-ink-2">{total ? ((v / total) * 100).toFixed(1) : '0.0'}%</td>
              </tr>
            ))}
          </Table>
        </Panel>
      </>
    )
  }
}

/**
 * «الديون والدفعات» (owner, 2026-11-28): customers or suppliers, what is owed
 * now, what was added and paid in the period with a chart by day, the largest
 * balances as bars, and every account with its last payment. Riyals are never
 * added to another currency; those accounts are counted on their own line.
 */
function DebtsReport({ side, onSide, f }: { side: AccountType; onSide: (s: AccountType) => void; f: ReturnType<typeof debtsFigures> }) {
  const { t, lang } = useI18n()
  const m = useMessages(RM)
  const navigate = useNavigate()
  const customers = side === 'debtor'
  const sinceText = (iso: string) => {
    const days = Math.floor((Date.now() - new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).getTime()) / DAY_MS)
    return days <= 0 ? m('d.today') : m('d.ago', { days: countOf(lang, days, DAY_FORMS) })
  }
  const top: BarRow[] = f.rows
    .filter((r) => r.currency === 'SAR' && r.balance > 0)
    .slice(0, 10)
    .map((r) => ({ key: r.account.id, label: r.name, a: r.balance, value: `${fmtMoney(r.balance)} ${t('cur.SAR')}`, note: r.lastPayment ? `${m('col.lastPayment')}: ${sinceText(r.lastPayment)}` : m('d.never') }))
  const curName = (c: string) => (c === 'SAR' ? t('cur.SAR') : c)
  return (
    <>
      <div className="flex flex-wrap items-center gap-4">
        <Segmented
          value={side}
          onChange={onSide}
          options={[
            { value: 'debtor', label: m('d.customers') },
            { value: 'creditor', label: m('d.suppliers') }
          ]}
        />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-x-8 gap-y-7">
        <Kpi label={m(customers ? 'd.outCustomers' : 'd.outSuppliers')} value={<Money value={f.sar.outstanding} className={cn('text-[22px] font-semibold', customers ? 'text-credit' : 'text-owe')} />} />
        <Kpi label={m('d.newDebts')} value={<Money value={f.sar.debts} className="text-[22px] font-semibold text-ink" />} />
        <Kpi label={m(customers ? 'd.collected' : 'd.paidOut')} value={<Money value={f.sar.payments} className="text-[22px] font-semibold text-cash" />} />
        <Kpi label={m('d.owing')} value={<span className="num text-[22px] font-semibold text-ink">{f.owing}</span>} />
        <Kpi label={m('d.late')} value={<span className={cn('num text-[22px] font-semibold', f.late ? 'text-warn' : 'text-ink-3')}>{f.late}</span>} />
      </div>
      {(f.credit > 0 || f.others.length > 0) && (
        <div className="-mt-6 grid gap-1 text-xs text-ink-2">
          {f.credit > 0 && <span>{m('d.credit', { amount: fmtMoney(f.credit) })}</span>}
          {f.others.map((o) => (
            <span key={o.currency} className="num">
              {m('d.other')} · {m('d.otherLine', { currency: o.currency, outstanding: fmtMoney(o.outstanding), debts: fmtMoney(o.debts), payments: fmtMoney(o.payments) })}
            </span>
          ))}
        </div>
      )}
      <Panel title={m('d.byDay')}>
        <PairColumns data={f.days} names={[m('d.debtsSeries'), m('d.paymentsSeries')]} label={m('d.byDay')} />
      </Panel>
      <Panel title={m('d.top')}>{top.length ? <Bars rows={top} label={m('d.top')} /> : <Empty />}</Panel>
      <Panel title={m('d.accounts')}>
        {f.rows.length === 0 ? (
          <Empty />
        ) : (
          <Table
            head={[m('col.account'), m('col.balance'), m('col.debts'), m('col.payments'), m('col.lastPayment')]}
            foot={[
              m(customers ? 'd.outCustomers' : 'd.outSuppliers'),
              <Money key="b" value={f.sar.outstanding} className="font-semibold text-ink" />,
              <Money key="d" value={f.sar.debts} className="font-semibold text-ink" />,
              <Money key="p" value={f.sar.payments} className="font-semibold text-cash" />,
              ''
            ]}
          >
            {f.rows.map((r) => (
              <tr key={r.account.id} className="border-t border-rule-soft">
                <td className="py-3 pe-3">
                  <button type="button" onClick={() => navigate(`/accounts?account=${r.account.id}`)} className="text-start font-medium text-mada hover:underline">
                    {r.name}
                  </button>
                  {r.currency !== 'SAR' && <span className="ms-2 text-2xs text-ink-3">{curName(r.currency)}</span>}
                </td>
                <td className="py-3 pe-3 text-end">
                  <Money value={r.balance} currency={r.currency} className={cn('font-semibold', r.balance < 0 ? 'text-cash' : r.balance === 0 ? 'text-ink-3' : customers ? 'text-credit' : 'text-owe')} />
                </td>
                <td className="py-3 pe-3 text-end">{r.debts ? <Money value={r.debts} currency={r.currency} className="text-ink-2" /> : <span className="text-ink-3">—</span>}</td>
                <td className="py-3 pe-3 text-end">{r.payments ? <Money value={r.payments} currency={r.currency} className="text-cash" /> : <span className="text-ink-3">—</span>}</td>
                <td className="whitespace-nowrap py-3 text-end text-ink-2">{r.lastPayment ? sinceText(r.lastPayment) : <span className="text-ink-3">{m('d.never')}</span>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </>
  )
}

/** every closed day in the period, as it stands after any correction; a day opens on the closing page */
function ClosingsReport({ from }: { from: number }) {
  const { lang } = useI18n()
  const m = useMessages(RM)
  const dateMode = useSettings((s) => s.dateMode)
  const navigate = useNavigate()
  const shifts = useDb((s) => s.shifts)
  const rows = shifts
    .filter((s) => s.closing && new Date(s.openedAt).getTime() >= from)
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
    .map((s) => ({ s, c: closingNow(s.closing!) }))
  const short = rows.reduce((a, r) => a + Math.min(r.c.difference, 0), 0)
  const over = rows.reduce((a, r) => a + Math.max(r.c.difference, 0), 0)
  const open = (id: string, edit?: boolean) => navigate(`/closing?shift=${id}${edit ? '&edit=1' : ''}`)
  return (
    <>
      <div className="grid grid-cols-3 gap-x-10 gap-y-7">
        <Kpi label={m('cl.count')} value={<span className="num text-[22px] font-semibold text-ink">{rows.length}</span>} />
        <Kpi label={m('cl.short')} value={<Money value={short} className={cn('text-[22px] font-semibold', short ? 'text-owe' : 'text-ink-3')} />} />
        <Kpi label={m('cl.over')} value={<Money value={over} signed className={cn('text-[22px] font-semibold', over ? 'text-cash' : 'text-ink-3')} />} />
      </div>
      {rows.length > 0 && (
        <Panel title={m('ch.closings')}>
          <SignedColumns label={m('ch.closings')} data={[...rows].reverse().map(({ s, c }) => ({ key: s.id, label: fmtShortDate(s.businessDate + 'T12:00:00', lang, 'g').slice(0, 5), value: c.difference }))} />
        </Panel>
      )}
      <Panel title={m('r.closings')}>
        {rows.length === 0 ? (
          <Empty />
        ) : (
          <Table head={[m('col.date'), m('col.by'), m('col.sales'), m('col.counted'), m('col.diff'), '']}>
            {rows.map(({ s, c }) => {
              const note = c.corrected ? s.closing!.corrections!.at(-1)!.reason : s.closing!.note
              const adjust = s.closing!.adjust
              // what the records added to or took off the entered amount, so sales − entered reads as the difference
              const moves = adjust ? ADJUST_KEYS.filter((k) => adjust[k] !== 0).map((k) => `${m(`adj.${k}`)} ${signedMoney(adjustSign(k) * adjust[k])}`) : []
              return (
                <tr key={s.id} className="border-t border-rule-soft">
                  <td className="py-3 pe-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => open(s.id)} className="text-start font-medium text-mada hover:underline">
                        {fmtLongDate(s.businessDate + 'T12:00:00', lang, dateMode, true)}
                      </button>
                      {c.corrected && <Badge tone="warn">{m('cl.corrected')}</Badge>}
                    </div>
                    {note && <div className="mt-0.5 text-xs text-ink-3">{note}</div>}
                  </td>
                  <td className="whitespace-nowrap py-3 pe-3 text-end text-ink-2">{userName(s.closing!.closedBy)}</td>
                  <td className="py-3 pe-3 text-end">
                    <Money value={c.expected} className="text-ink-2" />
                  </td>
                  <td className="py-3 pe-3 text-end">
                    <Money value={c.total} className="text-ink" />
                    {moves.length > 0 && <div className="num mt-0.5 whitespace-nowrap text-xs text-ink-3">{moves.join(' · ')}</div>}
                  </td>
                  <td className="py-3 pe-3 text-end">
                    {c.difference ? <Money value={c.difference} signed className={cn('font-semibold', c.difference < 0 ? 'text-owe' : 'text-cash')} /> : <Badge tone="cash">{m('cl.matched')}</Badge>}
                  </td>
                  <td className="py-1.5 text-end">
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" onClick={() => open(s.id)}>
                        {m('cl.open')}
                      </Button>
                      <Button size="sm" icon={<PencilLine className="size-4" />} onClick={() => open(s.id, true)}>
                        {m('cl.edit')}
                      </Button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </Table>
        )}
      </Panel>
    </>
  )
}

function Kpi({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-ink-3">{label}</div>
      <div className="mt-1.5">{value}</div>
    </div>
  )
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 not-first:border-t not-first:border-rule-soft not-first:pt-10">
      <h3 className="mb-5 text-lg font-semibold text-ink">{title}</h3>
      {children}
    </section>
  )
}

function Table({ head, children, foot }: { head: string[]; children: ReactNode; foot?: ReactNode[] }) {
  // on a narrow window a wide table scrolls sideways instead of running past the page
  return (
    <div className="overflow-x-auto">
    <table className="w-full">
      <thead className="text-xs text-ink-3">
        <tr>
          {head.map((h, i) => (
            <th key={i} className={cn('border-b border-rule pb-3 pe-3 font-medium', i === 0 ? 'text-start' : 'text-end')}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
      {foot && (
        <tfoot>
          <tr className="border-t border-rule">
            {foot.map((f, i) => (
              <td key={i} className={cn('pt-3 pe-3 font-semibold text-ink', i === 0 ? 'text-start' : 'text-end')}>
                {f}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
    </div>
  )
}

function Line({ k, v, top }: { k: ReactNode; v: ReactNode; top?: boolean }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4', top && 'mt-2 border-t border-rule-soft pt-4')}>
      <dt className="text-ink-2">{k}</dt>
      <dd>{v}</dd>
    </div>
  )
}

function Empty() {
  const m = useMessages(RM)
  return <p className="py-12 text-center text-ink-3">{m('noData')}</p>
}
