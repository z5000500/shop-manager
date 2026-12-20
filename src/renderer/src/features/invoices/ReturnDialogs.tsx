import { useEffect, useMemo, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { fmtCount, fmtMoney, fmtWeight, parseFixed } from '@/lib/money'
import type { Invoice, PaymentMethod } from '@/data/types'
import { currentShiftOf, returnedQty, useDb } from '@/store/db'
import { live } from '@/store/live'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Money } from '@/components/ui/Money'
import { NumberInput } from '@/components/ui/Input'
import { Plate } from '@/components/ui/Plate'
import { toast } from '@/components/ui/Toast'
import { errorText } from '@/lib/bridge'
import { IM } from './messages'
import { ReasonField } from './shared'

const METHOD_KEY = { cash: 'pay.cash', mada: 'pay.madaShort', transfer: 'pay.transfer', credit: 'pay.credit' } as const

/** Full or partial return: chosen quantities come back, each marked sellable or damaged, and the money goes back one way. */
export function ReturnDialog({ invoice, onClose }: { invoice: Invoice | null; onClose: () => void }) {
  const { t, pick } = useI18n()
  const m = useMessages(IM)
  const notes = useDb((s) => s.creditNotes)
  const returnInvoice = useDb((s) => s.returnInvoice)
  const [qty, setQty] = useState<Record<number, string>>({})
  const [damaged, setDamaged] = useState<Record<number, boolean>>({})
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [reason, setReason] = useState('')
  const [showErrors, setShowErrors] = useState(false)

  useEffect(() => {
    if (!invoice) return
    setQty({})
    setDamaged({})
    setReason('')
    setShowErrors(false)
    setMethod(invoice.payments.some((p) => p.method === 'credit') ? 'credit' : invoice.payments[0]?.method ?? 'cash')
  }, [invoice])

  const rows = useMemo(() => {
    if (!invoice) return []
    return invoice.lines.map((l, i) => {
      const left = l.qty - returnedQty(notes, invoice.id, i)
      const typed = parseFixed(qty[i] ?? '', 3) ?? 0
      const q = Math.min(typed, left)
      return { l, i, left, q, amount: Math.round(((l.gross - l.discount) * q) / l.qty) }
    })
  }, [invoice, notes, qty])

  if (!invoice) return null
  const total = rows.reduce((a, r) => a + r.amount, 0)
  const methods = [...new Set<PaymentMethod>([...invoice.payments.map((p) => p.method), ...(invoice.customerAccountId ? (['credit'] as const) : [])])]
  const fmtQ = (v: number, w: boolean) => (w ? fmtWeight(v) : fmtCount(v))

  const confirm = async () => {
    if (!total) return toast(m('rt.nothing'), 'warn')
    if (!reason.trim()) {
      setShowErrors(true)
      return toast(m('rt.needReason'), 'warn')
    }
    if (live.sales && !currentShiftOf(useDb.getState().shifts)) return toast(t('pos.noShift'), 'warn')
    let note
    try {
      note = await returnInvoice(
        invoice.id,
        rows.filter((r) => r.q > 0).map((r) => ({ index: r.i, qty: r.q, restock: damaged[r.i] ? ('damaged' as const) : ('sellable' as const) })),
        [{ method, amount: total }],
        reason.trim()
      )
    } catch (e) {
      return toast(errorText(e), 'warn')
    }
    toast(m('rt.done', { no: note.number, amount: `${fmtMoney(note.total)} ${t('cur.SAR')}` }))
    onClose()
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={m('rt.title', { no: invoice.number })}
      width="max-w-[980px]"
      footer={
        <>
          <Button onClick={onClose} className="me-auto">
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={confirm} disabled={!total}>
            {m('rt.confirm')}
          </Button>
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          <div className="mb-2 flex justify-end">
            <Button size="sm" variant="ghost" onClick={() => setQty(Object.fromEntries(rows.map((r) => [r.i, r.l.saleType === 'weight' ? (r.left / 1000).toFixed(3) : String(r.left / 1000)])))}>
              {m('rt.all')}
            </Button>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_70px_64px_112px_120px_84px] gap-2.5 border-b border-rule pb-2 text-xs font-medium text-ink-2">
            <span>{t('pos.col.product')}</span>
            <span className="text-end">{m('rt.sold')}</span>
            <span className="text-end">{m('rt.already')}</span>
            <span className="text-center">{m('rt.qty')}</span>
            <span>{m('rt.condition')}</span>
            <span className="text-end">{m('rt.amount')}</span>
          </div>
          {rows.map((r) => {
            const w = r.l.saleType === 'weight'
            const done = r.left <= 0
            return (
              <div key={r.i} className={cn('grid grid-cols-[minmax(0,1fr)_70px_64px_112px_120px_84px] items-center gap-2.5 border-b border-rule-soft py-2', done && 'opacity-50')}>
                <span className="min-w-0 truncate text-sm text-ink">
                  {pick(r.l.name)} <span className="text-ink-3">· {pick(r.l.unitName)}</span>
                </span>
                <span className="num text-end text-sm text-ink-2">{fmtQ(r.l.qty, w)}</span>
                <span className="num text-end text-sm text-ink-3">{fmtQ(r.l.qty - r.left, w)}</span>
                <NumberInput value={qty[r.i] ?? ''} onValueChange={(v) => setQty((s) => ({ ...s, [r.i]: v }))} decimals={w ? 3 : 0} placeholder="0" disabled={done} className="h-9" aria-label={m('rt.qty')} />
                <select
                  value={damaged[r.i] ? 'damaged' : 'sellable'}
                  disabled={done}
                  onChange={(e) => setDamaged((s) => ({ ...s, [r.i]: e.target.value === 'damaged' }))}
                  className="h-9 rounded-md border border-rule bg-field px-2 text-xs text-ink outline-none focus:border-mada"
                  aria-label={m('rt.condition')}
                >
                  <option value="sellable">{m('rt.sellable')}</option>
                  <option value="damaged">{m('rt.damaged')}</option>
                </select>
                <span className={cn('num text-end text-sm', r.amount ? 'font-semibold text-ink' : 'text-ink-3')}>{fmtMoney(r.amount)}</span>
              </div>
            )
          })}
        </div>

        <aside className="grid content-start gap-4">
          <Plate size="md" ink={method} label={`${m('rt.refund')} · ${method === 'credit' ? m('rt.toAccount') : t(METHOD_KEY[method])}`} amount={total} />
          <div className="grid gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{m('rt.method')}</span>
            <div className="flex flex-wrap gap-1.5">
              {methods.map((o) => (
                <button
                  key={o}
                  type="button"
                  aria-pressed={method === o}
                  onClick={() => setMethod(o)}
                  className={cn('h-8 rounded-md border px-3 text-[13px] font-medium', method === o ? 'border-rail bg-rail text-on-rail' : 'border-rule bg-field text-ink-2 hover:text-ink')}
                >
                  {o === 'credit' ? m('rt.toAccount') : t(METHOD_KEY[o])}
                </button>
              ))}
            </div>
          </div>
          <ReasonField label={m('reason')} value={reason} onChange={setReason} placeholder={m('rt.reasonPh')} invalid={showErrors && !reason.trim()} examples={[m('rt.r1'), m('rt.r2'), m('rt.r3')]} />
        </aside>
      </div>
    </Dialog>
  )
}

