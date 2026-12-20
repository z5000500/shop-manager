import { useEffect, useMemo, useState } from 'react'
import { Info, Search, Trash2 } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { fmtMoney, lineAmount, parseFixed, parseMoney } from '@/lib/money'
import type { Invoice, InvoiceLine, InvoicePayment, PaymentMethod } from '@/data/types'
import { ACTOR, currentShiftOf, nextInvoiceNumber, useDb } from '@/store/db'
import { live } from '@/store/live'
import { useCatalog } from '@/store/catalog'
import { computeTotals, type CartLine } from '@/features/pos/cart'
import { findByBarcode, findByPlu, search, type Hit } from '@/features/pos/catalog'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Money } from '@/components/ui/Money'
import { NumberInput } from '@/components/ui/Input'
import { toast } from '@/components/ui/Toast'
import { errorText } from '@/lib/bridge'
import { IM } from './messages'
import { ReasonField } from './shared'

interface Row {
  base: CartLine
  qty: string
  price: string
  note: string
}

const METHOD_KEY = { cash: 'pay.cash', mada: 'pay.madaShort', transfer: 'pay.transfer', credit: 'pay.credit' } as const
let seq = 0

function rowFrom(l: InvoiceLine): Row {
  const p = useCatalog.getState().products.find((x) => x.id === l.productId)
  const u = p?.units.find((x) => x.id === l.unitId) ?? p?.units.find((x) => x.name.ar === l.unitName.ar)
  const weighed = l.saleType === 'weight'
  return {
    base: { key: `e${seq++}`, productId: l.productId, unitId: u?.id ?? l.unitId ?? '', name: l.name, unitName: l.unitName, saleType: l.saleType, qty: l.qty, unitPrice: l.unitPrice, listPrice: u?.price ?? l.unitPrice, minPrice: u?.minPrice ?? 0, taxRate: l.taxRate, barcode: u?.barcode, plu: p?.plu, symbol: l.symbol, note: l.note },
    qty: weighed ? (l.qty / 1000).toFixed(3) : String(l.qty / 1000),
    price: (l.unitPrice / 100).toFixed(2),
    note: l.note ?? ''
  }
}

function rowFromHit({ product, unit }: Hit): Row {
  const weighed = unit.saleType === 'weight'
  return {
    base: { key: `e${seq++}`, productId: product.id, unitId: unit.id, name: product.name, unitName: unit.name, saleType: unit.saleType, qty: 1000, unitPrice: unit.price, listPrice: unit.price, minPrice: unit.minPrice, taxRate: product.taxRate, barcode: unit.barcode, plu: product.plu, symbol: unit.symbol },
    qty: weighed ? '1.000' : '1',
    price: (unit.price / 100).toFixed(2),
    note: ''
  }
}

const toCart = (r: Row): CartLine => ({ ...r.base, qty: parseFixed(r.qty, 3) ?? 0, unitPrice: parseMoney(r.price) ?? 0, note: r.note.trim() || undefined })

/** money moves the way it came: extra is collected by the chosen method, a refund goes back by it first */
function settle(pays: InvoicePayment[], diff: number, via: PaymentMethod): InvoicePayment[] {
  const out = pays.map((p) => ({ ...p }))
  if (diff > 0) {
    const ex = out.find((p) => p.method === via)
    if (ex) ex.amount += diff
    else out.push({ method: via, amount: diff })
  } else if (diff < 0) {
    let left = -diff
    for (const mm of [via, ...out.map((p) => p.method).filter((x) => x !== via)]) {
      const p = out.find((x) => x.method === mm)
      if (!p) continue
      const take = Math.min(p.amount, left)
      p.amount -= take
      left -= take
      if (!left) break
    }
  }
  return out.filter((p) => p.amount > 0)
}

