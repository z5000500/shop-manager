import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Plus, Search, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { matches, normalizeArabic } from '@/lib/arabic'
import { fmtShortDate, fmtTime } from '@/lib/format'
import { fmtMoney, parseMoney } from '@/lib/money'
import type { Category, Lang, PaymentMethod } from '@/data/types'
import { anyAccount, contactOf, currentShiftOf, dayStartOf, useDb } from '@/store/db'
import { live } from '@/store/live'
import { errorText } from '@/lib/bridge'
import { Badge, type Tone } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, NumberInput, TextInput, inputClass } from '@/components/ui/Input'
import { Money } from '@/components/ui/Money'
import { NameDialog } from '@/components/ui/NameDialog'
import { Segmented } from '@/components/ui/Segmented'
import { toast } from '@/components/ui/Toast'
import { TopbarSlot } from '@/components/shell/Topbar'
import { dateToIso, todayStr } from '@/features/accounts/ledger'
import { EM } from './messages'

type Range = 'today' | 'month' | 'all'
type Method = PaymentMethod | 'salary'
/** salaries come from the payroll; they show here as one more expense category */
const SALARY_CAT = 'ex-salaries'
interface Row {
  id: string
  number: string
  date: string
  categoryId: string
  amount: number
  method: Method
  note?: string
  accountId?: string
  employeeId?: string
}
const monthName = (period: string, lang: Lang) => {
  const [y, m] = period.split('-').map(Number)
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 15))
}
const TONE: Record<PaymentMethod, Tone> = { cash: 'cash', mada: 'mada', transfer: 'transfer', credit: 'credit' }
const METHOD_KEY = { cash: 'pay.cash', mada: 'pay.madaShort', transfer: 'pay.transfer', credit: 'pay.credit' } as const

function inRange(at: string, r: Range) {
  if (r === 'all') return true
  if (r === 'today') return new Date(at).getTime() >= dayStartOf(useDb.getState().shifts)
  const d = new Date()
  return new Date(at).getTime() >= new Date(d.getFullYear(), d.getMonth(), 1).getTime()
}