export function CancelInvoiceDialog({ invoice, onClose }: { invoice: Invoice | null; onClose: () => void }) {
  const { t } = useI18n()
  const m = useMessages(IM)
  const cancelInvoice = useDb((s) => s.cancelInvoice)
  const [reason, setReason] = useState('')
  const [showErrors, setShowErrors] = useState(false)

  useEffect(() => {
    setReason('')
    setShowErrors(false)
  }, [invoice])

  if (!invoice) return null
  const confirm = async () => {
    if (!reason.trim()) {
      setShowErrors(true)
      return toast(m('cx.needReason'), 'warn')
    }
    if (live.sales && !currentShiftOf(useDb.getState().shifts)) return toast(t('pos.noShift'), 'warn')
    let note
    try {
      note = await cancelInvoice(invoice.id, reason.trim())
    } catch (e) {
      return toast(errorText(e), 'warn')
    }
    toast(m('cx.done', { no: invoice.number, cn: note.number }))
    onClose()
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={m('cx.title', { no: invoice.number })}
      width="max-w-lg"
      footer={
        <>
          <Button onClick={onClose} className="me-auto">
            {t('common.back')}
          </Button>
          <Button variant="danger" onClick={confirm}>
            {m('cx.confirm')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <p className="flex items-start gap-2.5 border-s-4 border-owe-line bg-owe-soft px-4 py-3 text-[13px] leading-relaxed text-ink">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-owe" />
          {m('cx.body')}
        </p>
        <ul className="grid gap-1.5 text-sm">
          {invoice.payments.map((p) => (
            <li key={p.method} className="flex items-center justify-between border-b border-rule-soft py-3">
              <span className="text-ink-2">
                {m('cx.reverse')}: {t(METHOD_KEY[p.method])}
              </span>
              <Money value={p.amount} className="font-semibold text-ink" />
            </li>
          ))}
        </ul>
        <ReasonField label={m('reason')} value={reason} onChange={setReason} placeholder={m('rt.reasonPh')} invalid={showErrors && !reason.trim()} examples={[m('cx.r1'), m('cx.r2'), m('cx.r3')]} />
        <p className="text-xs text-ink-3">{m('cx.owner')}</p>
      </div>
    </Dialog>
  )
}
