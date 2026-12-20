import { CircleAlert, Pause, Percent, Split, UserRound, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { fmtMoney, parseMoney, type Halalas } from '@/lib/money'
import type { PaymentMethod } from '@/data/types'
import { Button } from '@/components/ui/Button'
import { NumberInput } from '@/components/ui/Input'
import { Money } from '@/components/ui/Money'
import { Plate, type Ink } from '@/components/ui/Plate'
import { accountBalance, contactOf, useDb } from '@/store/db'
import { useCart, type Method, type Totals } from './cart'
import { useCreditCheck, type CreditCheck } from './credit'
import { useShortScreen } from '@/lib/useMedia'

const METHODS: { id: PaymentMethod; key: 'pay.cash' | 'pay.mada' | 'pay.transfer' | 'pay.credit'; kbd: string; ink: Ink }[] = [
  { id: 'cash', key: 'pay.cash', kbd: 'F5', ink: 'cash' },
  { id: 'mada', key: 'pay.mada', kbd: 'F6', ink: 'mada' },
  { id: 'transfer', key: 'pay.transfer', kbd: 'F7', ink: 'transfer' },
  { id: 'credit', key: 'pay.credit', kbd: 'F8', ink: 'credit' }
]

/** the chosen method is a soft fill in its own ink with a ring, readable in light and dark mode */
const capsule: Record<PaymentMethod, { on: string; off: string }> = {
  cash: { on: 'bg-cash-soft text-cash border-cash ring-1 ring-cash', off: 'bg-field text-cash border-rule hover:bg-cash-soft' },
  mada: { on: 'bg-mada-soft text-mada border-mada ring-1 ring-mada', off: 'bg-field text-mada border-rule hover:bg-mada-soft' },
  transfer: { on: 'bg-transfer-soft text-transfer border-transfer ring-1 ring-transfer', off: 'bg-field text-transfer border-rule hover:bg-transfer-soft' },
  credit: { on: 'bg-credit-soft text-credit border-credit ring-1 ring-credit', off: 'bg-field text-credit border-rule hover:bg-credit-soft' }
}

interface Props {
  totals: Totals
  onPickCustomer: () => void
  onDiscount: () => void
  onHold: () => void
  onShowHeld: () => void
  onCancel: () => void
  onFinish: () => void
}

export function PaymentPanel({ totals, onPickCustomer, onDiscount, onHold, onShowHeld, onCancel, onFinish }: Props) {
  const { t, tn } = useI18n()
  const method = useCart((s) => s.method)
  // pressed twice quickly: cash fills the exact amount, split divides the total 50/50 cash and card
  const pressMethod = useCart((s) => s.pressMethod)
  const pressSplit = useCart((s) => s.pressSplit)
  const held = useCart((s) => s.held.length)
  const empty = totals.count === 0
  const split = useCart((s) => s.split)
  const short = useShortScreen()

  const segments =
    method === 'split'
      ? METHODS.map((m) => ({ ink: m.ink, amount: parseMoney(split[m.id]) ?? 0 }))
      : undefined
  const ink: Ink = method === 'split' ? 'rail' : METHODS.find((m) => m.id === method)!.ink
  const methodLabel = method === 'split' ? t('pay.split') : t(METHODS.find((m) => m.id === method)!.key)

  return (
    <aside className="flex min-h-0 min-w-0 flex-col bg-paper">
      {/* everything scrolls except the finish row, which must stay on screen at any height */}
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overflow-x-hidden px-7 pb-5 pt-6 short:gap-4 short:px-5 short:pt-4">
      <CustomerCard onPick={onPickCustomer} />

      <Plate
        size={short ? 'md' : 'lg'}
        ink={ink}
        segments={segments}
        live
        label={`${t('pos.due')} · ${methodLabel}`}
        amount={totals.total}
      >
        {tn('items', totals.count)}
      </Plate>

      <div className="grid gap-3 short:gap-2">
        <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label={t('receipt.paidBy')}>
          {METHODS.map((m) => {
            const on = method === m.id
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => pressMethod(m.id)}
                className={cn('flex h-[60px] select-none flex-col short:h-12 items-center justify-center rounded-lg border text-[14px] font-semibold transition-colors duration-150', on ? capsule[m.id].on : capsule[m.id].off)}
              >
                <span className="leading-tight">{t(m.key === 'pay.mada' ? 'pay.madaShort' : m.key)}</span>
                <span className="num text-2xs font-normal opacity-75">{m.kbd}</span>
              </button>
            )
          })}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={pressSplit}
            aria-pressed={method === 'split'}
            className={cn(
              'inline-flex h-10 min-w-0 items-center justify-center gap-2 rounded-lg border px-2 text-[13px] font-medium transition-colors short:h-9',
              method === 'split' ? 'border-rail bg-rail text-on-rail' : 'border-dashed border-rule-strong text-ink-2 hover:bg-paper-2 hover:text-ink'
            )}
          >
            <Split className="size-4 shrink-0" />
            <span className="truncate">{t('pay.split')}</span> <span className="num text-2xs opacity-70">F10</span>
          </button>
          {/* the invoice discount: opens the same discount window the old totals row did */}
          <button
            type="button"
            onClick={onDiscount}
            disabled={empty}
            className={cn(
              'inline-flex h-10 min-w-0 items-center justify-center gap-2 rounded-lg border px-2 text-[13px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 short:h-9',
              totals.discount ? 'border-owe-line bg-owe-soft text-owe' : 'border-dashed border-rule-strong text-ink-2 hover:bg-paper-2 hover:text-ink'
            )}
          >
            <Percent className="size-4 shrink-0" />
            <span className="truncate">{t('pos.sum.discount')}</span>
            {totals.discount > 0 && <span className="num">−{fmtMoney(totals.discount)}</span>}
          </button>
        </div>
      </div>

      <MethodDetail method={method} total={totals.total} />
      </div>

      <div className="grid shrink-0 grid-cols-[1fr_1fr_auto] gap-3 border-t border-rule-soft px-7 pb-6 pt-5 short:gap-2 short:px-5 short:pb-3 short:pt-3">
        <Button onClick={onHold} disabled={empty} icon={<Pause className="size-4" />} kbd="F9">
          {t('pos.hold')}
        </Button>
        <Button onClick={onShowHeld} disabled={!held} className="gap-2">
          {t('pos.held')}
          <span className={cn('num inline-flex size-5 items-center justify-center rounded-full text-2xs font-semibold', held ? 'bg-rail text-on-rail' : 'bg-paper-2 text-ink-3')}>{held}</span>
        </Button>
        <Button variant="danger" onClick={onCancel} disabled={empty} aria-label={t('pos.cancelSale')} title={t('pos.cancelSale')} className="px-3">
          <X className="size-4" />
        </Button>
        <Button variant="primary" size="xl" block className="col-span-3 short:h-13 short:text-base" onClick={onFinish} disabled={empty} kbd="F12">
          {t('pos.finish')}
        </Button>
      </div>
    </aside>
  )
}

