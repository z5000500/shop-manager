import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Ban, Printer, Search, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { matches, normalizeArabic } from '@/lib/arabic'
import { fmtLongDate, fmtRelative, fmtShortDate, fmtTime } from '@/lib/format'
import { fmtMoney } from '@/lib/money'
import type { Voucher, VoucherKind } from '@/data/types'
import { anyAccount, userName, useDb } from '@/store/db'
import { useSettings } from '@/store/settings'
import { errorText } from '@/lib/bridge'
import { printReceipt } from '@/lib/print'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DateField, primaryCalendar } from '@/components/ui/DateField'
import { Dialog } from '@/components/ui/Dialog'
import { Money } from '@/components/ui/Money'
import { INK_HEX } from '@/components/ui/Plate'
import { Segmented } from '@/components/ui/Segmented'
import { toast } from '@/components/ui/Toast'
import { TopbarSlot } from '@/components/shell/Topbar'
import { ReasonField } from '@/features/invoices/shared'
import { localDay } from '@/lib/hijri'
import { VM } from './messages'
import { accountName, VoucherEditor, type VoucherStart } from './VoucherEditor'
import { VoucherPrintSlot, VoucherSlip } from './VoucherSlip'

const METHOD_KEY = { cash: 'pay.cash', mada: 'pay.madaShort', transfer: 'pay.transfer' } as const
const dayStart = (day: string) => new Date(day + 'T00:00:00').getTime()
const dayEnd = (day: string) => dayStart(day) + 86_400_000

