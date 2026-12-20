import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useSearchParams } from 'react-router'
import { LockKeyhole, PencilLine, Printer, TriangleAlert, Unlock } from 'lucide-react'
import { cn } from '@/lib/cn'
import { translate, useI18n } from '@/lib/i18n'
import { tr, useMessages } from '@/lib/i18n/messages'
import { fmtLongDate, fmtShortDate, fmtTime } from '@/lib/format'
import { fmtMoney, parseMoney, type Halalas } from '@/lib/money'
import type { ClosingAdjust, Lang, Shift } from '@/data/types'
import { userName, useDb } from '@/store/db'
import { live } from '@/store/live'
import { call, errorText } from '@/lib/bridge'
import { can } from '@/store/session'
import { printReceipt } from '@/lib/print'
import { useShop } from '@/store/shop'
import { useSettings } from '@/store/settings'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, NumberInput } from '@/components/ui/Input'
import { Money } from '@/components/ui/Money'
import { Plate } from '@/components/ui/Plate'
import { Segmented } from '@/components/ui/Segmented'
import { toast } from '@/components/ui/Toast'
import { TopbarSlot } from '@/components/shell/Topbar'
import { ReasonField } from '@/features/invoices/shared'
import { CM } from './messages'
import { ADJUST_KEYS, adjustNet, adjustOf, adjustSign, closingNow, PAY_IN, shiftFigures, type PayIn, type ShiftFigures } from './calc'

type Amounts = Record<PayIn, Halalas>
const nameOf = (id: string) => userName(id)