function CustomerCard({ onPick }: { onPick: () => void }) {
  const { t } = useI18n()
  const id = useCart((s) => s.customerAccountId)
  const setCustomer = useCart((s) => s.setCustomer)
  const txs = useDb((s) => s.transactions)
  const acc = useDb((s) => s.accounts.find((a) => a.id === id))

  if (!acc)
    return (
      <div className="flex items-center gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-paper-2 text-ink-2">
          <UserRound className="size-[18px]" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">{t('pos.customer.cash')}</div>
          <div className="truncate text-xs text-ink-3">{t('pos.customer.pickHint')}</div>
        </div>
        <Button size="sm" onClick={onPick}>
          {t('pos.customer.pick')}
        </Button>
      </div>
    )

  const contact = contactOf(acc)
  const balance = accountBalance(acc, txs)
  const pct = acc.creditLimit ? Math.min(balance / acc.creditLimit, 1.2) : 0
  return (
    <div className="border-s-4 border-credit-line ps-4">
      <div className="flex items-center gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-credit-soft text-sm font-semibold text-credit">{contact.name.slice(0, 1)}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold">{contact.name}</div>
          <div className="num truncate text-xs text-ink-3">{contact.phone}</div>
        </div>
        <Button size="sm" variant="ghost" onClick={onPick}>
          {t('pos.customer.change')}
        </Button>
        <button type="button" onClick={() => setCustomer(null)} className="inline-flex size-9 items-center justify-center rounded-lg text-ink-3 hover:bg-paper-2 hover:text-ink" aria-label={t('common.remove')}>
          <X className="size-4" />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-ink-2">
        <span>
          {t('pos.customer.balance')} <Money value={balance} className="font-semibold text-ink" />
        </span>
        <span>
          {t('pos.customer.limit')} {acc.creditLimit ? <Money value={acc.creditLimit} className="text-ink" /> : t('customer.noLimit')}
        </span>
      </div>
      {acc.creditLimit && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper-2" role="meter" aria-valuenow={Math.round(pct * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div className={cn('h-full rounded-full', pct >= 1 ? 'bg-owe' : pct >= 0.8 ? 'bg-warn' : 'bg-credit')} style={{ width: `${Math.min(pct, 1) * 100}%` }} />
        </div>
      )}
    </div>
  )
}