export function InvoiceEditor({ invoice, onClose, onSaved }: { invoice: Invoice | null; onClose: () => void; onSaved: (inv: Invoice, print: boolean) => void }) {
  const { t, pick } = useI18n()
  const m = useMessages(IM)
  const replaceInvoice = useDb((s) => s.replaceInvoice)
  const next = useDb((s) => nextInvoiceNumber(s))
  const [rows, setRows] = useState<Row[]>([])
  const [q, setQ] = useState('')
  const [via, setVia] = useState<PaymentMethod>('cash')
  const [reason, setReason] = useState('')
  const [showErrors, setShowErrors] = useState(false)

  useEffect(() => {
    if (!invoice) return
    setRows(invoice.lines.map(rowFrom))
    setQ('')
    setReason('')
    setShowErrors(false)
    setVia(invoice.payments[0]?.method ?? 'cash')
  }, [invoice])

  const lines = useMemo(() => rows.map(toCart), [rows])
  const totals = useMemo(() => computeTotals(lines, invoice?.discount ?? 0), [lines, invoice])
  const hits = useMemo(() => (q.trim().length > 0 && !/^\d{8,}$/.test(q.trim()) ? search(q, 6) : []), [q])
  if (!invoice) return <Dialog open={false} onOpenChange={() => {}} title="">{null}</Dialog>

  const diff = totals.total - invoice.total
  const original = invoice.payments.map((p) => p.method)
  const options: PaymentMethod[] = diff > 0 ? ['cash', 'mada', 'transfer', ...(invoice.customerAccountId ? (['credit'] as const) : [])] : original
  const changed =
    rows.length !== invoice.lines.length ||
    lines.some((l, i) => {
      const o = invoice.lines[i]
      return l.productId !== o.productId || l.qty !== o.qty || l.unitPrice !== o.unitPrice || (l.note ?? '') !== (o.note ?? '') || l.unitName.ar !== o.unitName.ar
    })

  const setRow = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.base.key === key ? { ...r, ...patch } : r)))
  const add = (hit: Hit) => {
    setRows((rs) => [...rs, rowFromHit(hit)])
    setQ('')
  }

  const save = async (print: boolean) => {
    if (!rows.length) return toast(m('ed.empty'), 'warn')
    if (!changed) return toast(m('ed.unchanged'), 'warn')
    if (!reason.trim()) {
      setShowErrors(true)
      return toast(m('ed.needReason'), 'warn')
    }
    const invLines: InvoiceLine[] = lines.map((l, i) => ({
      productId: l.productId,
      name: l.name,
      unitName: l.unitName,
      saleType: l.saleType,
      qty: l.qty,
      unitPrice: l.unitPrice,
      taxRate: l.taxRate,
      net: totals.lines[i].net,
      tax: totals.lines[i].tax,
      gross: totals.lines[i].gross,
      discount: totals.lines[i].discount,
      unitId: l.unitId,
      symbol: l.symbol,
      note: l.note
    }))
    if (live.sales && !currentShiftOf(useDb.getState().shifts)) return toast(t('pos.noShift'), 'warn')
    let inv: Invoice
    try {
      inv = await replaceInvoice(
        invoice.id,
        { cashierId: ACTOR, customerAccountId: invoice.customerAccountId, lines: invLines, net: totals.net, tax: totals.tax, discount: totals.discount, total: totals.total, payments: settle(invoice.payments, diff, options.includes(via) ? via : options[0]) },
        reason.trim()
      )
    } catch (e) {
      return toast(errorText(e), 'warn')
    }
    toast(m('ed.done', { next: inv.number, no: invoice.number }))
    onSaved(inv, print)
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={m('ed.title', { no: invoice.number })}
      width="max-w-[1120px]"
      footer={
        <>
          <Button onClick={onClose} className="me-auto">
            {t('common.cancel')}
          </Button>
          <Button onClick={() => save(false)}>{m('ed.save')}</Button>
          <Button variant="primary" onClick={() => save(true)}>
            {m('ed.savePrint')}
          </Button>
        </>
      }
    >
      <p className="mb-5 flex items-start gap-2.5 border-s-4 border-mada-line bg-mada-soft px-4 py-3 text-[13px] leading-relaxed text-ink">
        <Info className="mt-0.5 size-4 shrink-0 text-mada" />
        {m('ed.how', { next })}
      </p>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="min-w-0">
          <div className="relative">
            <label className="flex h-11 items-center gap-2.5 rounded-lg border border-rule bg-field px-3 focus-within:border-mada focus-within:ring-2 focus-within:ring-mada-line">
              <Search className="size-4 text-ink-3" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  const exact = findByBarcode(q.trim()) ?? findByPlu(q.trim())
                  if (exact) add(exact)
                  else if (hits[0]) add(hits[0])
                }}
                placeholder={m('ed.add')}
                className="h-full flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3"
              />
            </label>
            {hits.length > 0 && (
              <ul className="absolute inset-x-0 top-12 z-10 max-h-64 overflow-y-auto rounded-xl bg-sheet p-1.5 shadow-pop">
                {hits.map((h) => (
                  <li key={h.unit.id}>
                    <button type="button" onClick={() => add(h)} className="flex w-full items-center justify-between gap-4 rounded-lg px-3 py-2.5 text-start text-sm hover:bg-paper-2">
                      <span className="min-w-0 truncate">
                        <span className="font-medium text-ink">{pick(h.product.name)}</span> <span className="text-ink-3">· {pick(h.unit.name)}</span>
                      </span>
                      <span className="num text-ink-2">{fmtMoney(h.unit.price)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-3 grid grid-cols-[minmax(0,1fr)_112px_108px_92px_32px] gap-2.5 border-b border-rule pb-2 text-xs font-medium text-ink-2">
            <span>{t('pos.col.product')}</span>
            <span className="text-center">{t('pos.col.qty')}</span>
            <span className="text-end">{t('pos.col.price')}</span>
            <span className="text-end">{t('pos.col.total')}</span>
            <span />
          </div>
          {rows.map((r) => {
            const l = toCart(r)
            const weighed = l.saleType === 'weight'
            const below = l.unitPrice > 0 && l.unitPrice < l.minPrice
            return (
              <div key={r.base.key} className="grid grid-cols-[minmax(0,1fr)_112px_108px_92px_32px] items-start gap-2.5 border-b border-rule-soft py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-ink">
                    {pick(l.name)} <span className="font-normal text-ink-3">· {pick(l.unitName)}</span>
                  </div>
                  <input
                    value={r.note}
                    maxLength={120}
                    onChange={(e) => setRow(r.base.key, { note: e.target.value })}
                    placeholder={m('ed.notePh')}
                    className="mt-1 h-8 w-full rounded-md border border-transparent bg-paper px-2 text-xs text-ink outline-none placeholder:text-ink-3 hover:border-rule focus:border-mada focus:bg-field"
                  />
                </div>
                <NumberInput value={r.qty} onValueChange={(v) => setRow(r.base.key, { qty: v })} decimals={weighed ? 3 : 0} suffix={weighed ? pick(l.symbol ?? { ar: 'كجم', en: 'kg' }) : undefined} className="h-9" aria-label={t('pos.col.qty')} />
                <div>
                  <NumberInput value={r.price} onValueChange={(v) => setRow(r.base.key, { price: v })} className={cn('h-9', below && 'border-warn')} aria-label={t('pos.col.price')} />
                  {below && <p className="mt-1 text-2xs text-warn">{m('ed.belowMin', { min: fmtMoney(l.minPrice) })}</p>}
                </div>
                <span className="num pt-2 text-end text-sm font-semibold text-ink">{fmtMoney(lineAmount(l.unitPrice, l.qty))}</span>
                <button
                  type="button"
                  onClick={() => setRows((rs) => rs.filter((x) => x.base.key !== r.base.key))}
                  className="mt-0.5 inline-flex size-8 items-center justify-center rounded-md text-ink-3 hover:bg-owe-soft hover:text-owe"
                  aria-label={t('pos.removeLine')}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            )
          })}
          {!rows.length && <p className="py-6 text-center text-sm text-owe">{m('ed.empty')}</p>}
        </div>

        <aside className="grid content-start gap-4">
          <dl className="grid gap-3 border-y border-rule-soft py-5 text-sm">
            <div className="flex items-baseline justify-between">
              <dt className="text-ink-2">{m('ed.was')}</dt>
              <dd>
                <Money value={invoice.total} className="text-ink" />
              </dd>
            </div>
            <div className="flex items-baseline justify-between">
              <dt className="text-ink-2">{m('ed.now')}</dt>
              <dd>
                <Money value={totals.total} className="font-semibold text-ink" />
              </dd>
            </div>
            <div className="mt-1 flex items-baseline justify-between border-t border-rule-soft pt-3">
              <dt className="font-medium text-ink">{diff > 0 ? m('ed.collect') : diff < 0 ? m('ed.refund') : m('ed.noDiff')}</dt>
              <dd>{diff !== 0 && <Money value={Math.abs(diff)} className={cn('text-xl font-semibold', diff > 0 ? 'text-cash' : 'text-owe')} />}</dd>
            </div>
            {diff !== 0 && (
              <div className="grid gap-1.5 pt-1">
                <span className="text-xs text-ink-3">{m('ed.via')}</span>
                <div className="flex flex-wrap gap-1.5">
                  {options.map((o) => (
                    <button
                      key={o}
                      type="button"
                      onClick={() => setVia(o)}
                      aria-pressed={via === o}
                      className={cn('h-8 rounded-md border px-3 text-[13px] font-medium', via === o ? 'border-rail bg-rail text-on-rail' : 'border-rule bg-field text-ink-2 hover:text-ink')}
                    >
                      {t(METHOD_KEY[o])}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </dl>
          <ReasonField
            label={m('ed.reason')}
            value={reason}
            onChange={setReason}
            placeholder={m('ed.reasonPh')}
            invalid={showErrors && !reason.trim()}
            examples={[m('ed.r1'), m('ed.r2'), m('ed.r3'), m('ed.r4')]}
          />
        </aside>
      </div>
    </Dialog>
  )
}
