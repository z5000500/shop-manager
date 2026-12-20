import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { Archive, CircleAlert, Gift, MinusCircle, Pause, PencilLine, Play, Search, UserPlus, Wallet, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { matches, normalizeArabic } from '@/lib/arabic'
import { fmtShortDate } from '@/lib/format'
import { fmtMoney, parseMoney } from '@/lib/money'
import { signedAmount } from '@/lib/payroll'
import type { Employee, Lang, PayrollKind } from '@/data/types'
import { allUsers, currentShiftOf, employeeBalance, useDb } from '@/store/db'
import { live } from '@/store/live'
import { errorText } from '@/lib/bridge'
import { Badge, type Tone } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, NumberInput, TextInput, inputClass } from '@/components/ui/Input'
import { Money } from '@/components/ui/Money'
import { Plate } from '@/components/ui/Plate'
import { Segmented } from '@/components/ui/Segmented'
import { toast } from '@/components/ui/Toast'
import { TopbarSlot } from '@/components/shell/Topbar'
import { dateToIso, todayStr } from '@/features/accounts/ledger'
import { PRM } from './messages'

type Status = Employee['status'] | 'all'
const TONE: Record<Employee['status'], Tone> = { active: 'cash', suspended: 'warn', archived: 'neutral' }
const payDay = (e: Employee) => Number(e.firstPayDate.slice(8, 10))
const monthName = (period: string, lang: Lang) => {
  const [y, m] = period.split('-').map(Number)
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 15))
}
/** the next pay day from today (the same day of the month as the first salary) */
function nextPayDate(e: Employee): Date {
  const now = new Date()
  const first = new Date(e.firstPayDate + 'T00:00:00')
  if (first > now) return first
  const d = payDay(e)
  for (let k = 0; k < 2; k++) {
    const y = now.getFullYear()
    const m = now.getMonth() + k
    const c = new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate()))
    if (c >= new Date(now.getFullYear(), now.getMonth(), now.getDate())) return c
  }
  return now
}
const openPause = (e: Employee) => (e.pauses ?? []).find((p) => !p.to)

