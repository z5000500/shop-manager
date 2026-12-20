import { useEffect, useMemo, useState } from 'react'
import { Printer, UserRound, Trash2, Search, CircleCheck } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { matches } from '@/lib/arabic'
import { fmtTime } from '@/lib/format'
import { fmtMoney, fmtWeight, lineAmount, parseMoney, parseQty, round, type Halalas, type Milli } from '@/lib/money'
import { organization } from '@/data/demo'
import type { Invoice, Product, ProductUnit } from '@/data/types'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { NumberInput, TextInput } from '@/components/ui/Input'
import { NumberPad } from '@/components/ui/NumberPad'
import { Segmented } from '@/components/ui/Segmented'
import { Money } from '@/components/ui/Money'
import { Plate } from '@/components/ui/Plate'
import { toast } from '@/components/ui/Toast'
import { accountBalance, contactOf, useDb } from '@/store/db'
import { Receipt } from '@/features/receipt/Receipt'
import { computeTotals, useCart, weightForAmount } from './cart'

/* ---------------- sell by weight ---------------- */
export function WeightDialog({
  target,
  onClose,
  onConfirm
}: {
  target: { product: Product; unit: ProductUnit; qty?: Milli } | null
  onClose: () => void
  onConfirm: (qty: Milli) => void
}) {
  const { t, pick } = useI18n()
  const [mode, setMode] = useState<'weight' | 'amount'>('weight')
  const [text, setText] = useState('')

  useEffect(() => {
    if (target) {
      setMode('weight')
      setText(target.qty ? (target.qty / 1000).toFixed(3) : '')
    }
  }, [target])

  if (!target) return null
  const price = target.unit.price
  const qty: Milli | null = mode === 'weight' ? parseQty(text) : (() => {
    const a = parseMoney(text)
    return a === null ? null : weightForAmount(a, price)
  })()
  const amount: Halalas | null = qty === null ? null : lineAmount(price, qty)
  const valid = qty !== null && qty > 0

  const submit = () => {
    if (!valid) return toast(t('weight.invalid'), 'warn')
    onConfirm(qty)
  }

  const quick = mode === 'weight' ? ['0.250', '0.500', '1.000', '2.000'] : ['5', '10', '20', '50']

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${t('weight.title')} · ${pick(target.product.name)}`}
      description={t('weight.pricePerKg', { price: `${fmtMoney(price)} ${t('cur.SAR')}` })}
      width="max-w-[560px]"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={submit} disabled={!valid} kbd="Enter">
            {t('weight.add')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        className="grid gap-4"
      >
        <Segmented
          size="lg"
          className="w-full"
          value={mode}
          onChange={(m) => {
            setMode(m)
            setText('')
          }}
          options={[
            { value: 'weight', label: t('weight.byWeight') },
            { value: 'amount', label: t('weight.byAmount') }
          ]}
        />
        <div className="grid grid-cols-2 gap-3">
          <div className={cn('rounded-xl border px-4 py-3', mode === 'weight' ? 'border-mada bg-field ring-2 ring-mada/15' : 'border-rule bg-paper')}>
            <div className="text-xs text-ink-2">{t('weight.weight')}</div>
            {mode === 'weight' ? (
              <NumberInput autoFocus value={text} onValueChange={setText} decimals={3} placeholder="0.000" suffix={t('common.kg')} className="mt-1 h-12 border-0 px-0 text-3xl font-semibold ring-0 focus:ring-0" />
            ) : (
              <div className="num mt-1 flex h-12 items-center justify-end text-3xl font-semibold text-ink-2">
                {qty ? fmtWeight(qty) : '0.000'} <span className="ms-2 text-sm font-normal">{t('common.kg')}</span>
              </div>
            )}
          </div>
          <div className={cn('rounded-xl border px-4 py-3', mode === 'amount' ? 'border-mada bg-field ring-2 ring-mada/15' : 'border-rule bg-paper')}>
            <div className="text-xs text-ink-2">{t('weight.amount')}</div>
            {mode === 'amount' ? (
              <NumberInput autoFocus value={text} onValueChange={setText} decimals={2} placeholder="0.00" suffix={t('cur.SAR')} className="mt-1 h-12 border-0 px-0 text-3xl font-semibold ring-0 focus:ring-0" />
            ) : (
              <div className="num mt-1 flex h-12 items-center justify-end text-3xl font-semibold text-ink-2">
                {amount !== null ? fmtMoney(amount) : '0.00'} <span className="ms-2 text-sm font-normal">{t('cur.SAR')}</span>
              </div>
            )}
          </div>
        </div>
        <div className="grid grid-cols-[1fr_200px] gap-4">
          <NumberPad value={text} onChange={setText} decimals={mode === 'weight' ? 3 : 2} />
          <div className="grid content-start gap-2">
            {quick.map((q) => (
              <button key={q} type="button" onClick={() => setText(q)} className="num h-14 rounded-lg border border-rule bg-field text-lg font-medium hover:bg-paper-2">
                {q} <span className="text-xs font-normal text-ink-3">{mode === 'weight' ? t('common.kg') : t('cur.SAR')}</span>
              </button>
            ))}
          </div>
        </div>
      </form>
    </Dialog>
  )
}

/* ---------------- manager approval for below-minimum price ---------------- */
export function ApprovalDialog({ request, onClose, onApprove }: { request: { price: Halalas; min: Halalas } | null; onClose: () => void; onApprove: () => void }) {
  const { t } = useI18n()
  const [pin, setPin] = useState('')
  useEffect(() => setPin(''), [request])
  if (!request) return null
  const ok = /^\d{4}$/.test(pin)
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('approve.title')}
      description={t('approve.body', { price: `${fmtMoney(request.price)} ${t('cur.SAR')}`, min: `${fmtMoney(request.min)} ${t('cur.SAR')}` })}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!ok} onClick={onApprove}>
            {t('approve.ok')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (ok) onApprove()
        }}
        className="grid gap-2"
      >
        <label className="text-[13px] font-medium text-ink-2" htmlFor="pin">
          {t('approve.pin')}
        </label>
        <NumberInput id="pin" autoFocus type="password" value={pin} onValueChange={(v) => setPin(v.replace('.', '').slice(0, 4))} decimals={0} className="h-12 text-center text-2xl tracking-[0.5em]" />
        <p className="text-xs text-ink-3">{t('approve.demoHint')}</p>
      </form>
    </Dialog>
  )
}

/* ---------------- customer picker ---------------- */
export function CustomerDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n()
  const [q, setQ] = useState('')
  const setCustomer = useCart((s) => s.setCustomer)
  const current = useCart((s) => s.customerAccountId)
  const txs = useDb((s) => s.transactions)
  const accounts = useDb((s) => s.accounts)
  const list = useMemo(
    () =>
      accounts
        .filter((a) => a.type === 'debtor' && a.currency === organization.defaultCurrency)
        .map((a) => ({ a, c: contactOf(a), balance: accountBalance(a, txs) }))
        .filter(({ c }) => matches(q, c.name, c.phone)),
    [q, txs, accounts]
  )
  const choose = (id: string | null) => {
    setCustomer(id)
    setQ('')
    onClose()
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={t('customer.title')} width="max-w-xl">
      <div className="grid gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <TextInput autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('customer.search')} className="h-11 ps-9 text-[15px]" />
        </div>
        <ul className="-mx-2 grid max-h-[420px] gap-1 overflow-y-auto">
          <li>
            <button type="button" onClick={() => choose(null)} className={cn('flex w-full items-center gap-4 rounded-lg px-4 py-3 text-start hover:bg-paper-2', current === null && 'bg-select')}>
              <span className="flex size-9 items-center justify-center rounded-full bg-paper-2 text-ink-2">
                <UserRound className="size-[18px]" strokeWidth={1.75} />
              </span>
              <span className="text-[15px] font-medium">{t('customer.walkIn')}</span>
            </button>
          </li>
          {list.map(({ a, c, balance }) => {
            const pct = a.creditLimit ? balance / a.creditLimit : 0
            return (
              <li key={a.id}>
                <button type="button" onClick={() => choose(a.id)} className={cn('grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 rounded-lg px-4 py-3 text-start hover:bg-paper-2', current === a.id && 'bg-select')}>
                  <span className="flex size-9 items-center justify-center rounded-full bg-credit-soft text-sm font-semibold text-credit">{c.name.slice(0, 1)}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium">{c.name}</span>
                    <span className="num block text-xs text-ink-3">{c.phone}</span>
                  </span>
                  <span className="text-end">
                    <Money value={balance} className={cn('text-[15px] font-semibold', balance < 0 ? 'text-cash' : 'text-ink')} />
                    <span className={cn('block text-2xs', pct >= 1 ? 'text-owe' : pct >= 0.8 ? 'text-warn' : 'text-ink-3')}>
                      {a.creditLimit ? `${t('pos.customer.limit')} ${fmtMoney(a.creditLimit)}` : t('customer.noLimit')}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </Dialog>
  )
}

/* ---------------- invoice discount ---------------- */
export function DiscountDialog({ open, onClose, gross }: { open: boolean; onClose: () => void; gross: Halalas }) {
  const { t } = useI18n()
  const current = useCart((s) => s.discount)
  const setDiscount = useCart((s) => s.setDiscount)
  const [mode, setMode] = useState<'amount' | 'percent'>('amount')
  const [text, setText] = useState('')
  useEffect(() => {
    if (open) {
      setMode('amount')
      setText(current ? (current / 100).toFixed(2) : '')
    }
  }, [open, current])
  const value = mode === 'amount' ? parseMoney(text) ?? 0 : round((gross * (parseMoney(text) ?? 0)) / 10000)
  const valid = value > 0 && value < gross
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t('pos.discount.title')}
      width="max-w-md"
      footer={
        <>
          {current > 0 && (
            <Button
              variant="ghost"
              className="me-auto text-owe"
              onClick={() => {
                setDiscount(0)
                onClose()
              }}
            >
              {t('pos.discount.clear')}
            </Button>
          )}
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button
            variant="primary"
            disabled={!valid}
            onClick={() => {
              setDiscount(value)
              onClose()
            }}
          >
            {t('pos.discount.apply')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Segmented
          value={mode}
          onChange={(m) => {
            setMode(m)
            setText('')
          }}
          options={[
            { value: 'amount', label: t('pos.discount.amount') },
            { value: 'percent', label: t('pos.discount.percent') }
          ]}
        />
        <NumberInput autoFocus value={text} onValueChange={setText} decimals={2} suffix={mode === 'amount' ? t('cur.SAR') : '%'} className="h-12 text-2xl font-semibold" />
        <p className="text-sm text-ink-2">
          {t('pos.sum.discount')}: <Money value={value} className="font-semibold text-owe" /> · {t('pos.due')}: <Money value={gross - value} className="font-semibold text-ink" />
        </p>
      </div>
    </Dialog>
  )
}

/* ---------------- held invoices ---------------- */
export function HeldDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, tn, lang } = useI18n()
  const held = useCart((s) => s.held)
  const resume = useCart((s) => s.resume)
  const dropHeld = useCart((s) => s.dropHeld)
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={t('pos.held')} width="max-w-xl">
      {held.length === 0 && <p className="py-8 text-center text-sm text-ink-2">{t('pos.heldEmpty')}</p>}
      <ul className="grid divide-y divide-rule-soft">
        {held.map((h) => {
          const totals = computeTotals(h.lines, h.discount)
          const acc = useDb.getState().accounts.find((a) => a.id === h.customerAccountId)
          return (
            <li key={h.id} className="flex items-center gap-4 py-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[15px] font-semibold">
                  <Money value={totals.total} />
                  <span className="text-xs font-normal text-ink-3">· {tn('items', h.lines.length)}</span>
                </div>
                <div className="truncate text-xs text-ink-3">
                  {t('pos.heldAt', { time: fmtTime(h.heldAt, lang) })}
                  {acc ? ` · ${contactOf(acc).name}` : ''}
                </div>
              </div>
              <Button size="sm" variant="ghost" onClick={() => dropHeld(h.id)} aria-label={t('common.remove')} className="px-2 text-owe">
                <Trash2 className="size-4" />
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  resume(h.id)
                  onClose()
                }}
              >
                {t('pos.resume')}
              </Button>
            </li>
          )
        })}
      </ul>
    </Dialog>
  )
}

/* ---------------- cancel current sale ---------------- */
export function CancelDialog({ open, onClose, onConfirm, count }: { open: boolean; onClose: () => void; onConfirm: () => void; count: number }) {
  const { t } = useI18n()
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t('pos.cancelConfirm')}
      description={t('pos.cancelConfirmBody', { n: count })}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose} autoFocus>
            {t('common.back')}
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            {t('pos.cancelSale')}
          </Button>
        </>
      }
    >
      <span />
    </Dialog>
  )
}

/* ---------------- sale complete ---------------- */
export function DoneDialog({ invoice, onClose }: { invoice: Invoice | null; onClose: () => void }) {
  const { t, lang } = useI18n()
  if (!invoice) return null
  const cash = invoice.payments.find((p) => p.method === 'cash')
  const credit = invoice.payments.find((p) => p.method === 'credit')
  const change = invoice.change ?? 0
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('done.title')}
      description={t('done.invoice', { no: invoice.number })}
      width="max-w-[860px]"
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        document.getElementById('done-new')?.focus()
      }}
      footer={
        <>
          <Button
            icon={<Printer className="size-4" />}
            onClick={() => {
              toast(t('done.printing'), 'info')
              setTimeout(() => window.print(), 50)
            }}
          >
            {t('done.print')}
          </Button>
          <Button id="done-new" variant="primary" size="lg" onClick={onClose} kbd="Enter">
            {t('done.newSale')}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-6">
        <div className="grid content-start gap-4">
          {credit && !cash ? (
            <Plate ink="credit" label={t('done.credit')} amount={credit.amount} />
          ) : (
            <Plate ink="cash" label={t('done.change')} amount={change} />
          )}
          <dl className="grid gap-2.5 border-y border-rule-soft py-4 text-sm">
            {invoice.payments.map((p) => (
              <div key={p.method} className="flex justify-between py-1">
                <dt className="text-ink-2">{t(p.method === 'mada' ? 'pay.mada' : (`pay.${p.method}` as 'pay.cash'))}</dt>
                <dd>
                  <Money value={p.amount} className="font-semibold" />
                </dd>
              </div>
            ))}
            {invoice.tendered !== undefined && (
              <div className="flex justify-between border-t border-rule-soft py-1 pt-2">
                <dt className="text-ink-2">{t('pos.tendered')}</dt>
                <dd>
                  <Money value={invoice.tendered} className="font-semibold" />
                </dd>
              </div>
            )}
          </dl>
          <p className="flex items-center gap-2 text-sm text-cash">
            <CircleCheck className="size-4" />
            {t('done.invoice', { no: invoice.number })} · {fmtTime(invoice.issuedAt, lang)}
          </p>
        </div>
        <div className="max-h-[56vh] overflow-y-auto rounded-xl bg-paper-2 p-4">
          <Receipt invoice={invoice} lang={lang} className="print-area shadow-lift" />
        </div>
      </div>
    </Dialog>
  )
}