/** the figures as the database counts them, which «إقفال» saves; the screen's own count shows until they arrive */
function useShiftFigures(shift: Shift | undefined, db: ReturnType<typeof useDb.getState>): ShiftFigures | null {
  const local = useMemo(() => (shift ? shiftFigures(shift, db) : null), [shift, db])
  const [saved, setSaved] = useState<{ id: string; fig: ShiftFigures } | null>(null)
  const { invoices, creditNotes, transactions, expenses, purchases, payroll } = db
  useEffect(() => {
    if (!shift || !live.sales) return
    let alive = true
    call('shift.figures', { shiftId: shift.id })
      .then((fig) => alive && setSaved({ id: shift.id, fig }))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [shift, invoices, creditNotes, transactions, expenses, purchases, payroll])
  return saved && shift && saved.id === shift.id ? saved.fig : local
}
const sum = (a: Amounts) => PAY_IN.reduce((s, k) => s + a[k], 0)
const blank = (): Record<PayIn, string> => ({ cash: '', mada: '', transfer: '' })
const payName = (lang: Lang, k: PayIn) => translate(lang, k === 'mada' ? 'pay.madaShort' : (`pay.${k}` as 'pay.cash'))
const signedText = (d: Halalas) => `${d < 0 ? '−' : d > 0 ? '+' : ''}${fmtMoney(Math.abs(d))}`
/** what each method sold: as saved at closing, else as the records say now */
const salesOf = (shift: Shift, fig: ShiftFigures): Amounts =>
  shift.closing?.methods ? (Object.fromEntries(PAY_IN.map((k) => [k, shift.closing!.methods![k].expected])) as Amounts) : { cash: fig.sales.cash, mada: fig.sales.mada, transfer: fig.sales.transfer }

/**
 * End of day: the cashier types what the shift took by cash (the opening float
 * set aside), card and transfer. One difference compares that with total sales:
 * it starts at minus total sales and reaches zero when everything is accounted
 * for. Money paid out of the drawer, refunds and debt payments come from the
 * records, each on its own line. A closed day is never rewritten: the owner
 * adds documented corrections on top of it.
 */
export function ClosingPage() {
  const { t, lang } = useI18n()
  const m = useMessages(CM)
  const dateMode = useSettings((s) => s.dateMode)
  const db = useDb()
  const closeShift = useDb((s) => s.closeShift)
  const openShift = useDb((s) => s.openShift)
  const [params, setParams] = useSearchParams()
  const shifts = useMemo(() => [...db.shifts].sort((a, b) => a.openedAt.localeCompare(b.openedAt)), [db.shifts])
  const openShifts = shifts.filter((s) => !s.closedAt)
  // the day on screen lives in the address (?shift=…) so reports can link straight to it
  const select = (id: string | null, edit = false) => setParams(id ? (edit ? { shift: id, edit: '1' } : { shift: id }) : {}, { replace: true })
  // the oldest open shift is closed first, so days never mix
  const shift = shifts.find((s) => s.id === params.get('shift')) ?? openShifts[0] ?? shifts[shifts.length - 1]
  const fig = useShiftFigures(shift, db)
  const [entered, setEntered] = useState(blank)
  const [reason, setReason] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [printing, setPrinting] = useState<Shift | null>(null)
  // a new shift starts from the float the last one opened with (500 for the very first)
  const [float, setFloat] = useState(() => {
    const last = shifts[shifts.length - 1]
    return last ? String(last.openingFloat / 100) : '500'
  })

  useEffect(() => {
    setEntered(blank())
    setReason('')
    setShowErrors(false)
  }, [shift?.id])

  useEffect(() => {
    if (!printing) return
    const id = setTimeout(() => {
      void printReceipt().finally(() => setPrinting(null))
    }, 60)
    return () => clearTimeout(id)
  }, [printing])

  const openNew = async () => {
    let s: Shift
    try {
      s = await openShift(parseMoney(float) ?? 0)
    } catch (e) {
      return toast(errorText(e), 'warn')
    }
    select(s.id)
    toast(m('opened'))
  }

  // a new shop has no shift yet: the first one is opened here, then the till can sell
  if (!shift)
    return (
      <div className="flex h-full items-center justify-center bg-paper p-8">
        <div className="w-full max-w-md">
          <h2 className="text-xl font-semibold text-ink">{m('firstTitle')}</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">{m('firstBody')}</p>
          <div className="mt-7 grid grid-cols-[1fr_auto] items-end gap-3">
            <Field label={m('newFloat')} htmlFor="cl-float">
              <NumberInput id="cl-float" autoFocus value={float} onValueChange={setFloat} suffix={t('cur.SAR')} />
            </Field>
            <Button variant="cash" icon={<Unlock className="size-4" />} onClick={() => void openNew()}>
              {m('firstOpen')}
            </Button>
          </div>
        </div>
      </div>
    )
  if (!fig) return null
  const isOpen = !shift.closedAt
  const closing = shift.closing
  const now = closing ? closingNow(closing) : null
  const sales = salesOf(shift, fig)
  const salesTotal = closing ? closing.expected : fig.salesTotal
  const typed = Object.fromEntries(PAY_IN.map((k) => [k, parseMoney(entered[k]) ?? 0])) as Amounts
  const amounts = now ? now.counted : typed
  const enteredTotal = now ? now.total : sum(typed)
  const anything = PAY_IN.some((k) => entered[k] !== '')
  // money that moved for other things than sales counts in once the cashier starts entering amounts
  const adjust = closing ? closing.adjust : anything ? adjustOf(fig) : undefined
  // starts at minus total sales and climbs to zero (or above) as amounts are typed
  const difference = now ? now.difference : enteredTotal + adjustNet(adjust) - salesTotal
  const correcting = !!closing && params.get('edit') === '1'
  // only while working on a later open day: an older one must be closed first
  const older = isOpen && openShifts.length > 1 && shift.id !== openShifts[0].id ? openShifts[0] : null
  const dateLabel = fmtLongDate(shift.businessDate + 'T12:00:00', lang, dateMode, true)
  const closedList = shifts.filter((s) => s.closing).reverse()

  const close = () => {
    if (!anything && difference !== 0) {
      setShowErrors(true)
      return toast(m('needAmounts'), 'warn')
    }
    if (difference !== 0 && !reason.trim()) {
      setShowErrors(true)
      return toast(m('needReason'), 'warn')
    }
    setConfirming(true)
  }

  const doClose = async () => {
    const methods = Object.fromEntries(PAY_IN.map((k) => [k, { expected: sales[k], counted: typed[k] }])) as Record<PayIn, { expected: Halalas; counted: Halalas }>
    const record = { expected: salesTotal, counted: enteredTotal, adjust, difference, note: reason.trim() || undefined, methods }
    // a box left empty is "nothing typed", not zero
    const typedOrNone = Object.fromEntries(PAY_IN.map((k) => [k, entered[k] === '' ? null : typed[k]])) as Record<PayIn, Halalas | null>
    let closed: Shift
    try {
      closed = await closeShift(shift.id, record, typedOrNone)
    } catch (e) {
      setConfirming(false)
      return toast(errorText(e), 'warn')
    }
    toast(m('closedDone', { date: dateLabel }))
    setConfirming(false)
    setPrinting(closed)
    // carry on with the next open day, if there is one
    select(null)
  }

  return (
    <div className="h-full overflow-y-auto">
      <TopbarSlot>{isOpen ? <Badge tone="cash">{m('open')}</Badge> : <Badge tone="neutral">{m('closed')}</Badge>}</TopbarSlot>

      <div className="mx-auto grid max-w-[1280px] gap-10 px-10 py-8 text-[13px] short:gap-8 short:px-8 short:py-6">
        {/* no shift open (owner, 2026-11-28): opening a new one comes first, at the top of the page; the last closed day stays below */}
        {!openShifts.length && (
          <section aria-labelledby="cl-new" className="grid gap-x-8 gap-y-4 rounded-2xl border border-cash-line bg-cash-soft px-6 py-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
            <div className="min-w-0">
              <h2 id="cl-new" className="flex items-center gap-2 text-lg font-semibold text-ink">
                <Unlock className="size-5 text-cash" />
                {m('noOpenTitle')}
              </h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{m('noOpenBody')}</p>
            </div>
            <div className="grid grid-cols-[minmax(0,190px)_auto] items-end gap-3">
              <Field label={m('newFloat')} htmlFor="cl-float">
                <NumberInput
                  id="cl-float"
                  autoFocus
                  value={float}
                  onValueChange={setFloat}
                  suffix={t('cur.SAR')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void openNew()
                    }
                  }}
                />
              </Field>
              <Button variant="cash" icon={<Unlock className="size-4" />} onClick={() => void openNew()}>
                {m('newShift')}
              </Button>
            </div>
          </section>
        )}

        {older && (
          <div className="flex items-center gap-3 border-s-4 border-warn-line bg-warn-soft px-4 py-3 text-warn">
            <TriangleAlert className="size-5 shrink-0" />
            <span className="flex-1 text-ink">{m('olderOpen', { date: fmtLongDate(older.businessDate + 'T12:00:00', lang, dateMode, true) })}</span>
            <Button size="sm" onClick={() => select(older.id)}>
              {m('goOlder')}
            </Button>
          </div>
        )}

        <header className="flex flex-wrap items-center gap-4 border-b border-rule-soft pb-8 short:pb-6">
          <div className="min-w-0 flex-1">
            <h2 className="flex flex-wrap items-center gap-3 text-xl font-semibold text-ink">
              {m('shift', { date: dateLabel })}
              {now?.corrected && <Badge tone="warn">{m('corrected')}</Badge>}
            </h2>
            <p className="mt-1.5 text-xs leading-5 text-ink-3">
              {m('openedAt', { time: `${fmtShortDate(shift.openedAt, lang, 'g')} ${fmtTime(shift.openedAt, lang)}`, name: nameOf(shift.userId), float: `${fmtMoney(shift.openingFloat)} ${t('cur.SAR')}` })}
              {shift.closedAt && <> · {m('closedAt', { time: `${fmtShortDate(shift.closedAt, lang, 'g')} ${fmtTime(shift.closedAt, lang)}`, name: nameOf(closing?.closedBy ?? '') })}</>}
            </p>
          </div>
          {isOpen && openShifts.length > 1 && <Segmented value={shift.id} onChange={(id) => select(id)} options={openShifts.map((s) => ({ value: s.id, label: fmtShortDate(s.businessDate + 'T12:00:00', lang, 'g') }))} />}
          {!isOpen && openShifts.length > 0 && <Button onClick={() => select(null)}>{m('backToOpen')}</Button>}
          {!isOpen && (
            <Button icon={<Printer className="size-4" />} onClick={() => setPrinting(shift)}>
              {m('print')}
            </Button>
          )}
        </header>

        <div className="grid items-start gap-12 short:gap-10 lg:grid-cols-[minmax(0,1fr)_400px]">
          {/* the column may be narrower than a long closing line: the line shortens instead of covering the count */}
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-12 short:gap-10">
            <Summary fig={fig} />

            {closedList.length > 0 && (
              <section className="border-t border-rule-soft pt-10 short:pt-8">
                <div className="mb-3 flex items-center justify-between gap-4">
                  <h3 className="text-lg font-semibold text-ink">{m('history')}</h3>
                  <Link to="/reports?r=closings" className="shrink-0 rounded-md text-sm font-medium text-mada hover:underline">
                    {m('allClosings')}
                  </Link>
                </div>
                <ul>
                  {closedList.slice(0, 7).map((s) => {
                    const c = closingNow(s.closing!)
                    return (
                      <li key={s.id} className={cn('flex items-center gap-4 border-b border-rule-soft px-3 py-3.5 last:border-b-0', s.id === shift.id && 'bg-select')}>
                        <button type="button" onClick={() => select(s.id)} className="min-w-0 flex-1 truncate text-start font-medium text-mada hover:underline">
                          {fmtLongDate(s.businessDate + 'T12:00:00', lang, dateMode, true)}
                        </button>
                        {c.corrected && <Badge tone="warn">{m('corrected')}</Badge>}
                        <Money value={c.total} className="text-ink" />
                        <span className={cn('num w-20 text-end', !c.difference ? 'text-ink-3' : c.difference < 0 ? 'text-owe' : 'text-cash')}>{signedText(c.difference)}</span>
                        <button type="button" onClick={() => setPrinting(s)} className="inline-flex size-8 items-center justify-center rounded-md text-ink-3 hover:bg-paper-2 hover:text-ink" aria-label={m('print')} title={m('print')}>
                          <Printer className="size-4" />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}
          </div>

          <section className="grid gap-8 short:gap-6">
            <Plate ink="cash" size="md" label={m('totalSales')} amount={salesTotal}>
              {PAY_IN.map((k) => `${payName(lang, k)} ${fmtMoney(sales[k])}`).join(' · ')}
            </Plate>

            <div>
              <h3 className="text-lg font-semibold text-ink">{m('count')}</h3>
              {isOpen && <p className="mt-1 text-xs text-ink-3">{m('countHint')}</p>}

              <div className="mt-5 grid gap-4">
                {PAY_IN.map((k) => (
                  <div key={k} className="grid grid-cols-[minmax(0,1fr)_150px] items-center gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-ink">{m(`m.${k}`)}</div>
                      <div className="text-2xs text-ink-3">
                        {k === 'cash' ? (shift.openingFloat > 0 ? m('m.cashHint', { float: `${fmtMoney(shift.openingFloat)} ${t('cur.SAR')}` }) : null) : m(k === 'mada' ? 'm.madaHint' : 'm.transferHint')}
                      </div>
                    </div>
                    {isOpen ? (
                      <NumberInput
                        value={entered[k]}
                        onValueChange={(v) => setEntered((e) => ({ ...e, [k]: v }))}
                        placeholder="0.00"
                        className={cn('h-11 text-[15px] font-semibold', showErrors && !anything && 'border-owe')}
                        aria-label={m(`m.${k}`)}
                      />
                    ) : (
                      <Money value={amounts[k]} className="justify-end text-[15px] font-semibold text-ink" />
                    )}
                  </div>
                ))}
              </div>

              <dl className="mt-5 grid gap-3 border-t border-rule-soft pt-5">
                <Row k={m('enteredTotal')} v={<Money value={enteredTotal} className="text-[15px] font-semibold text-ink" />} />
                <AdjustRows adjust={adjust} />
                <Row k={<span className="font-semibold text-ink">{m('difference')}</span>} v={<Diff value={difference} size="text-[20px]" />} />
              </dl>

              {isOpen && difference !== 0 && anything && (
                <div className="mt-5">
                  <ReasonField label={m('reason')} value={reason} onChange={setReason} placeholder={m('reasonPh')} invalid={showErrors && !reason.trim()} examples={[m('r1'), m('r2'), m('r3'), m('r4')]} />
                </div>
              )}
              {closing?.note && !now?.corrected && (
                <p className="mt-2 text-xs text-ink-2">
                  {m('reason')}: <span className="text-ink">{closing.note}</span>
                </p>
              )}
              {now?.corrected && <CorrectionLog shift={shift} />}

              {isOpen ? (
                <Button variant="primary" size="lg" block className="mt-6" icon={<LockKeyhole className="size-4" />} onClick={close}>
                  {m('close')}
                </Button>
              ) : closing && can('correctClosing') ? (
                <Button block className="mt-6" icon={<PencilLine className="size-4" />} onClick={() => select(shift.id, true)}>
                  {m('correct')}
                </Button>
              ) : null}
            </div>

          </section>
        </div>
      </div>

      <Dialog
        open={confirming}
        onOpenChange={(o) => !o && setConfirming(false)}
        title={m('closeTitle', { date: dateLabel })}
        description={m('closeBody')}
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => setConfirming(false)}>{t('common.back')}</Button>
            <Button variant="primary" onClick={doClose}>
              {m('close')}
            </Button>
          </>
        }
      >
        <dl className="grid gap-3 text-sm">
          <Row k={m('totalSales')} v={<Money value={salesTotal} className="font-semibold text-ink" />} />
          <Row k={m('enteredTotal')} v={<Money value={enteredTotal} className="font-semibold text-ink" />} />
          <AdjustRows adjust={adjust} />
          <Row k={<span className="font-semibold text-ink">{m('difference')}</span>} v={<Diff value={difference} />} top />
        </dl>
      </Dialog>

      {correcting && now && <CorrectDialog shift={shift} current={now.counted} dateLabel={dateLabel} onClose={() => select(shift.id)} />}

      {printing && <ClosingReport shift={printing} fig={printing.id === shift.id ? fig : shiftFigures(printing, db)} lang={lang} />}
    </div>
  )
}

/** money the shift took in, by method; sales on account stay on the customer's account and are not counted here */
function Summary({ fig }: { fig: ShiftFigures }) {
  const { lang } = useI18n()
  const m = useMessages(CM)
  return (
    <section>
      <div className="mb-5 flex items-baseline justify-between gap-4">
        <h3 className="text-lg font-semibold text-ink">{m('sales')}</h3>
        <span className="text-xs text-ink-3">{m('invoices', { n: fig.invoices })}</span>
      </div>
      <dl className="grid gap-3">
        {PAY_IN.map((k) => (
          <Row key={k} k={payName(lang, k)} v={<Money value={fig.sales[k]} className="text-ink" />} />
        ))}
        <Row k={<span className="font-semibold text-ink">{m('totalSales')}</span>} v={<Money value={fig.salesTotal} className="text-[15px] font-semibold text-ink" />} top />
      </dl>
    </section>
  )
}

function Row({ k, v, top }: { k: ReactNode; v: ReactNode; top?: boolean }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4', top && 'mt-2 border-t border-rule-soft pt-4')}>
      <dt className="text-ink-2">{k}</dt>
      <dd>{v}</dd>
    </div>
  )
}

/** the difference, or «مطابق» when there is none */
function Diff({ value, size = 'text-[15px]' }: { value: Halalas; size?: string }) {
  const m = useMessages(CM)
  return value === 0 ? <Badge tone="cash">{m('matched')}</Badge> : <Money value={value} signed className={cn('font-semibold', size, value < 0 ? 'text-owe' : 'text-cash')} />
}

/** money the records show leaving or entering for other things than sales, one line each, between what was entered and the difference */
function AdjustRows({ adjust }: { adjust?: ClosingAdjust }) {
  const m = useMessages(CM)
  if (!adjust) return null
  return (
    <>
      {ADJUST_KEYS.filter((k) => adjust[k] !== 0).map((k) => (
        <Row key={k} k={m(`adj.${k}`)} v={<Money value={adjustSign(k) * adjust[k]} signed className="text-ink-2" />} />
      ))}
    </>
  )
}

/** the original close, then every correction made on top of it */
function CorrectionLog({ shift }: { shift: Shift }) {
  const { lang } = useI18n()
  const m = useMessages(CM)
  const c = shift.closing!
  const when = (iso: string) => `${fmtShortDate(iso, lang, 'g')} ${fmtTime(iso, lang)}`
  const rows = [
    { id: 'original', title: m('original'), at: shift.closedAt!, by: c.closedBy, total: c.counted, diff: c.difference, note: c.note },
    ...(c.corrections ?? []).map((x) => ({ id: x.id, title: m('correction'), at: x.at, by: x.by, total: x.total, diff: x.difference, note: x.reason }))
  ]
  return (
    <div className="mt-6 border-t border-rule-soft pt-5">
      <h4 className="mb-1 text-xs font-semibold text-ink-2">{m('log')}</h4>
      <ol className="grid">
        {rows.map((r) => (
          <li key={r.id} className="border-b border-rule-soft py-3 text-xs last:border-b-0">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold text-ink">{r.title}</span>
              <span className="text-ink-3">
                <span className="num">{when(r.at)}</span> · {nameOf(r.by)}
              </span>
            </div>
            <div className="mt-0.5 text-ink-2">{m('logLine', { total: fmtMoney(r.total), diff: r.diff ? signedText(r.diff) : m('matched') })}</div>
            {r.note && <div className="mt-0.5 text-ink">{r.note}</div>}
          </li>
        ))}
      </ol>
    </div>
  )
}

/** a documented correction of a closed day: new amounts and a reason; the original close stays as it was */
function CorrectDialog({ shift, current, dateLabel, onClose }: { shift: Shift; current: Amounts; dateLabel: string; onClose: () => void }) {
  const { t } = useI18n()
  const m = useMessages(CM)
  const correctClosing = useDb((s) => s.correctClosing)
  const [values, setValues] = useState<Record<PayIn, string>>(() => Object.fromEntries(PAY_IN.map((k) => [k, (current[k] / 100).toFixed(2)])) as Record<PayIn, string>)
  const [reason, setReason] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const amounts = Object.fromEntries(PAY_IN.map((k) => [k, parseMoney(values[k]) ?? 0])) as Amounts
  const c = shift.closing!
  const total = sum(amounts)
  const difference = total + adjustNet(c.adjust) - c.expected
  const changed = PAY_IN.some((k) => amounts[k] !== current[k])

  const save = async () => {
    if (!changed) return toast(m('noChange'), 'warn')
    if (!reason.trim()) {
      setShowErrors(true)
      return toast(m('needCorrectReason'), 'warn')
    }
    try {
      await correctClosing(shift.id, amounts, reason.trim())
    } catch (e) {
      return toast(errorText(e), 'warn')
    }
    toast(m('correctedDone', { date: dateLabel }))
    onClose()
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={m('correctTitle', { date: dateLabel })}
      description={m('correctBody')}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>{t('common.back')}</Button>
          <Button variant="primary" onClick={save}>
            {m('saveCorrection')}
          </Button>
        </>
      }
    >
      <div className="grid gap-2.5 text-sm">
        {PAY_IN.map((k) => (
          <div key={k} className="grid grid-cols-[minmax(0,1fr)_150px] items-center gap-3">
            <div className="min-w-0">
              <div className="font-medium text-ink">{m(`m.${k}`)}</div>
              <div className="text-xs text-ink-3">{m('wasV', { v: fmtMoney(current[k]) })}</div>
            </div>
            <NumberInput value={values[k]} onValueChange={(v) => setValues((s) => ({ ...s, [k]: v }))} placeholder="0.00" className="h-10 font-semibold" aria-label={m(`m.${k}`)} />
          </div>
        ))}
        <dl className="grid gap-1.5 border-t border-rule-soft pt-2.5">
          <Row k={m('totalSales')} v={<Money value={c.expected} className="font-semibold text-ink" />} />
          <Row k={m('enteredTotal')} v={<Money value={total} className="font-semibold text-ink" />} />
          <AdjustRows adjust={c.adjust} />
          <Row k={<span className="font-semibold text-ink">{m('difference')}</span>} v={<Diff value={difference} />} />
        </dl>
        <ReasonField label={m('correctReason')} value={reason} onChange={setReason} placeholder={m('correctReasonPh')} invalid={showErrors && !reason.trim()} examples={[m('c1'), m('c2'), m('c3')]} />
      </div>
    </Dialog>
  )
}

