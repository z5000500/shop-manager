import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { BadgePercent, Boxes, ChartColumn, FileDown, IdCard, Lock, Package, PencilLine, UsersRound, Wallet, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { fmtLongDate, fmtShortDate } from '@/lib/format'
import { fmtCount, fmtMoney, fmtWeight, type Halalas } from '@/lib/money'
import { currentShift, users } from '@/data/demo'
import type { PaymentMethod } from '@/data/types'
import { employeeBalance, useDb } from '@/store/db'
import { mainOf, useCatalog } from '@/store/catalog'
import { useSettings } from '@/store/settings'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Money } from '@/components/ui/Money'
import { Segmented } from '@/components/ui/Segmented'
import { toast } from '@/components/ui/Toast'
import { INK_HEX } from '@/components/ui/Plate'
import { SplitBar } from '@/components/charts/SplitBar'
import { Columns } from '@/components/charts/Columns'
import { ADJUST_KEYS, adjustSign, closingNow } from '@/features/closing/calc'
import { RM } from './messages'

const signedMoney = (v: Halalas) => `${v < 0 ? '−' : '+'}${fmtMoney(Math.abs(v))}`

type Report = 'sales' | 'products' | 'cashiers' | 'vat' | 'stock' | 'expenses' | 'payroll' | 'closings'
type Range = 'today' | '7' | '30' | 'month'
const REPORTS: { id: Report; icon: LucideIcon }[] = [
  { id: 'sales', icon: ChartColumn },
  { id: 'products', icon: Package },
  { id: 'cashiers', icon: UsersRound },
  { id: 'vat', icon: BadgePercent },
  { id: 'stock', icon: Boxes },
  { id: 'expenses', icon: Wallet },
  { id: 'payroll', icon: IdCard },
  { id: 'closings', icon: Lock }
]
const METHODS: PaymentMethod[] = ['cash', 'mada', 'credit', 'transfer']
const DAY = 86_400_000

function rangeStart(r: Range): number {
  const now = new Date()
  if (r === 'today') return new Date(currentShift.openedAt).getTime()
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

  const inputVat = db.purchases.filter((p) => inRange(p.date) && p.status === 'received' && p.currency === 'SAR').reduce((s, p) => s + p.tax, 0)
  const inputReturns = db.purchaseReturns.filter((r) => inRange(r.date) && r.currency === 'SAR').reduce((s, r) => s + r.tax, 0)
  const netVat = sales.outputVat - sales.returnsVat - (inputVat - inputReturns)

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
        <p className="mt-6 px-4 text-xs leading-5 text-ink-3">{m('demo')}</p>
      </nav>

      <div className="min-w-0 flex-1 overflow-y-auto bg-paper">
        <div className="mx-auto grid max-w-[1160px] gap-12 px-10 py-8 text-[13px] short:gap-10 short:px-8 short:py-6">
          <header className="flex flex-wrap items-center gap-4">
            <h2 className="flex-1 text-xl font-semibold text-ink">{m(`r.${report}`)}</h2>
            {!['stock', 'payroll'].includes(report) && <Segmented value={range} onChange={setRange} options={(['today', '7', '30', 'month'] as const).map((r) => ({ value: r, label: m(`range.${r}`) }))} />}
            <Button size="sm" icon={<FileDown className="size-4" />} onClick={() => toast(m('exportLater'), 'info')}>
              {m('export')}
            </Button>
          </header>

          {report === 'sales' && (
            <>
              <div className="grid grid-cols-2 gap-x-10 gap-y-7 md:grid-cols-4">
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
                <Table head={[m('col.cashier'), m('col.count'), m('col.total'), m('col.avg')]}>
                  {sales.cashiers.map(([id, c]) => (
                    <tr key={id} className="border-t border-rule-soft">
                      <td className="py-3 pe-3 text-ink">{users.find((u) => u.id === id)?.name ?? id}</td>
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
              )}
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
                )
              })()}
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
                  <td className="whitespace-nowrap py-3 pe-3 text-end text-ink-2">{users.find((u) => u.id === s.closing!.closedBy)?.name}</td>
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
  return (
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