/** «السندات»: payment vouchers to suppliers and receipt vouchers from customers, each spread over several accounts. */
export function VouchersPage() {
  const { t, lang } = useI18n()
  const m = useMessages(VM)
  const dateMode = useSettings((s) => s.dateMode)
  const [params, setParams] = useSearchParams()
  const vouchers = useDb((s) => s.vouchers)
  const contacts = useDb((s) => s.contacts)
  const cancelVoucher = useDb((s) => s.cancelVoucher)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<'all' | VoucherKind>('all')
  const [status, setStatus] = useState<'all' | 'posted' | 'cancelled'>('all')
  const today = localDay(new Date())
  // like the invoices page: the whole history at first, narrowed by the owner
  const [from, setFrom] = useState<string | null>(null)
  const [to, setTo] = useState<string | null>(null)
  const [start, setStart] = useState<VoucherStart | null>(null)
  const [cancelling, setCancelling] = useState<Voucher | null>(null)
  const [reason, setReason] = useState('')
  const [printing, setPrinting] = useState<Voucher | null>(null)

  useEffect(() => {
    const days = vouchers.map((v) => localDay(new Date(v.date))).sort()
    setFrom(days[0] ?? today)
    setTo(days.at(-1) ?? today)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const list = useMemo(() => {
    const nq = normalizeArabic(q)
    const s = from ? dayStart(from) : 0
    const e = to ? dayEnd(to) : Infinity
    return vouchers
      .filter((v) => {
        const at = new Date(v.date).getTime()
        return at >= s && at < e
      })
      .filter((v) => kind === 'all' || v.kind === kind)
      .filter((v) => status === 'all' || v.status === status)
      .filter((v) => !nq || v.number.toLowerCase().includes(nq) || v.lines.some((l) => matches(nq, accountName(l.accountId))))
      .sort((a, b) => b.date.localeCompare(a.date) || b.enteredAt.localeCompare(a.enteredAt))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vouchers, q, kind, status, from, to, contacts])

  const selectedNo = params.get('no')
  const selected = vouchers.find((v) => v.number === selectedNo) ?? list[0] ?? null
  const select = (number: string) => {
    const next = new URLSearchParams(params)
    next.set('no', number)
    setParams(next, { replace: true })
  }
  const sum = list.filter((v) => v.status === 'posted').reduce((a, v) => a + (v.kind === 'payment' ? v.total : -v.total), 0)

  // print after the print-only slip has rendered
  useEffect(() => {
    if (!printing) return
    const id = setTimeout(() => {
      void printReceipt().finally(() => setPrinting(null))
    }, 60)
    return () => clearTimeout(id)
  }, [printing])

  const confirmCancel = async () => {
    if (!cancelling) return
    if (!reason.trim()) return toast(m('cx.needReason'), 'warn')
    try {
      await cancelVoucher(cancelling.id, reason.trim())
      toast(m('cx.done', { no: cancelling.number }))
      setCancelling(null)
      setReason('')
    } catch (e) {
      toast(errorText(e), 'warn')
    }
  }

  const kindTone = (k: VoucherKind) => (k === 'payment' ? 'owe' : 'cash')

  return (
    <div className="flex h-full min-h-0">
      <TopbarSlot>
        <span className="text-[13px] text-ink-2">
          <span className="num">{list.length}</span> · <Money value={sum} />
        </span>
      </TopbarSlot>

      <section className="flex min-w-0 flex-1 flex-col border-e border-rule-soft bg-paper">
        <div className="flex shrink-0 flex-wrap items-center gap-3 px-8 pb-5 pt-6 short:pb-4 short:pt-5">
          <label className="relative flex h-10 w-[200px] items-center">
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
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              { value: 'all', label: m('kind.all') },
              { value: 'payment', label: m('kind.payment') },
              { value: 'receipt', label: m('kind.receipt') }
            ]}
          />
          <DateField value={from ?? today} max={to ?? today} onChange={setFrom} className="w-[176px]" aria-label={m('from')} />
          <DateField value={to ?? today} min={from ?? undefined} max={today} onChange={setTo} className="w-[176px]" aria-label={m('to')} />
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="h-10 rounded-lg border border-rule bg-field px-3 text-sm outline-none focus:border-mada" aria-label={m('col.status')}>
            {(['all', 'posted', 'cancelled'] as const).map((s) => (
              <option key={s} value={s}>
                {m(`st.${s}`)}
              </option>
            ))}
          </select>
          <div className="flex-1" />
          <Button variant="primary" onClick={() => setStart({ kind: 'payment' })}>
            {m('newPayment')}
          </Button>
          <Button variant="cash" onClick={() => setStart({ kind: 'receipt' })}>
            {m('newReceipt')}
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-10 bg-paper text-xs text-ink-3">
              <tr>
                <th className="h-11 border-b border-rule pe-3 ps-8 text-start font-medium">{m('col.no')}</th>
                <th className="h-11 border-b border-rule px-3 text-start font-medium">{m('col.date')}</th>
                <th className="h-11 border-b border-rule px-3 text-start font-medium">{m('col.kind')}</th>
                <th className="h-11 border-b border-rule px-3 text-start font-medium">{m('col.accounts')}</th>
                <th className="h-11 border-b border-rule px-3 text-start font-medium">{m('col.paid')}</th>
                <th className="h-11 border-b border-rule px-3 text-end font-medium">{m('col.total')}</th>
                <th className="h-11 border-b border-rule pe-8 ps-3 text-start font-medium">{m('col.status')}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((v) => {
                const on = selected?.id === v.id
                const dim = v.status === 'cancelled'
                const first = accountName(v.lines[0]?.accountId ?? '')
                return (
                  <tr key={v.id} onClick={() => select(v.number)} className={cn('cursor-pointer', on ? 'bg-select' : 'hover:bg-paper-2/60')} aria-selected={on}>
                    <td className="num border-b border-rule-soft py-3.5 pe-3 ps-8 font-semibold text-ink">{v.number}</td>
                    <td className="num border-b border-rule-soft px-3 py-3.5 text-ink-2">{fmtShortDate(v.date, lang, primaryCalendar(dateMode))}</td>
                    <td className="border-b border-rule-soft px-3 py-3.5">
                      <Badge tone={kindTone(v.kind)}>{m(`kind.${v.kind}`)}</Badge>
                    </td>
                    <td className="max-w-[240px] truncate border-b border-rule-soft px-3 py-3.5 text-ink">
                      <bdi>{first}</bdi>
                      {v.lines.length > 1 && <span className="num text-ink-3"> +{v.lines.length - 1}</span>}
                    </td>
                    <td className="border-b border-rule-soft px-3 py-3.5">
                      <span className="flex flex-wrap gap-1">
                        {v.paid.map((p) => (
                          <span key={p.method} className="inline-flex items-center gap-1 text-xs text-ink-2">
                            <span className="size-2 rounded-[3px]" style={{ background: INK_HEX[p.method] }} />
                            {t(METHOD_KEY[p.method])}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className={cn('num border-b border-rule-soft px-3 py-3.5 text-end font-semibold', dim ? 'text-ink-3 line-through' : 'text-ink')}>{fmtMoney(v.total)}</td>
                    <td className="border-b border-rule-soft py-3.5 pe-8 ps-3">
                      <Badge tone={dim ? 'owe' : 'neutral'}>{m(`st.${v.status}`)}</Badge>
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
              <h2 className="num text-lg font-semibold text-ink">{selected.number}</h2>
              <Badge tone={kindTone(selected.kind)}>{m(`kind.${selected.kind}`)}</Badge>
              {selected.status === 'cancelled' && <Badge tone="owe">{m('st.cancelled')}</Badge>}
            </div>
            <p className="mt-1.5 text-xs leading-5 text-ink-3">
              {fmtLongDate(selected.date, lang, dateMode)} · {fmtTime(selected.enteredAt, lang)} · {m('by', { name: userName(selected.userId) })}
            </p>
            {selected.status === 'cancelled' && (
              <div className="mt-4 border-s-4 border-owe-line bg-owe-soft px-4 py-2.5 text-[13px] text-owe">
                {m('cancelled', { when: fmtRelative(selected.cancelledAt ?? selected.enteredAt, lang), reason: selected.cancelReason ?? '' })}
                <span className="block text-xs text-ink-2">{m('cancelledHint')}</span>
              </div>
            )}
            <div className="mt-5 grid grid-cols-2 gap-2">
              <Button size="sm" variant="primary" icon={<Printer className="size-4" />} onClick={() => setPrinting(selected)}>
                {m('print')}
              </Button>
              <Button size="sm" variant="danger" icon={<Ban className="size-4" />} disabled={selected.status === 'cancelled'} onClick={() => setCancelling(selected)}>
                {m('cancel')}
              </Button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-7 py-6">
            <h3 className="mb-2 text-sm font-semibold text-ink">{m('lines')}</h3>
            <ol className="grid text-[13px]">
              {selected.lines.map((l, i) => {
                const a = anyAccount(l.accountId)
                return (
                  <li key={i} className="flex items-start justify-between gap-3 border-b border-rule-soft py-3">
                    <span className="min-w-0">
                      {a ? (
                        <Link to={`/accounts?account=${a.id}`} className="font-medium text-mada hover:underline">
                          <bdi>{accountName(l.accountId)}</bdi>
                        </Link>
                      ) : (
                        <span className="font-medium text-ink">{accountName(l.accountId)}</span>
                      )}
                      {l.note && <span className="block text-xs text-ink-3">{l.note}</span>}
                    </span>
                    <Money value={l.amount} currency={selected.currency} className="shrink-0 font-semibold text-ink" />
                  </li>
                )
              })}
              <li className="flex items-baseline justify-between py-3 text-[15px] font-semibold text-ink">
                <span>{m('col.total')}</span>
                <Money value={selected.total} currency={selected.currency} />
              </li>
            </ol>
            <h3 className="mb-2 mt-5 text-sm font-semibold text-ink">{m('paidBy')}</h3>
            <ul className="grid gap-1.5 text-[13px]">
              {selected.paid.map((p) => (
                <li key={p.method} className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2 text-ink-2">
                    <span className="size-2.5 rounded-full" style={{ background: INK_HEX[p.method] }} />
                    {t(METHOD_KEY[p.method])}
                  </span>
                  <Money value={p.amount} currency={selected.currency} className="text-ink" />
                </li>
              ))}
            </ul>
            {selected.note && (
              <p className="mt-5 text-[13px] text-ink-2">
                <span className="font-medium text-ink">{m('note')}:</span> {selected.note}
              </p>
            )}
            <div className="mt-8 flex justify-center">
              <VoucherSlip voucher={selected} lang={lang} className="shadow-lift" />
            </div>
          </div>
        </aside>
      )}

      <VoucherEditor
        start={start}
        onClose={() => setStart(null)}
        onSaved={(no) => {
          setStart(null)
          select(no)
        }}
      />
      <Dialog
        open={!!cancelling}
        onOpenChange={(o) => {
          if (!o) {
            setCancelling(null)
            setReason('')
          }
        }}
        title={m('cx.title', { no: cancelling?.number ?? '' })}
        description={m('cx.body')}
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => setCancelling(null)}>{t('common.cancel')}</Button>
            <Button variant="danger" onClick={() => void confirmCancel()}>
              {m('cx.confirm')}
            </Button>
          </>
        }
      >
        <ReasonField label={m('cx.reason')} value={reason} onChange={setReason} placeholder={m('cx.reasonPh')} examples={[m('cx.r1'), m('cx.r2'), m('cx.r3')]} invalid={false} />
      </Dialog>
      <VoucherPrintSlot voucher={printing} />
    </div>
  )
}
