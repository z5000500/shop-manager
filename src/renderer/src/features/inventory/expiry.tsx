import { useEffect, useRef, useState } from 'react'
import { CalendarClock, PencilLine, Trash2 } from 'lucide-react'
import type { Lang, Product } from '@/data/types'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { countOf, useMessages, type MFn } from '@/lib/i18n/messages'
import { fmtShortDate } from '@/lib/format'
import { errorText } from '@/lib/bridge'
import { useCatalog } from '@/store/catalog'
import { useSettings } from '@/store/settings'
import { Button } from '@/components/ui/Button'
import { DateField, primaryCalendar } from '@/components/ui/DateField'
import { Dialog } from '@/components/ui/Dialog'
import { Field, inputClass } from '@/components/ui/Input'
import { toast } from '@/components/ui/Toast'
import { DEFAULT_WARN_DAYS, EXPIRY_WARN_DAYS, daysLeft, expiryState, type ExpiryState } from '../../../../shared/expiry'
import { VM } from './messages'

/**
 * Expiry dates on the inventory page (owner, 2026-11-28): one date per
 * product, the days left worked out from today, and a warning period chosen
 * per product (a month by default; two, two and a half or three months).
 */

export const DAY_FORMS = { ar: ['لا أيام', 'يوم واحد', 'يومان', '{n} أيام', '{n} يومًا', '{n} يوم'], en: ['{n} day', '{n} days'] } as const

export interface Expiry {
  state: ExpiryState
  left: number
}
export const expiryOf = (p: Product, today: Date = new Date()): Expiry | null => {
  const state = expiryState(p.expiresOn, p.expiryWarnDays ?? DEFAULT_WARN_DAYS, today)
  return state && p.expiresOn ? { state, left: daysLeft(p.expiresOn, today) } : null
}

/** «باقي 23 يومًا», «ينتهي اليوم», «انتهى منذ 3 أيام» */
export function leftText(m: MFn<typeof VM>, lang: Lang, left: number): string {
  if (left === 0) return m('ex.today')
  return left > 0 ? m('ex.left', { days: countOf(lang, left, DAY_FORMS) }) : m('ex.ago', { days: countOf(lang, -left, DAY_FORMS) })
}

export const warnPeriod = (m: MFn<typeof VM>, days: number | undefined) => m(`ex.p${(EXPIRY_WARN_DAYS as readonly number[]).includes(days ?? 0) ? days : DEFAULT_WARN_DAYS}` as 'ex.p30')

const tone = (s: ExpiryState) => (s === 'expired' ? 'text-owe' : s === 'soon' ? 'text-warn' : 'text-ink-2')

/** the inventory table's «الصلاحية» cell: the days left, the date under it */
export function ExpiryCell({ product }: { product: Product }) {
  const { lang } = useI18n()
  const m = useMessages(VM)
  const dateMode = useSettings((s) => s.dateMode)
  const ex = expiryOf(product)
  if (!ex || !product.expiresOn) return <span className="text-ink-3">—</span>
  return (
    <div className="leading-tight">
      <div className={cn('whitespace-nowrap text-[13px]', ex.state !== 'ok' && 'font-semibold', tone(ex.state))}>{leftText(m, lang, ex.left)}</div>
      <div className="num whitespace-nowrap text-2xs text-ink-3">{fmtShortDate(product.expiresOn, lang, primaryCalendar(dateMode))}</div>
    </div>
  )
}