/** Shop expenses: cash ones come out of the drawer, credit ones become one debt in a creditor account. */
export function ExpensesPage() {
  const { t, lang, pick } = useI18n()
  const m = useMessages(EM)
  const expenses = useDb((s) => s.expenses)
  const categories = useDb((s) => s.expenseCategories)
  const contacts = useDb((s) => s.contacts)
  const payroll = useDb((s) => s.payroll)
  const employees = useDb((s) => s.employees)
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [range, setRange] = useState<Range>('month')
  const [cat, setCat] = useState('')
  const [method, setMethod] = useState<Method | ''>('')
  const [creating, setCreating] = useState(false)

  const allCats: Category[] = useMemo(() => [...categories, { id: SALARY_CAT, name: { ar: 'رواتب', en: 'Salaries' } }], [categories])
  const rows: Row[] = useMemo(
    () => [
      ...expenses,
      ...payroll
        .filter((p) => p.kind === 'accrual' || p.kind === 'bonus' || p.kind === 'deduction')
        .map((p) => ({
          id: `sal-${p.id}`,
          number: '—',
          date: p.date,
          categoryId: SALARY_CAT,
          amount: p.kind === 'deduction' ? -p.amount : p.amount,
          method: 'salary' as const,
          note: `${p.kind === 'accrual' ? m('sal.accrual', { month: monthName(p.period ?? '', lang) }) : m(p.kind === 'bonus' ? 'sal.bonus' : 'sal.deduction')} · ${employees.find((e) => e.id === p.employeeId)?.name ?? ''}${p.note ? ` · ${p.note}` : ''}`,
          employeeId: p.employeeId
        }))
    ],
    [expenses, payroll, employees, m, lang]
  )

  const list = useMemo(() => {
    const nq = normalizeArabic(q)
    return rows
      .filter((e) => inRange(e.date, range))
      .filter((e) => !cat || e.categoryId === cat)
      .filter((e) => !method || e.method === method)
      .filter((e) => !nq || e.number.toLowerCase().includes(nq) || matches(nq, e.note ?? ''))
      .sort((a, b) => b.date.localeCompare(a.date))
  }, [rows, q, range, cat, method])

  const total = list.reduce((a, e) => a + e.amount, 0)
  const cash = list.filter((e) => e.method === 'cash').reduce((a, e) => a + e.amount, 0)
  const byCat = allCats
    .map((c) => ({ c, v: list.filter((e) => e.categoryId === c.id).reduce((a, e) => a + e.amount, 0) }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v)
  const max = byCat[0]?.v ?? 1
  const accountName = (e: Row) => {
    const a = anyAccount(e.accountId)
    return a ? contacts.find((c) => c.id === a.contactId)?.name ?? '' : ''
  }

  return (
    <div className="flex h-full min-h-0">
      <TopbarSlot>
        <span className="text-[13px] text-ink-2">
          <span className="num">{list.length}</span> · <Money value={total} />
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
          <Segmented value={range} onChange={setRange} options={(['today', 'month', 'all'] as const).map((r) => ({ value: r, label: m(`range.${r}`) }))} />
          <select value={cat} onChange={(e) => setCat(e.target.value)} className="h-10 rounded-lg border border-rule bg-field px-3 text-sm outline-none focus:border-mada" aria-label={m('col.category')}>
            <option value="">{m('allCats')}</option>
            {allCats.map((c) => (
              <option key={c.id} value={c.id}>
                {pick(c.name)}
              </option>
            ))}
          </select>
          <select value={method} onChange={(e) => setMethod(e.target.value as Method | '')} className="h-10 rounded-lg border border-rule bg-field px-3 text-sm outline-none focus:border-mada" aria-label={m('col.method')}>
            <option value="">{m('allMethods')}</option>
            {(['cash', 'mada', 'transfer', 'credit'] as const).map((x) => (
              <option key={x} value={x}>
                {t(METHOD_KEY[x])}
              </option>
            ))}
            <option value="salary">{m('m.salary')}</option>
          </select>
          <div className="flex-1" />
          <Button size="sm" variant="primary" className="h-9" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
            {m('new')}
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[620px] border-separate border-spacing-0 text-[13px]">
            <thead className="sticky top-0 z-10 bg-paper text-xs text-ink-3">
              <tr>
                {(['col.no', 'col.date', 'col.category', 'col.note', 'col.method', 'col.amount'] as const).map((k, i) => (
                  <th key={k} className={cn('h-9 whitespace-nowrap border-b border-rule px-3 font-medium first:ps-5 last:pe-5', i === 5 ? 'text-end' : 'text-start')}>
                    {m(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id} onClick={e.employeeId ? () => navigate(`/employees?employee=${e.employeeId}`) : undefined} className={cn('hover:bg-paper-2/60', e.employeeId && 'cursor-pointer')} title={e.employeeId ? m('sal.hint') : undefined}>
                  <td className="num whitespace-nowrap border-b border-rule-soft py-3.5 pe-3 ps-8 font-semibold text-ink">{e.number}</td>
                  <td className="whitespace-nowrap border-b border-rule-soft px-3 py-3.5 text-ink-2">
                    {fmtShortDate(e.date, lang, 'g')} <span className="text-2xs text-ink-3">{fmtTime(e.date, lang)}</span>
                  </td>
                  <td className="whitespace-nowrap border-b border-rule-soft px-3 py-3.5 text-ink">{pick(allCats.find((c) => c.id === e.categoryId)?.name ?? { ar: '—', en: '—' })}</td>
                  <td className="max-w-[240px] truncate border-b border-rule-soft px-3 py-3.5 text-ink-2">{e.note ?? '—'}</td>
                  <td className="whitespace-nowrap border-b border-rule-soft px-3 py-3.5">
                    {e.method === 'salary' ? <Badge tone="rail">{m('m.salary')}</Badge> : <Badge tone={TONE[e.method]}>{e.method === 'credit' ? m('onAccount', { name: accountName(e) }) : t(METHOD_KEY[e.method])}</Badge>}
                  </td>
                  <td className="whitespace-nowrap border-b border-rule-soft py-3.5 pe-8 ps-3 text-end">
                    <Money value={e.amount} className="font-semibold text-ink" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length === 0 && <p className="px-8 py-20 text-center text-sm text-ink-3">{m('none')}</p>}
        </div>
      </section>

      <aside className="w-[320px] shrink-0 overflow-y-auto bg-paper px-8 py-8 text-[13px] 2xl:w-[360px]">
        <div>
          <div className="text-ink-2">{m('total')}</div>
          <Money value={total} className="mt-1.5 text-3xl font-bold text-ink" />
          <div className="mt-6 flex items-baseline justify-between border-t border-rule-soft pt-5">
            <span className="text-ink-2">{m('fromDrawer')}</span>
            <Money value={cash} className="font-semibold text-cash" />
          </div>
          <p className="mt-2 text-2xs leading-relaxed text-ink-3">{m('drawerHint')}</p>
        </div>
        {byCat.length > 0 && (
          <div className="mt-10 border-t border-rule-soft pt-8">
            <h3 className="mb-5 text-base font-semibold text-ink">{m('byCategory')}</h3>
            <ul className="grid gap-5">
              {byCat.map(({ c, v }) => (
                <li key={c.id}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-ink">{pick(c.name)}</span>
                    <span className="num text-ink-2">{fmtMoney(v)}</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper-2">
                    <div className="h-full rounded-full bg-rail" style={{ width: `${(v / max) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </aside>

      <ExpenseDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}

function ExpenseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, pick } = useI18n()
  const m = useMessages(EM)
  const categories = useDb((s) => s.expenseCategories)
  const accounts = useDb((s) => s.accounts)
  const addExpense = useDb((s) => s.addExpense)
  const addCategory = useDb((s) => s.addExpenseCategory)
  const [categoryId, setCategoryId] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayStr())
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [accountId, setAccountId] = useState('')
  const [note, setNote] = useState('')
  const [naming, setNaming] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const saving = useRef(false)

  useEffect(() => {
    if (!open) return
    setCategoryId(useDb.getState().expenseCategories[0]?.id ?? '')
    setAmount('')
    setDate(todayStr())
    setMethod('cash')
    setAccountId('')
    setNote('')
    setShowErrors(false)
  }, [open])

  const creditors = accounts.filter((a) => a.type === 'creditor' && a.currency === 'SAR')
  const save = async () => {
    const value = parseMoney(amount)
    if (!value) {
      setShowErrors(true)
      return toast(m('ed.needAmount'), 'warn')
    }
    if (!categoryId) {
      setShowErrors(true)
      return toast(m('ed.needCategory'), 'warn')
    }
    if (date > todayStr()) return toast(m('ed.future'), 'warn')
    if (method === 'credit' && !accountId) {
      setShowErrors(true)
      return toast(m('ed.needAccount'), 'warn')
    }
    // cash paid today comes out of the drawer, so it belongs to the open shift
    if (live.expenses && method === 'cash' && date === todayStr() && !currentShiftOf(useDb.getState().shifts)) return toast(t('cash.noShift'), 'warn')
    if (saving.current) return
    saving.current = true
    try {
      const e = await addExpense({ categoryId, amount: value, method, accountId: method === 'credit' ? accountId : undefined, date: dateToIso(date), note: note.trim() || undefined })
      const acc = accounts.find((a) => a.id === accountId)
      toast(method === 'credit' && acc ? m('ed.savedCredit', { no: e.number, name: contactOf(acc).name }) : m('ed.saved', { no: e.number }))
      onClose()
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      saving.current = false
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={m('ed.title')}
      width="max-w-xl"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={save}>
            {m('ed.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label={m('ed.category')} htmlFor="ex-cat">
            <select id="ex-cat" value={categoryId} onChange={(e) => (e.target.value === '__new' ? setNaming(true) : setCategoryId(e.target.value))} className={cn(inputClass, showErrors && !categoryId && 'border-owe')}>
              {/* a shop makes its own expense categories: the first time, the list is empty */}
              {!categoryId && <option value="">{m('ed.pickCategory')}</option>}
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name)}
                </option>
              ))}
              <option value="__new">{m('ed.newCategory')}</option>
            </select>
          </Field>
          <Field label={m('ed.amount')} htmlFor="ex-amount">
            <NumberInput id="ex-amount" autoFocus value={amount} onValueChange={setAmount} suffix={t('cur.SAR')} placeholder="0.00" className={cn('text-lg font-semibold', showErrors && !parseMoney(amount) && 'border-owe')} />
          </Field>
        </div>

        <div className="grid gap-1.5">
          <span className="text-[13px] font-medium text-ink-2">{m('ed.method')}</span>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={m('ed.method')}>
            {(['cash', 'mada', 'transfer', 'credit'] as const).map((x) => (
              <button
                key={x}
                type="button"
                role="radio"
                aria-checked={method === x}
                onClick={() => setMethod(x)}
                className={cn('rounded-lg border-[1.5px] px-3 py-2.5 text-start transition-colors', method === x ? 'border-rail bg-select' : 'border-rule bg-field hover:bg-paper')}
              >
                <span className="block text-sm font-semibold text-ink">{m(`m.${x}`)}</span>
                <span className="block text-2xs text-ink-2">{m(`m.${x}Hint` as 'm.cashHint')}</span>
              </button>
            ))}
          </div>
        </div>

        {method === 'credit' && (
          <Field label={m('ed.account')} htmlFor="ex-acc" error={showErrors && !accountId ? m('ed.needAccount') : undefined}>
            <select id="ex-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)} className={inputClass}>
              <option value="">{m('ed.pickAccount')}</option>
              {creditors.map((a) => (
                <option key={a.id} value={a.id}>
                  {contactOf(a).name}
                </option>
              ))}
            </select>
          </Field>
        )}

        <div className="grid items-start gap-4 sm:grid-cols-[180px_1fr]">
          <Field label={m('ed.date')} htmlFor="ex-date">
            <input id="ex-date" type="date" max={todayStr()} value={date} onChange={(e) => setDate(e.target.value)} className={cn(inputClass, 'num')} />
          </Field>
          <Field label={m('ed.note')} htmlFor="ex-note">
            <TextInput id="ex-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={m('ed.notePh')} maxLength={120} />
          </Field>
        </div>
      </div>
      <NameDialog
        open={naming}
        title={m('ed.newCategoryTitle')}
        arLabel={m('ed.nameAr')}
        enLabel={m('ed.nameEn')}
        onClose={() => setNaming(false)}
        onSubmit={(name) => {
          addCategory(name)
            .then((c) => {
              setCategoryId(c.id)
              setNaming(false)
            })
            .catch((e) => toast(errorText(e), 'warn'))
        }}
      />
    </Dialog>
  )
}