/** 80 mm closing report (Z report), printed from the same thermal printer as receipts; it shows what the page shows */
function ClosingReport({ shift, fig, lang }: { shift: Shift; fig: ShiftFigures; lang: Lang }) {
  const org = useShop((s) => s.org)
  const m = (k: keyof typeof CM, v?: Record<string, string | number>) => tr(CM, lang, k, v)
  const money = (v: Halalas, signed?: boolean) => `${v < 0 ? '−' : signed && v > 0 ? '+' : ''}${fmtMoney(Math.abs(v))}`
  const when = (iso: string) => `${fmtShortDate(iso, lang, 'g')} ${fmtTime(iso, lang)}`
  const line = (label: string, value: Halalas, bold?: boolean, signed?: boolean) => (
    <div key={label} className="flex justify-between" style={bold ? { fontWeight: 700 } : undefined}>
      <span>{label}</span>
      <span className="num">{money(value, signed)}</span>
    </div>
  )
  const rule = (style: 'dashed' | 'solid') => <div style={{ borderTop: `0.8pt ${style} #000`, margin: '1.6mm 0' }} />
  const c = shift.closing
  const now = c ? closingNow(c) : null
  // a closed day prints the sales it was closed against
  const sales = salesOf(shift, fig)
  return createPortal(
    <div className="print-only">
      <div className="print-area bg-white text-black" dir={lang === 'ar' ? 'rtl' : 'ltr'} style={{ width: '80mm', padding: '5mm 4mm 8mm', fontSize: '8.5pt', lineHeight: 1.45, fontFamily: '"Readex Pro Variable", sans-serif' }}>
        <div className="text-center" style={{ fontSize: '11pt', fontWeight: 700 }}>
          {org.name[lang]}
        </div>
        <div className="text-center" style={{ fontWeight: 700 }}>
          {m('report')}
        </div>
        <div className="num text-center">{shift.businessDate}</div>
        {rule('dashed')}
        {/* no opening float line: the owner took it off the printed report (2026-11-13) */}
        {PAY_IN.map((k) => line(`${m('sales')} · ${payName(lang, k)}`, sales[k]))}
        {line(m('totalSales'), c ? c.expected : fig.salesTotal, true)}
        {c && now && (
          <>
            {rule('solid')}
            {PAY_IN.map((k) => line(tr(CM, lang, `m.${k}`), now.counted[k]))}
            {line(m('enteredTotal'), now.total, true)}
            {c.adjust && ADJUST_KEYS.filter((k) => c.adjust![k] !== 0).map((k) => line(tr(CM, lang, `adj.${k}`), adjustSign(k) * c.adjust![k], false, true))}
            {line(m('difference'), now.difference, true)}
            {c.note && !now.corrected && <div>{c.note}</div>}
            {now.corrected && (
              <>
                {rule('dashed')}
                <div>{m('beforeLine', { total: money(c.counted), diff: money(c.difference) })}</div>
                {c.note && <div>{c.note}</div>}
                {c.corrections!.map((x) => (
                  <div key={x.id} style={{ marginTop: '1mm' }}>
                    <div style={{ fontWeight: 700 }}>{m('correctedOn', { time: when(x.at), name: nameOf(x.by) })}</div>
                    <div>{x.reason}</div>
                  </div>
                ))}
              </>
            )}
          </>
        )}
        <div style={{ marginTop: '8mm', borderTop: '0.8pt solid #000', width: '40mm' }} />
        <div>{m('signature')}</div>
      </div>
    </div>,
    document.body
  )
}
