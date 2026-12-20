import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleCheck, PencilLine, Printer, PrinterX, Search, Trash2, UserRound } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { matches } from '@/lib/arabic'
import { fmtTime } from '@/lib/format'
import { fmtMoney, fmtWeight, lineAmount, parseMoney, parseQty, round, type Halalas, type Milli } from '@/lib/money'
import type { Invoice, Product, ProductUnit } from '@/data/types'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { NumberInput, TextInput, inputClass } from '@/components/ui/Input'
import { call, errorText, hasDatabase } from '@/lib/bridge'
import { NumberPad } from '@/components/ui/NumberPad'
import { Segmented } from '@/components/ui/Segmented'
import { Money } from '@/components/ui/Money'
import { Plate } from '@/components/ui/Plate'
import { toast } from '@/components/ui/Toast'
import { accountBalance, contactOf, useDb } from '@/store/db'
import { useShop } from '@/store/shop'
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
      // the keyboard always lands in the weight box, also when the window opens from a line's unit list
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        ;(e.target as HTMLElement | null)?.querySelector<HTMLInputElement>('input')?.focus()
      }}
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
export function ApprovalDialog({ request, onClose, onApprove }: { request: { price: Halalas; min: Halalas } | null; onClose: () => void; onApprove: (token?: string) => void }) {
  const { t } = useI18n()
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setPin('')
    setError('')
  }, [request])
  if (!request) return null
  // the desktop app checks the manager's password or PIN; the browser preview takes any 4 digits
  const ok = hasDatabase ? pin.length >= 4 : /^\d{4}$/.test(pin)
  const approve = async () => {
    if (!ok || busy) return
    if (!hasDatabase) return onApprove()
    setBusy(true)
    try {
      const r = await call('auth.approve', { secret: pin })
      onApprove(r.token)
    } catch (e) {
      setError(errorText(e))
      setPin('')
    } finally {
      setBusy(false)
    }
  }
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
          <Button variant="primary" disabled={!ok || busy} onClick={() => void approve()}>
            {t('approve.ok')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void approve()
        }}
        className="grid gap-2"
      >
        <label className="text-[13px] font-medium text-ink-2" htmlFor="pin">
          {t('approve.pin')}
        </label>
        {hasDatabase ? (
          <input id="pin" autoFocus type="password" dir="ltr" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value)} className={cn(inputClass, 'h-12 text-center text-2xl', error && 'border-owe')} />
        ) : (
          <NumberInput id="pin" autoFocus type="password" value={pin} onValueChange={(v) => setPin(v.replace('.', '').slice(0, 4))} decimals={0} className="h-12 text-center text-2xl tracking-[0.5em]" />
        )}
        <p className={cn('text-xs', error ? 'text-owe' : 'text-ink-3')}>{error || t(hasDatabase ? 'approve.hint' : 'approve.demoHint')}</p>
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
  const currency = useShop((s) => s.org.defaultCurrency)
  const list = useMemo(
    () =>
      accounts
        .filter((a) => a.type === 'debtor' && a.currency === currency)
        .map((a) => ({ a, c: contactOf(a), balance: accountBalance(a, txs) }))
        .filter(({ c }) => matches(q, c.name, c.phone)),
    [q, txs, accounts, currency]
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

/* ---------------- review before the sale is saved ---------------- */
/**
 * «إكمال» (F12) opens this window with the invoice exactly as it will be saved.
 * Nothing is saved yet: Enter saves, prints and starts a new invoice; Alt saves
 * without printing; Shift, the X and Escape go back to the cart to change the
 * items or the payment.
 */
export function ReviewDialog({ draft, busy, onEdit, onConfirm }: { draft: Invoice | null; busy: boolean; onEdit: () => void; onConfirm: (print: boolean) => void }) {
  const { t, lang } = useI18n()
  // the latest handlers, so a re-render between pressing Alt and letting it go does not forget the press
  const handlers = useRef({ onEdit, onConfirm })
  handlers.current = { onEdit, onConfirm }
  const open = draft !== null

  // the keys work wherever the focus is inside the window; Enter is taken here so the focused button does not fire a second time.
  // Alt and Shift count only when pressed and let go on their own (owner, 2026-11-27): Alt+Tab, Alt+Shift (the keyboard
  // language) or any other key held with them does nothing.
  useEffect(() => {
    if (!open) return
    let alone: 'Alt' | 'Shift' | null = null
    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt' || e.key === 'Shift') {
        e.preventDefault()
        if (e.repeat) return
        const other = e.key === 'Alt' ? e.shiftKey : e.altKey
        alone = other || e.ctrlKey || e.metaKey ? null : e.key
        return
      }
      alone = null
      if (e.key === 'Enter') {
        // never left to the focused button, so Shift+Enter or Alt+Enter cannot click it either
        e.preventDefault()
        if (!e.repeat && !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) handlers.current.onConfirm(true)
      }
    }
    const onUp = (e: KeyboardEvent) => {
      if (e.key !== 'Alt' && e.key !== 'Shift') return
      e.preventDefault()
      const pressed = alone
      alone = null
      if (pressed !== e.key) return
      if (pressed === 'Alt') handlers.current.onConfirm(false)
      else handlers.current.onEdit()
    }
    // Alt+Tab takes the focus away before Alt is let go
    const forget = () => (alone = null)
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', forget)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', forget)
    }
  }, [open])

  if (!draft) return null
  const cash = draft.payments.find((p) => p.method === 'cash')
  const credit = draft.payments.find((p) => p.method === 'credit')
  const change = draft.change ?? 0
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onEdit()}
      title={t('done.title')}
      description={t('done.invoice', { no: draft.number })}
      width="max-w-[860px]"
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        document.getElementById('done-confirm')?.focus()
      }}
      footer={
        <>
          <Button icon={<PencilLine className="size-4" />} onClick={onEdit} kbd="Shift">
            {t('done.edit')}
          </Button>
          <Button id="done-no-print" icon={<PrinterX className="size-4" />} onClick={() => onConfirm(false)} disabled={busy} kbd="Alt" className="me-auto">
            {t('done.finishNoPrint')}
          </Button>
          <Button id="done-confirm" variant="primary" size="lg" icon={<Printer className="size-4" />} onClick={() => onConfirm(true)} disabled={busy} kbd="Enter">
            {t('done.finishPrint')}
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
            {draft.payments.map((p) => (
              <div key={p.method} className="flex justify-between py-1">
                <dt className="text-ink-2">{t(p.method === 'mada' ? 'pay.mada' : (`pay.${p.method}` as 'pay.cash'))}</dt>
                <dd>
                  <Money value={p.amount} className="font-semibold" />
                </dd>
              </div>
            ))}
            {draft.tendered !== undefined && (
              <div className="flex justify-between border-t border-rule-soft py-1 pt-2">
                <dt className="text-ink-2">{t('pos.tendered')}</dt>
                <dd>
                  <Money value={draft.tendered} className="font-semibold" />
                </dd>
              </div>
            )}
          </dl>
          <p className="flex items-start gap-2 text-sm leading-relaxed text-ink-2">
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-cash" />
            {t('done.hint')}
          </p>
        </div>
        <div className="max-h-[56vh] overflow-y-auto rounded-xl bg-paper-2 p-4">
          <Receipt invoice={draft} lang={lang} className="shadow-lift" />
        </div>
      </div>
    </Dialog>
  )
}