/** the side panel's expiry block: date, days left, the warning period, and the way to change it */
export function ExpiryPanel({ product, onEdit, onRecordExpired }: { product: Product; onEdit: () => void; onRecordExpired?: () => void }) {
  const { lang } = useI18n()
  const m = useMessages(VM)
  const dateMode = useSettings((s) => s.dateMode)
  const ex = expiryOf(product)
  return (
    <div className="mt-5 flex items-start justify-between gap-4 border-t border-rule-soft pt-4">
      <div className="min-w-0">
        <div className="mb-1 flex items-center gap-1.5 text-xs text-ink-2">
          <CalendarClock className="size-3.5" />
          {m('ex.title')}
        </div>
        {ex && product.expiresOn ? (
          <>
            <div className={cn('text-[15px] font-semibold', tone(ex.state))}>{leftText(m, lang, ex.left)}</div>
            <div className="num mt-0.5 text-xs text-ink-3">
              {fmtShortDate(product.expiresOn, lang, primaryCalendar(dateMode))} · {m('ex.warn', { period: warnPeriod(m, product.expiryWarnDays) })}
            </div>
          </>
        ) : (
          <div className="text-[13px] text-ink-3">{m('ex.none')}</div>
        )}
        {ex?.state === 'expired' && onRecordExpired && (
          <button type="button" onClick={onRecordExpired} className="mt-2 text-xs font-medium text-owe hover:underline">
            {m('ex.recordExpired')}
          </button>
        )}
      </div>
      <Button size="sm" className="shrink-0" icon={<PencilLine className="size-4" />} onClick={onEdit}>
        {product.expiresOn ? m('ex.edit') : m('ex.add')}
      </Button>
    </div>
  )
}

const plusDays = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** the expiry date and the warning period of one product */
export function ExpiryDialog({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const { t, lang, pick } = useI18n()
  const m = useMessages(VM)
  const dateMode = useSettings((s) => s.dateMode)
  const setExpiry = useCatalog((s) => s.setExpiry)
  const [day, setDay] = useState('')
  const [warn, setWarn] = useState<number>(DEFAULT_WARN_DAYS)
  const saving = useRef(false)

  useEffect(() => {
    if (!product) return
    // a product with no date yet starts from a date two months away, to be changed to the one on the pack
    setDay(product.expiresOn ?? plusDays(60))
    setWarn(product.expiryWarnDays ?? DEFAULT_WARN_DAYS)
  }, [product])

  if (!product) return null
  const left = day ? daysLeft(day) : null
  const warnFrom = day ? (() => {
    const d = new Date(`${day}T12:00:00`)
    d.setDate(d.getDate() - warn)
    return d.toISOString()
  })() : null

  const save = async (expiresOn: string | null) => {
    if (saving.current) return
    saving.current = true
    try {
      await setExpiry(product.id, expiresOn, warn)
      toast(m(expiresOn ? 'ex.saved' : 'ex.removed', { name: pick(product.name) }))
      onClose()
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      saving.current = false
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={m('ex.dialogTitle', { name: pick(product.name) })}
      description={m('ex.hint')}
      width="max-w-md"
      footer={
        <>
          {product.expiresOn && (
            <Button variant="ghost" className="me-auto text-owe hover:bg-owe-soft hover:text-owe" icon={<Trash2 className="size-4" />} onClick={() => void save(null)}>
              {m('ex.remove')}
            </Button>
          )}
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => void save(day)} disabled={!day}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={m('ex.date')} htmlFor="ex-date">
          <DateField id="ex-date" value={day} onChange={setDay} aria-label={m('ex.date')} />
        </Field>
        <Field label={m('ex.warnLabel')} htmlFor="ex-warn">
          <select id="ex-warn" value={warn} onChange={(e) => setWarn(Number(e.target.value))} className={inputClass}>
            {EXPIRY_WARN_DAYS.map((d) => (
              <option key={d} value={d}>
                {m(`ex.p${d}`)}
              </option>
            ))}
          </select>
        </Field>
        {left !== null && warnFrom && (
          <div className="grid gap-1 border-y border-rule-soft py-3 text-sm">
            <span className={cn('font-semibold', tone(left < 0 ? 'expired' : left <= warn ? 'soon' : 'ok'))}>{leftText(m, lang, left)}</span>
            <span className="text-xs text-ink-3">{m('ex.warnFrom', { date: fmtShortDate(warnFrom, lang, primaryCalendar(dateMode)) })}</span>
          </div>
        )}
      </div>
    </Dialog>
  )
}