function MethodDetail({ method, total }: { method: Method; total: Halalas }) {
  const { t } = useI18n()
  const tendered = useCart((s) => s.tendered)
  const setTendered = useCart((s) => s.setTendered)
  const split = useCart((s) => s.split)
  const setSplit = useCart((s) => s.setSplit)
  const reference = useCart((s) => s.reference)
  const setReference = useCart((s) => s.setReference)
  const creditAmount = method === 'credit' ? total : method === 'split' ? parseMoney(split.credit) ?? 0 : 0
  const credit = useCreditCheck(creditAmount)

  if (method === 'cash') {
    const given = tendered === '' ? total : parseMoney(tendered) ?? 0
    const diff = given - total
    return (
      <div className="grid gap-4 short:gap-3">
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="tendered" className="text-sm font-medium text-ink">
            {t('pos.tendered')}
          </label>
          <div className="w-[160px]">
            <NumberInput id="tendered" value={tendered} onValueChange={setTendered} placeholder={fmtMoney(total).replace(/,/g, '')} className="h-12 text-xl font-semibold short:h-11" />
          </div>
        </div>
        <div className="flex items-center justify-between border-t border-rule-soft pt-4 short:pt-3">
          <span className="text-sm font-medium text-ink">{diff >= 0 ? t('pos.change') : t('pos.short')}</span>
          <span className={cn('num text-2xl font-bold', diff >= 0 ? 'text-cash' : 'text-owe')}>{fmtMoney(Math.abs(diff))}</span>
        </div>
      </div>
    )
  }

  if (method === 'mada' || method === 'transfer') {
    return (
      <div className="grid gap-3 text-sm text-ink-2">
        <p>{t(method === 'mada' ? 'pos.madaHint' : 'pos.transferHint')}</p>
        <input
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          placeholder={t(method === 'mada' ? 'pos.madaRef' : 'pos.transferRef')}
          className="num h-10 rounded-lg border border-rule bg-field px-3.5 text-ink outline-none focus:border-mada focus:ring-2 focus:ring-mada-line"
          dir="ltr"
        />
      </div>
    )
  }

  if (method === 'credit') return <CreditBox credit={credit} />

  // split
  const sum = (['cash', 'mada', 'transfer', 'credit'] as const).reduce((a, m) => a + (parseMoney(split[m]) ?? 0), 0)
  const left = total - sum
  return (
    <div className="grid gap-3">
      {METHODS.map((m) => (
        <div key={m.id} className="grid grid-cols-[1fr_150px] items-center gap-4">
          <span className="flex items-center gap-2 text-sm text-ink-2">
            <span className={cn('size-2.5 rounded-full', { cash: 'bg-cash', mada: 'bg-mada', transfer: 'bg-transfer', credit: 'bg-credit' }[m.id])} />
            {t(m.key)}
          </span>
          <NumberInput value={split[m.id]} onValueChange={(v) => setSplit(m.id, v)} placeholder="0.00" className="h-10" />
        </div>
      ))}
      <div className="flex items-center justify-between border-t border-rule-soft pt-3 text-sm">
        <span className="text-ink-2">{left >= 0 ? t('pos.splitRemaining') : t('pos.splitOver')}</span>
        <span className={cn('num font-semibold', left === 0 ? 'text-cash' : 'text-owe')}>{fmtMoney(Math.abs(left))}</span>
      </div>
      {creditAmount > 0 && <CreditBox credit={credit} compact />}
    </div>
  )
}

function CreditBox({ credit, compact }: { credit: CreditCheck | null; compact?: boolean }) {
  const { t } = useI18n()
  if (!credit)
    return (
      <div className="flex items-center gap-3 border-s-4 border-warn bg-warn-soft px-4 py-3 text-sm text-warn">
        <CircleAlert className="size-4 shrink-0" />
        {t('pos.needCustomer')}
      </div>
    )
  return (
    <div className={cn('grid gap-2 text-sm', !compact && 'border-s-4 border-credit-line ps-4', credit.state === 'over' && !compact && 'border-owe-line')}>
      <p className="text-ink">{t('pos.creditAdds', { amount: `${fmtMoney(credit.amount)} ${t('cur.SAR')}`, name: credit.name })}</p>
      <p className="text-ink-2">{t('pos.creditAfter', { amount: `${fmtMoney(credit.after)} ${t('cur.SAR')}` })}</p>
      {credit.state !== 'ok' && credit.limit !== undefined && (
        <p className={cn('flex items-center gap-1.5 font-medium', credit.state === 'over' ? 'text-owe' : 'text-warn')}>
          <CircleAlert className="size-4 shrink-0" />
          {credit.state === 'over'
            ? t('pos.overLimit', { limit: `${fmtMoney(credit.limit)} ${t('cur.SAR')}` })
            : t('pos.nearLimit', { pct: `${Math.round((credit.after / credit.limit) * 100)}%` })}
        </p>
      )}
    </div>
  )
}
