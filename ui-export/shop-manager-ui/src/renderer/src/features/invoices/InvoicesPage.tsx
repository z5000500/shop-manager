import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Ban, FileDown, PencilLine, Printer, Search, Undo2, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { matches, normalizeArabic } from '@/lib/arabic'
import { fmtLongDate, fmtShortDate, fmtTime } from '@/lib/format'
import { fmtMoney } from '@/lib/money'
import { currentShift, users } from '@/data/demo'
import type { Invoice, PaymentMethod } from '@/data/types'
import { anyAccount, useDb } from '@/store/db'
import { useSettings } from '@/store/settings'
import { Button } from '@/components/ui/Button'
import { Money } from '@/components/ui/Money'
import { Segmented } from '@/components/ui/Segmented'
import { toast } from '@/components/ui/Toast'
import { TopbarSlot } from '@/components/shell/Topbar'
import { INK_HEX } from '@/components/ui/Plate'
import { Receipt } from '@/features/receipt/Receipt'
import { IM } from './messages'
import { PrintSlot, StatusBadge } from './shared'
import { InvoiceEditor } from './InvoiceEditor'
import { CancelInvoiceDialog, ReturnDialog } from './ReturnDialogs'

type Range = 'today' | 'yesterday' | '7d' | 'month' | 'all'
const DAY = 86_400_000
const METHOD_KEY = { cash: 'pay.cash', mada: 'pay.madaShort', transfer: 'pay.transfer', credit: 'pay.credit' } as const

function inRange(at: string, range: Range): boolean {
  const t = new Date(at).getTime()
  const open = new Date(currentShift.openedAt).getTime() // business day starts at shift open, ends after midnight
  if (range === 'today') return t >= open
  if (range === 'yesterday') return t >= open - DAY && t < open
  if (range === '7d') return t >= open - 6 * DAY
  if (range === 'month') {
    const d = new Date(open)
    return t >= new Date(d.getFullYear(), d.getMonth(), 1).getTime()
  }
  return true
}