/** Staff and salaries: each salary is recorded on its pay day as owed (negative); payments bring it back to zero. */
export function EmployeesPage() {
  const { t } = useI18n()
  const m = useMessages(PRM)
  const [params, setParams] = useSearchParams()
  const employees = useDb((s) => s.employees)
  const payroll = useDb((s) => s.payroll)
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<Status>('active')
  const [editing, setEditing] = useState<Employee | 'new' | null>(null)

  const list = useMemo(() => {
    const nq = normalizeArabic(q)
    return employees.filter((e) => (status === 'all' ? true : e.status === status)).filter((e) => !nq || matches(nq, e.name, e.phone ?? ''))
  }, [employees, q, status])
  const owed = employees.filter((e) => e.status !== 'archived').reduce((s, e) => s + Math.min(employeeBalance(e.id, payroll), 0), 0)
  const selected = employees.find((e) => e.id === params.get('employee')) ?? list[0] ?? null
  const select = (id: string) => setParams({ employee: id }, { replace: true })

  return (
    <div className="flex h-full min-h-0">
      <TopbarSlot>
        <span className="text-[13px] text-ink-2">
          {m('owedSum')} <Money value={owed} className="font-semibold text-owe" />
        </span>
      </TopbarSlot>

      <section className="flex min-w-0 flex-1 flex-col border-e border-rule-soft bg-paper">
        <div className="flex shrink-0 flex-wrap items-center gap-3 px-8 pb-5 pt-6 short:pb-4 short:pt-5">
          <label className="relative flex h-10 w-[220px] items-center">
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
          <Segmented value={status} onChange={setStatus} options={(['active', 'suspended', 'archived', 'all'] as const).map((s) => ({ value: s, label: m(`st.${s}`) }))} />
          <div className="flex-1" />
          <Button size="sm" variant="primary" className="h-9" icon={<UserPlus className="size-4" />} onClick={() => setEditing('new')}>
            {m('new')}
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[560px] border-separate border-spacing-0 text-[13px]">
            <thead className="sticky top-0 z-10 bg-paper text-xs text-ink-3">
              <tr>
                {(['col.name', 'col.salary', 'col.payDay', 'col.status', 'col.balance'] as const).map((k, i) => (
                  <th key={k} className={cn('h-9 whitespace-nowrap border-b border-rule px-3 font-medium first:ps-5 last:pe-5', i === 1 || i === 4 ? 'text-end' : 'text-start')}>
                    {m(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((e) => {
                const bal = employeeBalance(e.id, payroll)
                return (
                  <tr key={e.id} onClick={() => select(e.id)} className={cn('cursor-pointer', selected?.id === e.id ? 'bg-select' : 'hover:bg-paper-2/60')}>
                    <td className="border-b border-rule-soft py-3.5 pe-3 ps-8">
                      <div className="font-medium text-ink">{e.name}</div>
                      <div className="text-2xs text-ink-3">{e.jobTitle ?? '—'}</div>
                    </td>
                    <td className="whitespace-nowrap border-b border-rule-soft px-3 py-3.5 text-end">
                      <Money value={e.salary} className="text-ink-2" />
                    </td>
                    <td className="num whitespace-nowrap border-b border-rule-soft px-3 py-3.5 text-ink-2">{m('dayOfMonth', { d: payDay(e) })}</td>
                    <td className="border-b border-rule-soft px-3 py-3.5">
                      <Badge tone={TONE[e.status]}>{m(`st.${e.status}`)}</Badge>
                    </td>
                    <td className="whitespace-nowrap border-b border-rule-soft py-3.5 pe-8 ps-3 text-end">
                      <Money value={bal} className={cn('font-semibold', bal < 0 ? 'text-owe' : bal > 0 ? 'text-cash' : 'text-ink-3')} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {list.length === 0 && <p className="px-8 py-20 text-center text-sm text-ink-3">{m('none')}</p>}
        </div>
      </section>

      {selected && <EmployeeDetail key={selected.id} e={selected} onEdit={() => setEditing(selected)} />}
      <EmployeeDialog employee={editing} onClose={() => setEditing(null)} onSaved={(e) => select(e.id)} />
    </div>
  )
}

function Info({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-rule-soft py-2.5 last:border-b-0">
      <dt className="shrink-0 text-ink-2">{k}</dt>
      <dd className="min-w-0 truncate text-end text-ink">{v}</dd>
    </div>
  )
}

function EmployeeDetail({ e, onEdit }: { e: Employee; onEdit: () => void }) {
  const { t, lang } = useI18n()
  const m = useMessages(PRM)
  const payroll = useDb((s) => s.payroll)
  const updateEmployee = useDb((s) => s.updateEmployee)
  const [paying, setPaying] = useState<PayrollKind | null>(null)
  const [pausing, setPausing] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const bal = employeeBalance(e.id, payroll)
  const user = allUsers().find((u) => u.id === e.userId)
  const pause = openPause(e)

  // newest first, with the balance after each line
  const ledger = useMemo(() => {
    const own = payroll.filter((p) => p.employeeId === e.id).sort((a, b) => a.date.localeCompare(b.date))
    let run = 0
    return own.map((p) => ({ p, amt: signedAmount(p), run: (run += signedAmount(p)) })).reverse()
  }, [payroll, e.id])

  return (
    <aside className="flex w-[380px] shrink-0 flex-col overflow-y-auto overflow-x-hidden bg-paper text-[13px] 2xl:w-[440px]">
      <div className="border-b border-rule-soft px-8 pb-6 pt-7">
        <div className="flex items-start gap-4">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-paper-2 text-base font-semibold text-rail-ink">{e.name.slice(0, 1)}</span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-semibold text-ink">{e.name}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-2">
              <Badge tone={TONE[e.status]} className="h-5 px-2 text-2xs">
                {m(`st.${e.status}`)}
              </Badge>
              {e.jobTitle}
            </div>
          </div>
          {e.status !== 'archived' && (
            <Button size="sm" variant="ghost" icon={<PencilLine className="size-4" />} onClick={onEdit}>
              {m('edit')}
            </Button>
          )}
        </div>
        {pause && <p className="mt-4 border-s-4 border-warn-line bg-warn-soft px-4 py-2.5 text-xs text-warn">{m('pausedFrom', { date: fmtShortDate(pause.from, lang, 'g'), reason: pause.reason ?? '—' })}</p>}
        <dl className="mt-5">
          <Info k={m('col.salary')} v={<Money value={e.salary} className="text-ink" />} />
          <Info k={m('col.payDay')} v={e.status === 'active' ? m('nextPay', { date: fmtShortDate(nextPayDate(e), lang, 'g') }) : m('dayOfMonth', { d: payDay(e) })} />
          <Info k={m('start')} v={fmtShortDate(e.startDate, lang, 'g')} />
          <Info k={m('phone')} v={e.phone ? <span className="num">{e.phone}</span> : '—'} />
          <Info k={m('idNo')} v={e.idNumber ? <span className="num">{e.idNumber}</span> : '—'} />
          <Info k={m('user')} v={user ? user.name : '—'} />
        </dl>
      </div>

      <div className="grid gap-8 px-8 py-7">
        <Plate ink={bal < 0 ? 'owe' : bal > 0 ? 'cash' : 'rail'} size="md" label={bal < 0 ? m('balMinus', { name: e.name }) : bal > 0 ? m('balPlus', { name: e.name }) : m('balZero', { name: e.name })} amount={bal} />
        {e.status !== 'archived' && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Button variant="cash" className="col-span-2" icon={<Wallet className="size-4" />} onClick={() => setPaying('payment')}>
                {m('pay')}
              </Button>
              <Button size="sm" icon={<Gift className="size-4" />} onClick={() => setPaying('bonus')}>
                {m('bonus')}
              </Button>
              <Button size="sm" icon={<MinusCircle className="size-4" />} onClick={() => setPaying('deduction')}>
                {m('deduction')}
              </Button>
            </div>
            <div className="flex items-center gap-2">
              {e.status === 'active' ? (
                <Button size="sm" variant="ghost" icon={<Pause className="size-4" />} onClick={() => setPausing(true)}>
                  {m('pause')}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Play className="size-4" />}
                  onClick={() => {
                    updateEmployee(e.id, { status: 'active', pauses: (e.pauses ?? []).map((p) => (p.to ? p : { ...p, to: todayStr() })) })
                      .then(() => toast(m('resumed', { name: e.name })))
                      .catch((err) => toast(errorText(err), 'warn'))
                  }}
                >
                  {m('resume')}
                </Button>
              )}
              <Button size="sm" variant="ghost" className="ms-auto text-owe hover:bg-owe-soft hover:text-owe" icon={<Archive className="size-4" />} onClick={() => setArchiving(true)}>
                {m('archive')}
              </Button>
            </div>
          </>
        )}

        <section className="border-t border-rule-soft pt-7">
          <h3 className="mb-3 text-base font-semibold text-ink">{m('ledger')}</h3>
          {ledger.length === 0 ? (
            <p className="py-8 text-center text-ink-3">{m('noLedger')}</p>
          ) : (
            <table className="w-full table-fixed text-xs">
              <colgroup>
                <col className="w-[76px]" />
                <col />
                <col className="w-[78px]" />
                <col className="w-[78px]" />
              </colgroup>
              <thead className="text-ink-3">
                <tr>
                  <th className="py-2.5 pe-2 ps-0 text-start font-medium">{m('col.date')}</th>
                  <th className="px-2 py-2.5 text-start font-medium">{m('col.desc')}</th>
                  <th className="px-2 py-2.5 text-end font-medium">{m('col.amount')}</th>
                  <th className="py-2.5 pe-0 ps-2 text-end font-medium">{m('col.balance')}</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map(({ p, amt, run }) => (
                  <tr key={p.id} className="border-t border-rule-soft align-top">
                    <td className="num py-3 pe-2 ps-0 text-ink-2">{fmtShortDate(p.date, lang, 'g')}</td>
                    <td className="px-2 py-3 text-ink">
                      <span className="block truncate">{p.kind === 'accrual' ? m('k.accrual', { month: monthName(p.period ?? '', lang) }) : m(`k.${p.kind}`)}</span>
                      {(p.method || p.note) && (
                        <span className="block truncate text-2xs text-ink-3">
                          {p.method ? t(p.method === 'cash' ? 'pay.cash' : 'pay.transfer') : ''}
                          {p.method && p.note ? ' · ' : ''}
                          {p.note}
                        </span>
                      )}
                    </td>
                    <td className={cn('num px-2 py-3 text-end font-medium', amt < 0 ? 'text-owe' : 'text-cash')}>
                      {amt < 0 ? '−' : '+'}
                      {fmtMoney(Math.abs(amt))}
                    </td>
                    <td className={cn('num py-3 pe-0 ps-2 text-end font-semibold', run < 0 ? 'text-owe' : run > 0 ? 'text-cash' : 'text-ink-3')}>
                      {run < 0 ? '−' : ''}
                      {fmtMoney(Math.abs(run))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="border-t border-rule-soft pt-3 text-2xs leading-relaxed text-ink-3">{m('signNote')}</p>
        </section>
      </div>

      {paying && <PayDialog e={e} kind={paying} balance={bal} onClose={() => setPaying(null)} />}
      {pausing && <PauseDialog e={e} onClose={() => setPausing(false)} />}
      <Dialog
        open={archiving}
        onOpenChange={(o) => !o && setArchiving(false)}
        title={m('archiveTitle', { name: e.name })}
        description={m('archiveBody')}
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => setArchiving(false)}>{t('common.cancel')}</Button>
            <Button
              variant="danger"
              onClick={() => {
                updateEmployee(e.id, { status: 'archived' })
                  .then(() => {
                    toast(m('archived', { name: e.name }))
                    setArchiving(false)
                  })
                  .catch((err) => toast(errorText(err), 'warn'))
              }}
            >
              {m('archive')}
            </Button>
          </>
        }
      >
        {null}
      </Dialog>
    </aside>
  )
}

function PayDialog({ e, kind, balance, onClose }: { e: Employee; kind: PayrollKind; balance: number; onClose: () => void }) {
  const { t } = useI18n()
  const m = useMessages(PRM)
  const addPayroll = useDb((s) => s.addPayroll)
  const owed = Math.max(-balance, 0)
  const [amount, setAmount] = useState(kind === 'payment' && owed > 0 ? (owed / 100).toFixed(2) : '')
  const [method, setMethod] = useState<'cash' | 'transfer'>('transfer')
  const [date, setDate] = useState(todayStr())
  const [note, setNote] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const saving = useRef(false)
  const moves = kind === 'payment' || kind === 'advance'
  const needsReason = kind === 'deduction'
  const label = m(kind === 'payment' ? 'pay' : kind === 'accrual' ? 'k.accrual' : kind)
  const v = parseMoney(amount) ?? 0

  const save = async () => {
    if (!v) return toast(m('pay.need'), 'warn')
    if (needsReason && !note.trim()) {
      setShowErrors(true)
      return toast(m('pay.needReason'), 'warn')
    }
    // cash paid today comes out of the drawer, so it belongs to the open shift
    if (live.payroll && moves && method === 'cash' && date === todayStr() && !currentShiftOf(useDb.getState().shifts)) return toast(t('cash.noShift'), 'warn')
    if (saving.current) return
    saving.current = true
    try {
      await addPayroll({ employeeId: e.id, kind, amount: v, date: dateToIso(date), method: moves ? method : undefined, note: note.trim() || undefined })
      toast(m('pay.done', { kind: label, amount: `${fmtMoney(v)} ${t('cur.SAR')}` }))
      onClose()
    } catch (err) {
      toast(errorText(err), 'warn')
    } finally {
      saving.current = false
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={m('pay.title', { kind: label, name: e.name })}
      description={m('pay.owedNow', { v: `${balance < 0 ? '−' : ''}${fmtMoney(Math.abs(balance))} ${t('cur.SAR')}` })}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant={kind === 'payment' ? 'cash' : 'primary'} onClick={save}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={m('pay.amount')} htmlFor="pr-amount">
          <NumberInput id="pr-amount" autoFocus value={amount} onValueChange={setAmount} suffix={t('cur.SAR')} className="h-12 text-lg font-semibold" placeholder="0.00" />
        </Field>
        {moves && v > owed && (
          <p className="flex items-start gap-2 border-s-4 border-warn-line bg-warn-soft px-4 py-3 text-xs leading-relaxed text-ink">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-warn" />
            {m('pay.over', { owed: `${fmtMoney(owed)} ${t('cur.SAR')}` })}
          </p>
        )}
        {moves && (
          <div className="grid gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{m('pay.method')}</span>
            <Segmented
              value={method}
              onChange={setMethod}
              className="w-full"
              options={[
                { value: 'transfer', label: m('pay.transfer') },
                { value: 'cash', label: m('pay.cash') }
              ]}
            />
            {method === 'cash' && <p className="text-xs text-ink-3">{m('pay.cashHint')}</p>}
          </div>
        )}
        <div className="grid grid-cols-[150px_1fr] items-start gap-3">
          <Field label={m('pay.date')} htmlFor="pr-date">
            <input id="pr-date" type="date" max={todayStr()} value={date} onChange={(ev) => setDate(ev.target.value)} className={cn(inputClass, 'num')} />
          </Field>
          <Field label={needsReason ? m('pay.reasonReq') : kind === 'bonus' ? m('pay.reasonOpt') : m('pay.note')} htmlFor="pr-note" error={showErrors && needsReason && !note.trim() ? m('pay.needReason') : undefined}>
            <TextInput id="pr-note" value={note} onChange={(ev) => setNote(ev.target.value)} maxLength={100} className={cn(showErrors && needsReason && !note.trim() && 'border-owe')} />
          </Field>
        </div>
      </div>
    </Dialog>
  )
}

function PauseDialog({ e, onClose }: { e: Employee; onClose: () => void }) {
  const { t } = useI18n()
  const m = useMessages(PRM)
  const updateEmployee = useDb((s) => s.updateEmployee)
  const [from, setFrom] = useState(todayStr())
  const [reason, setReason] = useState('')
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={m('ps.title', { name: e.name })}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button
            variant="primary"
            onClick={() => {
              updateEmployee(e.id, { status: 'suspended', pauses: [...(e.pauses ?? []), { from, reason: reason.trim() || undefined }] })
                .then(() => {
                  toast(m('ps.done', { name: e.name }))
                  onClose()
                })
                .catch((err) => toast(errorText(err), 'warn'))
            }}
          >
            {m('pause')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={m('ps.from')} htmlFor="ps-from">
          <input id="ps-from" type="date" value={from} onChange={(ev) => setFrom(ev.target.value)} className={cn(inputClass, 'num')} />
        </Field>
        <Field label={m('ps.reason')} htmlFor="ps-reason">
          <TextInput id="ps-reason" value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder={m('ps.reasonPh')} />
        </Field>
      </div>
    </Dialog>
  )
}

function EmployeeDialog({ employee, onClose, onSaved }: { employee: Employee | 'new' | null; onClose: () => void; onSaved: (e: Employee) => void }) {
  const { t } = useI18n()
  const m = useMessages(PRM)
  const addEmployee = useDb((s) => s.addEmployee)
  const updateEmployee = useDb((s) => s.updateEmployee)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [job, setJob] = useState('')
  const [idNo, setIdNo] = useState('')
  const [salary, setSalary] = useState('')
  const [start, setStart] = useState(todayStr())
  const [firstPay, setFirstPay] = useState(todayStr())
  // a new employee's first salary falls on the start date unless the owner picks another day (owner, 2026-11-04)
  const [payPicked, setPayPicked] = useState(false)
  const [userId, setUserId] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const saving = useRef(false)
  const isNew = employee === 'new'

  useEffect(() => {
    if (!employee) return
    setShowErrors(false)
    const e = employee === 'new' ? null : employee
    setName(e?.name ?? '')
    setPhone(e?.phone ?? '')
    setJob(e?.jobTitle ?? '')
    setIdNo(e?.idNumber ?? '')
    setSalary(e ? (e.salary / 100).toFixed(2) : '')
    setStart(e?.startDate ?? todayStr())
    setFirstPay(e?.firstPayDate ?? todayStr())
    setPayPicked(false)
    setUserId(e?.userId ?? '')
  }, [employee])

  const save = async () => {
    const sal = parseMoney(salary)
    if (!name.trim() || !sal) return setShowErrors(true)
    if (saving.current) return
    const data = { name: name.trim(), phone: phone || undefined, jobTitle: job.trim() || undefined, idNumber: idNo || undefined, salary: sal, startDate: start, firstPayDate: firstPay, userId: userId || undefined }
    saving.current = true
    try {
      if (isNew) onSaved(await addEmployee({ ...data, frequency: 'monthly', status: 'active' }))
      else if (employee) {
        // the first salary day stays as it is once the employee exists
        const { firstPayDate: _first, ...changes } = data
        onSaved(await updateEmployee(employee.id, changes))
      }
      toast(m('ed.saved', { name: data.name }))
      onClose()
    } catch (err) {
      toast(errorText(err), 'warn')
    } finally {
      saving.current = false
    }
  }

  return (
    <Dialog
      open={!!employee}
      onOpenChange={(o) => !o && onClose()}
      title={isNew ? m('ed.titleNew') : m('ed.titleEdit')}
      width="max-w-xl"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={save}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label={m('ed.name')} htmlFor="em-name" error={showErrors && !name.trim() ? m('ed.needName') : undefined}>
          <TextInput id="em-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} className={cn(showErrors && !name.trim() && 'border-owe')} />
        </Field>
        <Field label={m('job')} htmlFor="em-job">
          <TextInput id="em-job" value={job} onChange={(e) => setJob(e.target.value)} />
        </Field>
        <Field label={m('ed.salary')} htmlFor="em-salary" error={showErrors && !parseMoney(salary) ? m('ed.needSalary') : undefined}>
          <NumberInput id="em-salary" value={salary} onValueChange={setSalary} suffix={t('cur.SAR')} placeholder="0.00" className={cn(showErrors && !parseMoney(salary) && 'border-owe')} />
        </Field>
        <Field label={m('firstPay')} hint={m('firstPayHint')} htmlFor="em-first">
          <input
            id="em-first"
            type="date"
            value={firstPay}
            onChange={(e) => {
              setFirstPay(e.target.value)
              setPayPicked(true)
            }}
            disabled={!isNew}
            className={cn(inputClass, 'num')}
          />
        </Field>
        <Field label={m('start')} htmlFor="em-start">
          <input
            id="em-start"
            type="date"
            value={start}
            onChange={(e) => {
              setStart(e.target.value)
              if (isNew && !payPicked && e.target.value) setFirstPay(e.target.value)
            }}
            className={cn(inputClass, 'num')}
          />
        </Field>
        <Field label={m('phone')} htmlFor="em-phone">
          <TextInput id="em-phone" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ''))} className="num" />
        </Field>
        <Field label={m('idNo')} htmlFor="em-id">
          <TextInput id="em-id" dir="ltr" inputMode="numeric" value={idNo} onChange={(e) => setIdNo(e.target.value.replace(/\D/g, '').slice(0, 10))} className="num" />
        </Field>
        <Field label={m('user')} htmlFor="em-user">
          <select id="em-user" value={userId} onChange={(e) => setUserId(e.target.value)} className={inputClass}>
            <option value="">{m('ed.noUser')}</option>
            {allUsers().map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} · {t(`role.${u.role}`)}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </Dialog>
  )
}