export function InvoicesPage() {
  const { t, lang } = useI18n()
  const m = useMessages(IM)
  const dateMode = useSettings((s) => s.dateMode)
  const [params, setParams] = useSearchParams()
  const invoices = useDb((s) => s.invoices)
  const creditNotes = useDb((s) => s.creditNotes)
  const accounts = useDb((s) => s.accounts)
  const contacts = useDb((s) => s.contacts)
  const reprint = useDb((s) => s.reprint)
  const [q, setQ] = useState('')
  const [range, setRange] = useState<Range>('today')
  const [method, setMethod] = useState<PaymentMethod | 'all'>('all')
  const [adjusted, setAdjusted] = useState(false)
  const [editing, setEditing] = useState<Invoice | null>(null)
  const [returning, setReturning] = useState<Invoice | null>(null)
  const [cancelling, setCancelling] = useState<Invoice | null>(null)
  const [printing, setPrinting] = useState<{ inv: Invoice; copy: boolean } | null>(null)

  const customerOf = (inv: Invoice) => {
    const a = accounts.find((x) => x.id === inv.customerAccountId) ?? anyAccount(inv.customerAccountId)
    return a ? contacts.find((c) => c.id === a.contactId)?.name : undefined
  }
  const cashierOf = (inv: Invoice) => users.find((u) => u.id === inv.cashierId)?.name ?? ''

  // a number typed in the search box finds the invoice whatever the period
  const byNumber = /^\d+$/.test(q.trim())
  const list = useMemo(() => {
    const nq = normalizeArabic(q)
    return invoices
      .filter((i) => byNumber || inRange(i.issuedAt, range))
      .filter((i) => method === 'all' || i.payments.some((p) => p.method === method))
      .filter((i) => !adjusted || ['returned', 'partially-returned', 'cancelled', 'replaced'].includes(i.status) || !!i.replaces)
      .filter((i) => !nq || (byNumber ? i.number.includes(q.trim()) : matches(nq, customerOf(i) ?? '', cashierOf(i))))
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoices, q, range, method, adjusted, byNumber, accounts, contacts])

  const selectedNo = params.get('no')
  const selected = invoices.find((i) => i.number === selectedNo) ?? list[0] ?? null
  const select = (inv: Invoice) => {
    const next = new URLSearchParams(params)
    next.set('no', inv.number)
    setParams(next, { replace: true })
  }

  // print after the print-only receipt has rendered
  useEffect(() => {
    if (!printing) return
    const id = setTimeout(() => {
      window.print()
      setPrinting(null)
    }, 60)
    return () => clearTimeout(id)
  }, [printing])

  const sum = list.filter((i) => i.status !== 'cancelled' && i.status !== 'replaced').reduce((a, i) => a + i.total, 0)
  const locked = (inv: Invoice) => ['cancelled', 'replaced', 'returned'].includes(inv.status)

  return (
    <div className="flex h-full min-h-0">
      <TopbarSlot>
        <span className="text-[13px] text-ink-2">
          <span className="num">{list.length}</span> · <Money value={sum} />
        </span>
      </TopbarSlot>

      <section className="flex min-w-0 flex-1 flex-col border-e border-rule-soft bg-paper">
        <div className="flex shrink-0 flex-wrap items-center gap-3 px-8 pb-5 pt-6 short:pb-4 short:pt-5">
          <label className="relative flex h-10 w-[260px] items-center">
            <Search className="pointer-events-none absolute start-3 size-4 text-ink-3" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={m('search')}
              className="h-10 w-full rounded-lg border border-rule bg-field pe-8 ps-9 text-sm outline-none placeholder:text-ink-3 focus:border-mada focus:ring-2 focus:ring-mada-line"
            />
            {q && (
              <button type="button" onClick={() => setQ('')} className="absolute end-2 inline-flex size-6 items-center justify-center rounded text-ink-3 hover:text-ink" aria-label={t('common.close')}>
                <X className="size-3.5" />
              </button>
            )}
          </label>
          <Segmented value={range} onChange={setRange} options={(['today', 'yesterday', '7d', 'month', 'all'] as const).map((r) => ({ value: r, label: m(`range.${r}`) }))} />
          <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod | 'all')} className="h-10 rounded-lg border border-rule bg-field px-3 text-sm outline-none focus:border-mada" aria-label={m('col.paid')}>
            <option value="all">{m('allMethods')}</option>
            {(['cash', 'mada', 'transfer', 'credit'] as const).map((x) => (
              <option key={x} value={x}>
                {t(METHOD_KEY[x])}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-pressed={adjusted}
            onClick={() => setAdjusted(!adjusted)}
            className={cn('h-10 rounded-lg border px-3 text-[13px] font-medium', adjusted ? 'border-rail bg-rail text-on-rail' : 'border-rule bg-field text-ink-2 hover:text-ink')}
          >
            {m('onlyAdjusted')}
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-10 bg-paper text-xs text-ink-3">
              <tr>
                <th className="h-11 border-b border-rule pe-3 ps-8 text-start font-medium">{m('col.no')}</th>
                <th className="h-11 border-b border-rule px-3 text-start font-medium">{m('col.when')}</th>
                <th className="h-11 border-b border-rule px-3 text-start font-medium">{m('col.customer')}</th>
                <th className="h-11 border-b border-rule px-3 text-center font-medium">{m('col.items')}</th>
                <th className="h-11 border-b border-rule px-3 text-start font-medium">{m('col.paid')}</th>
                <th className="h-11 border-b border-rule px-3 text-end font-medium">{m('col.total')}</th>
                <th className="h-11 border-b border-rule pe-8 ps-3 text-start font-medium">{m('col.status')}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((inv) => {
                const on = selected?.id === inv.id
                const dim = inv.status === 'cancelled' || inv.status === 'replaced'
                return (
                  <tr key={inv.id} onClick={() => select(inv)} className={cn('cursor-pointer', on ? 'bg-select' : 'hover:bg-paper-2/60')} aria-selected={on}>
                    <td className="num border-b border-rule-soft py-3.5 pe-3 ps-8 font-semibold text-ink">{inv.number}</td>
                    <td className="border-b border-rule-soft px-3 py-3.5 text-ink-2">
                      <div className="text-ink">{fmtTime(inv.issuedAt, lang)}</div>
                      <div className="text-xs text-ink-3">{range === 'today' && !byNumber ? cashierOf(inv) : fmtShortDate(inv.issuedAt, lang, 'g')}</div>
                    </td>
                    <td className="max-w-[180px] truncate border-b border-rule-soft px-3 py-3.5 text-ink-2">{customerOf(inv) ? <bdi className="text-ink">{customerOf(inv)}</bdi> : m('walkIn')}</td>
                    <td className="num border-b border-rule-soft px-3 py-3.5 text-center text-ink-2">{inv.lines.length}</td>
                    <td className="border-b border-rule-soft px-3 py-3.5">
                      <span className="flex flex-wrap gap-1">
                        {inv.payments.map((p) => (
                          <span key={p.method} className="inline-flex items-center gap-1 text-xs text-ink-2">
                            <span className="size-2 rounded-[3px]" style={{ background: INK_HEX[p.method] }} />
                            {t(METHOD_KEY[p.method])}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className={cn('num border-b border-rule-soft px-3 py-3.5 text-end font-semibold', dim ? 'text-ink-3 line-through' : 'text-ink')}>{fmtMoney(inv.total)}</td>
                    <td className="border-b border-rule-soft py-3.5 pe-8 ps-3">
                      <StatusBadge status={inv.status} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {list.length === 0 && (
            <div className="px-8 py-20 text-center">
              <div className="text-[15px] font-medium text-ink">{m('none')}</div>
              <div className="mt-1 text-sm text-ink-3">{m('noneHint')}</div>
            </div>
          )}
        </div>
      </section>

      {selected && (
        <aside className="flex w-[400px] shrink-0 flex-col bg-paper 2xl:w-[440px]">
          <div className="shrink-0 border-b border-rule-soft px-7 pb-6 pt-6">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-lg font-semibold text-ink">{m('invoice', { no: selected.number })}</h2>
              <StatusBadge status={selected.status} />
            </div>
            <p className="mt-1.5 text-xs leading-5 text-ink-3">
              {fmtLongDate(selected.issuedAt, lang, dateMode)} · {fmtTime(selected.issuedAt, lang)} · {m('by', { name: cashierOf(selected) })}
            </p>
            {selected.replacedBy && (
              <Link to={`/invoices?no=${selected.replacedBy.number}`} replace className="mt-4 flex items-center justify-between gap-3 border-s-4 border-mada-line bg-mada-soft px-4 py-2.5 text-[13px] text-mada">
                <span>{m('replacedBy', { no: selected.replacedBy.number })}</span>
                <span className="font-semibold">{m('open')}</span>
              </Link>
            )}
            {selected.replaces && (
              <Link to={`/invoices?no=${selected.replaces.number}`} replace className="mt-4 block border-s-4 border-rule-strong px-4 py-2.5 text-[13px] text-ink-2 hover:bg-paper-2">
                {m('replaces', { no: selected.replaces.number })}
                {selected.reason && <span className="text-ink-3"> · {selected.reason}</span>}
              </Link>
            )}
            <div className="mt-5 grid grid-cols-4 gap-2">
              <Button
                size="sm"
                variant="primary"
                icon={<Printer className="size-4" />}
                title={m('printHint')}
                onClick={() => {
                  reprint(selected.id)
                  setPrinting({ inv: selected, copy: true })
                }}
              >
                {m('printCopy')}
              </Button>
              <Button size="sm" icon={<PencilLine className="size-4" />} disabled={locked(selected) || selected.status === 'partially-returned'} onClick={() => setEditing(selected)}>
                {m('edit')}
              </Button>
              <Button size="sm" icon={<Undo2 className="size-4" />} disabled={locked(selected)} onClick={() => setReturning(selected)}>
                {m('return')}
              </Button>
              <Button size="sm" variant="danger" icon={<Ban className="size-4" />} disabled={locked(selected) || selected.status === 'partially-returned'} onClick={() => setCancelling(selected)} title={m('cancel')}>
                {t('common.cancel')}
              </Button>
            </div>
            {locked(selected) && <p className="mt-3 text-xs text-ink-3">{m('lockedHint')}</p>}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-7 py-6">
            <div className="flex justify-center">
              <Receipt invoice={selected} lang={lang} className="shadow-lift" />
            </div>

            <h3 className="mb-2 mt-8 text-sm font-semibold text-ink">{m('history')}</h3>
            <ol className="grid text-[13px]">
              <li className="border-b border-rule-soft py-3">
                <span className="font-medium text-ink">{m('issued')}</span> · {fmtShortDate(selected.issuedAt, lang, 'g')} {fmtTime(selected.issuedAt, lang)} · {cashierOf(selected)}
              </li>
              {(selected.reprints ?? 0) > 0 && <li className="border-b border-rule-soft py-3 text-ink-2">{m('reprinted', { n: selected.reprints ?? 0 })}</li>}
              {creditNotes
                .filter((n) => n.invoiceId === selected.id)
                .map((n) => (
                  <li key={n.id} className="border-b border-rule-soft py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-ink">
                        {m('note', { no: n.number })} · {m(`noteKind.${n.kind}`)}
                      </span>
                      <Money value={-n.total} className="font-semibold text-owe" />
                    </div>
                    <div className="mt-0.5 text-xs text-ink-2">
                      {fmtShortDate(n.at, lang, 'g')} {fmtTime(n.at, lang)} · {m('reason')}: {n.reason}
                    </div>
                    {n.refund.map((r) => (
                      <div key={r.method} className="text-xs text-ink-3">
                        {m('refundTo', { amount: fmtMoney(r.amount), method: t(METHOD_KEY[r.method]) })}
                      </div>
                    ))}
                  </li>
                ))}
            </ol>
            <button type="button" onClick={() => toast(m('pdfLater'), 'info')} className="mt-4 inline-flex items-center gap-1.5 rounded-md py-1 text-[13px] font-medium text-mada hover:underline">
              <FileDown className="size-4" /> PDF · Excel
            </button>
          </div>
        </aside>
      )}

      <InvoiceEditor
        invoice={editing}
        onClose={() => setEditing(null)}
        onSaved={(inv, print) => {
          setEditing(null)
          select(inv)
          if (print) setPrinting({ inv, copy: false })
        }}
      />
      <ReturnDialog invoice={returning} onClose={() => setReturning(null)} />
      <CancelInvoiceDialog invoice={cancelling} onClose={() => setCancelling(null)} />
      <PrintSlot invoice={printing?.inv ?? null} copy={printing?.copy} />
    </div>
  )
}
