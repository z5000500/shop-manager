import { useEffect, useMemo, useState } from 'react'
import { CircleAlert } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { tr, useMessages } from '@/lib/i18n/messages'
import { fmtMoney, parseMoney, type Halalas } from '@/lib/money'
import { fmtShortDate } from '@/lib/format'
import type { Account, AccountTx, AccountType, ContactKind, CurrencyCode, PaymentMethod } from '@/data/types'
import { accountBalance, contactOf, useDb } from '@/store/db'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, NumberInput, TextInput, inputClass } from '@/components/ui/Input'
import { Money } from '@/components/ui/Money'
import { NameDialog } from '@/components/ui/NameDialog'
import { Segmented } from '@/components/ui/Segmented'
import { toast } from '@/components/ui/Toast'
import { ExportMenu } from '@/components/ui/ExportMenu'
import { errorText } from '@/lib/bridge'
import { AM, CURRENCY_NAMES } from './messages'
import { dateToIso, dayStr, todayStr } from './ledger'

const CURRENCIES = Object.keys(CURRENCY_NAMES) as CurrencyCode[]
const KINDS: ContactKind[] = ['individual', 'company', 'supplier', 'customer', 'rep', 'organization']
type PayMethod = Exclude<PaymentMethod, 'credit'>

/* ------------------------------------------------------------------ */
/* Debt or payment                                                     */
/* ------------------------------------------------------------------ */
export function TxDialog({ account, kind: initialKind, tx, onClose }: { account: Account | null; kind: 'debt' | 'payment'; tx?: AccountTx | null; onClose: () => void }) {
  const { t, lang } = useI18n()
  const m = useMessages(AM)
  const txs = useDb((s) => s.transactions)
  const addTx = useDb((s) => s.addTx)
  const updateTx = useDb((s) => s.updateTx)
  const [kind, setKind] = useState(initialKind)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayStr())
  const [method, setMethod] = useState<PayMethod>('cash')
  const [note, setNote] = useState('')
  const [confirmOver, setConfirmOver] = useState(false)

  useEffect(() => {
    if (!account) return
    setKind(tx?.kind ?? initialKind)
    setAmount(tx ? (tx.amount / 100).toFixed(2) : '')
    setDate(tx ? dayStr(tx.date) : todayStr())
    setMethod((tx?.method as PayMethod) ?? 'cash')
    setNote(tx?.note ?? '')
    setConfirmOver(false)
  }, [account, tx, initialKind])

  if (!account) return null
  const name = contactOf(account).name
  const cur = account.currency
  // editing: judge against the balance without this transaction
  const balance = accountBalance(account, tx ? txs.filter((x) => x.id !== tx.id) : txs)
  const value = parseMoney(amount) ?? 0
  const after = balance + (kind === 'debt' ? value : -value)
  const overpay = kind === 'payment' && value > 0 && after < 0 && balance >= 0
  const limit = account.type === 'debtor' && kind === 'debt' ? account.creditLimit : undefined
  const limitState = limit && after >= limit ? 'over' : limit && after >= limit * 0.8 ? 'near' : null
  const future = date > todayStr()
  const hintKey = account.type === 'debtor' ? (kind === 'debt' ? 'tx.debtDebtor' : 'tx.payDebtor') : kind === 'debt' ? 'tx.debtCreditor' : 'tx.payCreditor'

  const save = async () => {
    if (!value) return toast(m('tx.needAmount'), 'warn')
    if (future) return toast(m('tx.future'), 'warn')
    if (overpay && !confirmOver) return setConfirmOver(true)
    const patch = { kind, amount: value, date: tx && dayStr(tx.date) === date ? tx.date : dateToIso(date), method: kind === 'payment' ? method : undefined, note: note.trim() || undefined }
    try {
      if (tx) await updateTx(tx.id, patch)
      else await addTx({ accountId: account.id, ...patch })
    } catch (e) {
      // refused by the database (say, cash today with no open shift): the window stays open
      return toast(errorText(e), 'warn')
    }
    toast(m('tx.saved'))
    onClose()
  }

  const side = account.type === 'debtor' ? name : lang === 'ar' ? 'المحل' : 'the shop'

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tx ? m('editTx') : kind === 'debt' ? m('tx.newDebt') : m('tx.newPayment')}
      description={<bdi>{name}</bdi>}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant={kind === 'payment' ? 'cash' : 'primary'} onClick={save}>
            {confirmOver ? m('tx.saveAnyway') : t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-6">
        <div className="grid gap-1.5">
          <Segmented
            size="lg"
            value={kind}
            onChange={(k) => {
              setKind(k)
              setConfirmOver(false)
            }}
            className="w-full"
            options={[
              { value: 'debt', label: m('addDebt') },
              { value: 'payment', label: m('addPayment') }
            ]}
          />
          <p className="text-xs text-ink-2">{m(hintKey)}</p>
        </div>

        <Field label={m('tx.amount')} htmlFor="tx-amount">
          <NumberInput
            id="tx-amount"
            autoFocus
            value={amount}
            onValueChange={(v) => {
              setAmount(v)
              setConfirmOver(false)
            }}
            suffix={t(`cur.${cur}` as 'cur.SAR')}
            className="h-12 text-xl font-semibold"
            placeholder="0.00"
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={m('tx.date')} hint={date < todayStr() ? undefined : m('tx.dateHint')} error={future ? m('tx.future') : undefined} htmlFor="tx-date">
            <input id="tx-date" type="date" max={todayStr()} value={date} onChange={(e) => setDate(e.target.value)} className={cn(inputClass, 'num')} />
          </Field>
          {kind === 'payment' && (
            <Field label={m('tx.method')} htmlFor="tx-method">
              <select id="tx-method" value={method} onChange={(e) => setMethod(e.target.value as PayMethod)} className={inputClass}>
                <option value="cash">{t('pay.cash')}</option>
                <option value="mada">{t('pay.mada')}</option>
                <option value="transfer">{t('pay.transfer')}</option>
              </select>
            </Field>
          )}
        </div>
        {date < todayStr() && <p className="-mt-2 text-xs text-mada">{m('tx.backdated')}</p>}

        <Field label={m('tx.note')} htmlFor="tx-note">
          <TextInput id="tx-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={m('tx.notePh')} maxLength={120} />
        </Field>

        <div className="flex items-baseline justify-between border-y border-rule-soft py-4 text-sm">
          <span className="text-ink-2">{m('tx.after')}</span>
          <Money value={after} currency={cur} className={cn('text-lg font-semibold', after < 0 ? 'text-cash' : 'text-ink')} />
        </div>

        {overpay && (
          <p className={cn('flex items-start gap-2.5 border-s-4 px-4 py-3 text-[13px] leading-relaxed', confirmOver ? 'border-warn bg-warn-soft text-warn' : 'border-warn-line bg-warn-soft text-ink')}>
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-warn" />
            {m('tx.overpay', { balance: `${fmtMoney(balance)} ${t(`cur.${cur}` as 'cur.SAR')}`, after: fmtMoney(Math.abs(after)), side })}
          </p>
        )}
        {limitState && limit && (
          <p className={cn('flex items-center gap-2 text-[13px] font-medium', limitState === 'over' ? 'text-owe' : 'text-warn')}>
            <CircleAlert className="size-4 shrink-0" />
            {limitState === 'over' ? m('tx.overLimit', { limit: fmtMoney(limit) }) : m('tx.nearLimit', { pct: `${Math.round((after / limit) * 100)}%` })}
          </p>
        )}
        {tx && <p className="text-2xs text-ink-3">{m('enteredAt', { when: fmtShortDate(tx.enteredAt, lang, 'g') })}</p>}
      </div>
    </Dialog>
  )
}

/* ------------------------------------------------------------------ */
/* New / edit account                                                  */
/* ------------------------------------------------------------------ */
export function AccountDialog({
  open,
  account,
  onClose,
  onCreated,
  onDeleted,
  preset
}: {
  open: boolean
  account?: Account | null
  onClose: () => void
  onCreated?: (a: Account) => void
  onDeleted?: () => void
  /** starting values for a new account, e.g. a supplier from the purchase screen */
  preset?: { type: AccountType; kind: ContactKind; category: string; contactId?: string }
}) {
  const { t, lang, pick } = useI18n()
  const m = useMessages(AM)
  const contacts = useDb((s) => s.contacts)
  const accounts = useDb((s) => s.accounts)
  const txs = useDb((s) => s.transactions)
  const categories = useDb((s) => s.accountCategories)
  const addAccount = useDb((s) => s.addAccount)
  const updateAccount = useDb((s) => s.updateAccount)
  const updateContact = useDb((s) => s.updateContact)
  const deleteAccount = useDb((s) => s.deleteAccount)
  const addCategory = useDb((s) => s.addAccountCategory)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const editing = !!account
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [kind, setKind] = useState<ContactKind>('customer')
  const [vat, setVat] = useState('')
  const [contactId, setContactId] = useState('')
  const [type, setType] = useState<AccountType>('debtor')
  const [category, setCategory] = useState('customers')
  const [currency, setCurrency] = useState<CurrencyCode>('SAR')
  const [limit, setLimit] = useState('')
  const [opening, setOpening] = useState('')
  const [openingDate, setOpeningDate] = useState(todayStr())
  const [showErrors, setShowErrors] = useState(false)
  const [namingCat, setNamingCat] = useState(false)

  useEffect(() => {
    if (!open) return
    setShowErrors(false)
    setConfirmDelete(false)
    if (account) {
      const c = contactOf(account)
      setMode('existing')
      setContactId(c.id)
      setName(c.name)
      setPhone(c.phone ?? '')
      setKind(c.kind)
      setVat(c.vatNumber ?? '')
      setType(account.type)
      setCategory(c.categoryId)
      setCurrency(account.currency)
      setLimit(account.creditLimit ? (account.creditLimit / 100).toFixed(2) : '')
      setOpening(account.openingBalance ? (account.openingBalance.amount / 100).toFixed(2) : '')
      setOpeningDate(account.openingBalance?.date ?? todayStr())
    } else {
      setMode(preset?.contactId ? 'existing' : 'new')
      setName('')
      setPhone('')
      setKind(preset?.kind ?? 'customer')
      setVat('')
      setContactId(preset?.contactId ?? '')
      setType(preset?.type ?? 'debtor')
      setCategory(preset?.category ?? 'customers')
      setCurrency('SAR')
      setLimit('')
      setOpening('')
      setOpeningDate(todayStr())
    }
  }, [open, account])

  const hasTx = !!account && txs.some((x) => x.accountId === account.id)
  const typeLabel = (ty: AccountType) => m(ty === 'debtor' ? 'acc.debtor' : 'acc.creditor')
  const dup = useMemo(() => {
    if (editing || mode !== 'existing' || !contactId) return false
    return accounts.some((a) => a.contactId === contactId && a.type === type && a.currency === currency)
  }, [editing, mode, contactId, accounts, type, currency])

  const save = async () => {
    const limitV = parseMoney(limit) ?? undefined
    const openV = parseMoney(opening)
    const openingBalance = openV ? { amount: openV, date: openingDate } : undefined
    if (editing && account) {
      if (!name.trim()) return setShowErrors(true)
      try {
        await updateAccount(account.id, { creditLimit: limitV || undefined, openingBalance, ...(hasTx ? {} : { type, currency }) })
        await updateContact(account.contactId, { name: name.trim(), phone: phone.trim() || undefined, kind, vatNumber: vat.trim() || undefined, categoryId: category })
      } catch (e) {
        return toast(errorText(e), 'warn')
      }
      toast(m('ac.updated'))
      return onClose()
    }
    if (mode === 'new' && !name.trim()) return setShowErrors(true)
    if (mode === 'existing' && !contactId) return setShowErrors(true)
    if (dup) return setShowErrors(true)
    let acc: Account
    try {
      acc = await addAccount(
        { contactId, type, currency, creditLimit: limitV || undefined, openingBalance },
        mode === 'new' ? { name: name.trim(), phone: phone.trim() || undefined, kind, vatNumber: vat.trim() || undefined, categoryId: category } : undefined
      )
    } catch (e) {
      return toast(errorText(e), 'warn')
    }
    toast(m('ac.created', { name: mode === 'new' ? name.trim() : contacts.find((c) => c.id === contactId)?.name ?? '' }))
    onCreated?.(acc)
    onClose()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={editing ? m('ac.titleEdit') : m('ac.titleNew')}
      description={account ? <bdi>{contactOf(account).name}</bdi> : undefined}
      width="max-w-2xl"
      footer={
        <>
          {editing && (
            <Button variant="ghost" className="me-auto text-owe hover:bg-owe-soft hover:text-owe" onClick={() => setConfirmDelete(true)}>
              {m('ac.delete')}
            </Button>
          )}
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={save}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-6">
        {(
          <div className="grid gap-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-ink">{m('ac.contact')}</span>
              {editing ? (
                <span className="text-xs text-ink-3">{m('ac.contactShared')}</span>
              ) : (
                <Segmented
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'new', label: m('ac.newContact') },
                    { value: 'existing', label: m('ac.existing') }
                  ]}
                />
              )}
            </div>
            {editing || mode === 'new' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={m('ac.name')} htmlFor="ac-name" error={showErrors && !name.trim() ? m('ac.needName') : undefined}>
                  <TextInput id="ac-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} className={cn(showErrors && !name.trim() && 'border-owe')} />
                </Field>
                <Field label={m('ac.phone')} htmlFor="ac-phone">
                  <TextInput id="ac-phone" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+٠-٩]/g, ''))} className="num" />
                </Field>
                <Field label={m('ac.kind')} htmlFor="ac-kind">
                  <select id="ac-kind" value={kind} onChange={(e) => setKind(e.target.value as ContactKind)} className={inputClass}>
                    {KINDS.map((k) => (
                      <option key={k} value={k}>
                        {m(`kind.${k}`)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={m('ac.vat')} htmlFor="ac-vat">
                  <TextInput id="ac-vat" dir="ltr" inputMode="numeric" value={vat} onChange={(e) => setVat(e.target.value.replace(/\D/g, '').slice(0, 15))} className="num" />
                </Field>
              </div>
            ) : (
              <Field label={m('ac.pickContact')} htmlFor="ac-contact" error={showErrors && !contactId ? m('ac.needContact') : undefined}>
                <select id="ac-contact" value={contactId} onChange={(e) => setContactId(e.target.value)} className={inputClass}>
                  <option value="">—</option>
                  {[...contacts]
                    .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.phone ? ` · ${c.phone}` : ''}
                      </option>
                    ))}
                </select>
              </Field>
            )}
          </div>
        )}

        <div className="grid gap-1.5">
          <span className="text-sm font-semibold text-ink">{m('ac.type')}</span>
          <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={m('ac.type')}>
            {(['debtor', 'creditor'] as const).map((ty) => (
              <button
                key={ty}
                type="button"
                role="radio"
                aria-checked={type === ty}
                disabled={hasTx}
                onClick={() => setType(ty)}
                className={cn(
                  'rounded-lg border-[1.5px] p-3.5 text-start transition-colors disabled:cursor-not-allowed',
                  type === ty ? (ty === 'debtor' ? 'border-credit bg-credit-soft' : 'border-owe bg-owe-soft') : 'border-rule bg-field hover:bg-paper disabled:opacity-50'
                )}
              >
                <span className="block text-sm font-semibold text-ink">{typeLabel(ty)}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-ink-2">{m(ty === 'debtor' ? 'acc.debtorHint' : 'acc.creditorHint')}</span>
              </button>
            ))}
          </div>
          {hasTx && <p className="text-xs text-ink-3">{m('ac.locked')}</p>}
          {showErrors && dup && <p className="text-xs text-owe">{m('ac.dup', { type: typeLabel(type) })}</p>}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={m('ac.category')} htmlFor="ac-cat">
            <select
              id="ac-cat"
              value={category}
              onChange={(e) => (e.target.value === '__new' ? setNamingCat(true) : setCategory(e.target.value))}
              className={inputClass}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name)}
                </option>
              ))}
              <option value="__new">{m('ac.newCategory')}</option>
            </select>
          </Field>
          <Field label={m('ac.currency')} hint={m('ac.currencyHint')} htmlFor="ac-cur">
            <select id="ac-cur" value={currency} disabled={hasTx} onChange={(e) => setCurrency(e.target.value as CurrencyCode)} className={inputClass}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {CURRENCY_NAMES[c][lang === 'ar' ? 0 : 1]} ({c})
                </option>
              ))}
            </select>
          </Field>
          <Field label={m('ac.limit')} hint={m('ac.limitHint')} htmlFor="ac-limit">
            <NumberInput id="ac-limit" value={limit} onValueChange={setLimit} suffix={t(`cur.${currency}` as 'cur.SAR')} placeholder="—" />
          </Field>
          <div />
          <Field label={m('ac.opening')} hint={m('ac.openingHint')} htmlFor="ac-open">
            <NumberInput id="ac-open" value={opening} onValueChange={setOpening} suffix={t(`cur.${currency}` as 'cur.SAR')} placeholder="0.00" />
          </Field>
          {parseMoney(opening) ? (
            <Field label={m('ac.openingDate')} htmlFor="ac-open-date">
              <input id="ac-open-date" type="date" max={todayStr()} value={openingDate} onChange={(e) => setOpeningDate(e.target.value)} className={cn(inputClass, 'num')} />
            </Field>
          ) : null}
        </div>
      </div>
      {account && (
        <Dialog
          open={confirmDelete}
          onOpenChange={(o) => !o && setConfirmDelete(false)}
          title={m('ac.deleteTitle', { name: contactOf(account).name })}
          width="max-w-md"
          footer={
            <>
              <Button onClick={() => setConfirmDelete(false)}>{t('common.cancel')}</Button>
              <Button
                variant="danger"
                onClick={async () => {
                  const name = contactOf(account).name
                  try {
                    await deleteAccount(account.id)
                  } catch (e) {
                    return toast(errorText(e), 'warn')
                  }
                  toast(m('ac.deleted', { name }))
                  setConfirmDelete(false)
                  onClose()
                  onDeleted?.()
                }}
              >
                {accountBalance(account, txs) !== 0 ? m('ac.deleteAnyway') : m('ac.deleteNow')}
              </Button>
            </>
          }
        >
          <div className="grid gap-3 text-sm">
            <p className="leading-relaxed text-ink">{m('ac.deleteBody')}</p>
            {accountBalance(account, txs) !== 0 && (
              <p className="flex items-start gap-2 border-s-4 border-owe-line bg-owe-soft px-4 py-3 leading-relaxed text-owe">
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                {m('ac.deleteBalance', {
                  amount: `${fmtMoney(Math.abs(accountBalance(account, txs)))} ${t(`cur.${account.currency}` as 'cur.SAR')}`,
                  side: m((account.type === 'debtor') === accountBalance(account, txs) > 0 ? 'ac.sideUs' : 'ac.sideThem')
                })}
              </p>
            )}
          </div>
        </Dialog>
      )}
      <NameDialog
        open={namingCat}
        title={m('ac.newCategoryTitle')}
        arLabel={m('ac.catAr')}
        enLabel={m('ac.catEn')}
        onClose={() => setNamingCat(false)}
        onSubmit={async (name) => {
          try {
            setCategory((await addCategory(name)).id)
          } catch (e) {
            return toast(errorText(e), 'warn')
          }
          setNamingCat(false)
        }}
      />
    </Dialog>
  )
}

/* ------------------------------------------------------------------ */
/* Reminder                                                            */
/* ------------------------------------------------------------------ */
export function ReminderDialog({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const { t } = useI18n()
  const m = useMessages(AM)
  const addReminder = useDb((s) => s.addReminder)
  const [date, setDate] = useState(todayStr())
  const [time, setTime] = useState('17:00')
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!account) return
    setDate(todayStr())
    const h = new Date().getHours()
    setTime(`${String(Math.min(h + 1, 23)).padStart(2, '0')}:00`)
    setNote('')
  }, [account])

  if (!account) return null
  const save = async () => {
    const at = new Date(`${date}T${time}:00`)
    if (at.getTime() <= Date.now()) return toast(m('rm.past'), 'warn')
    try {
      await addReminder({ accountId: account.id, at: at.toISOString(), note: note.trim() || m('remind') })
    } catch (e) {
      return toast(errorText(e), 'warn')
    }
    toast(m('rm.saved'))
    onClose()
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={m('rm.title', { name: contactOf(account).name })}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={save}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-6">
        <div className="grid grid-cols-2 gap-3">
          <Field label={m('rm.date')} htmlFor="rm-date">
            <input id="rm-date" type="date" min={todayStr()} value={date} onChange={(e) => setDate(e.target.value)} className={cn(inputClass, 'num')} />
          </Field>
          <Field label={m('rm.time')} htmlFor="rm-time">
            <input id="rm-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className={cn(inputClass, 'num')} />
          </Field>
        </div>
        <Field label={m('rm.note')} htmlFor="rm-note">
          <TextInput id="rm-note" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder={m('rm.notePh')} maxLength={120} />
        </Field>
        <p className="text-xs text-ink-3">{m('rm.privacy')}</p>
      </div>
    </Dialog>
  )
}

/* ------------------------------------------------------------------ */
/* Period report (all accounts between two dates, totals per currency) */
/* ------------------------------------------------------------------ */
export function PeriodReportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang, pick } = useI18n()
  const m = useMessages(AM)
  const accounts = useDb((s) => s.accounts)
  const contacts = useDb((s) => s.contacts)
  const txs = useDb((s) => s.transactions)
  const categories = useDb((s) => s.accountCategories)
  const [from, setFrom] = useState(() => todayStr().slice(0, 8) + '01')
  const [to, setTo] = useState(todayStr())
  const [cat, setCat] = useState('')

  const data = useMemo(() => {
    const inCat = (a: Account) => !cat || contacts.find((c) => c.id === a.contactId)?.categoryId === cat
    const list = txs
      .filter((x) => {
        const d = dayStr(x.date)
        const a = accounts.find((y) => y.id === x.accountId)
        return a && inCat(a) && d >= from && d <= to
      })
      .sort((a, b) => b.date.localeCompare(a.date))
    const totals = new Map<CurrencyCode, Record<AccountType, { debts: Halalas; payments: Halalas }>>()
    for (const x of list) {
      const a = accounts.find((y) => y.id === x.accountId)!
      const row = totals.get(a.currency) ?? { creditor: { debts: 0, payments: 0 }, debtor: { debts: 0, payments: 0 } }
      row[a.type][x.kind === 'debt' ? 'debts' : 'payments'] += x.amount
      totals.set(a.currency, row)
    }
    return { list, totals: [...totals.entries()] }
  }, [txs, accounts, contacts, from, to, cat])

  const nameOf = (id: string) => {
    const a = accounts.find((x) => x.id === id)
    return a ? contacts.find((c) => c.id === a.contactId)?.name ?? '' : ''
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={m('pr.title')}
      description={m('pr.desc')}
      width="max-w-4xl"
      footer={
        <>
          <ExportMenu
            table={() => ({
              title: m('pr.title'),
              subtitle: `${from} → ${to}`,
              columns: [{ label: m('col.date') }, { label: m('pr.account') }, { label: m('col.desc') }, { label: m('col.debt'), money: true }, { label: m('col.payment'), money: true }, { label: m('pr.currency') }],
              rows: data.list.map((x) => {
                const a = accounts.find((y) => y.id === x.accountId)
                return [dayStr(x.date), nameOf(x.accountId), x.ref ? `${x.ref.number}${x.note ? ` · ${x.note}` : ''}` : (x.note ?? ''), x.kind === 'debt' ? x.amount / 100 : null, x.kind === 'payment' ? x.amount / 100 : null, a ? t(`cur.${a.currency}` as 'cur.SAR') : '']
              })
            })}
          />
          <Button variant="primary" onClick={onClose}>
            {t('common.close')}
          </Button>
        </>
      }
    >
      <div className="grid gap-6">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={m('from')} htmlFor="pr-from">
            <input id="pr-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={cn(inputClass, 'num w-44')} />
          </Field>
          <Field label={m('to')} htmlFor="pr-to">
            <input id="pr-to" type="date" value={to} min={from} max={todayStr()} onChange={(e) => setTo(e.target.value)} className={cn(inputClass, 'num w-44')} />
          </Field>
          <Field label={m('ac.category')} htmlFor="pr-cat">
            <select id="pr-cat" value={cat} onChange={(e) => setCat(e.target.value)} className={cn(inputClass, 'w-44')}>
              <option value="">{m('allCats')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name)}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <table className="w-full text-sm">
          <thead className="text-xs text-ink-3">
            <tr className="border-b border-rule">
              <th rowSpan={2} className="py-2 text-start font-medium">
                {m('pr.currency')}
              </th>
              <th colSpan={2} className="py-1 text-center font-medium text-owe">
                {m('pr.creditors')}
              </th>
              <th colSpan={2} className="py-1 text-center font-medium text-credit">
                {m('pr.debtors')}
              </th>
            </tr>
            <tr className="border-b border-rule">
              <th className="py-1 text-end font-medium">{m('pr.debts')}</th>
              <th className="py-1 text-end font-medium">{m('pr.payments')}</th>
              <th className="py-1 text-end font-medium">{m('pr.debts')}</th>
              <th className="py-1 text-end font-medium">{m('pr.payments')}</th>
            </tr>
          </thead>
          <tbody>
            {data.totals.map(([cur, r]) => (
              <tr key={cur} className="border-b border-rule-soft">
                <td className="py-2 font-medium text-ink">{CURRENCY_NAMES[cur][lang === 'ar' ? 0 : 1]}</td>
                <td className="py-2 text-end"><Money value={r.creditor.debts} currency={cur} /></td>
                <td className="py-2 text-end"><Money value={r.creditor.payments} currency={cur} /></td>
                <td className="py-2 text-end"><Money value={r.debtor.debts} currency={cur} /></td>
                <td className="py-2 text-end"><Money value={r.debtor.payments} currency={cur} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.list.length && <p className="text-center text-sm text-ink-3">{m('pr.none')}</p>}

        {data.list.length > 0 && (
          <div className="max-h-[300px] overflow-y-auto border-y border-rule-soft">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-paper text-xs text-ink-3">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">{m('col.date')}</th>
                  <th className="px-3 py-2 text-start font-medium">{m('pr.account')}</th>
                  <th className="px-3 py-2 text-start font-medium">{m('col.desc')}</th>
                  <th className="px-3 py-2 text-end font-medium">{m('col.debt')}</th>
                  <th className="px-3 py-2 text-end font-medium">{m('col.payment')}</th>
                </tr>
              </thead>
              <tbody>
                {data.list.map((x) => {
                  const a = accounts.find((y) => y.id === x.accountId)!
                  return (
                    <tr key={x.id} className="border-t border-rule-soft">
                      <td className="num px-3 py-1.5 text-ink-2">{fmtShortDate(x.date, lang, 'g')}</td>
                      <td className="px-3 py-1.5 text-ink">
                        <bdi>{nameOf(x.accountId)}</bdi> <span className="text-2xs text-ink-3">· {m(a.type === 'debtor' ? 'acc.debtor' : 'acc.creditor')}</span>
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-1.5 text-ink-2">{x.ref ? tr(AM, lang, `ref.${x.ref.type}`, { no: x.ref.number }) : x.note ?? ''}</td>
                      <td className="px-3 py-1.5 text-end">{x.kind === 'debt' && <Money value={x.amount} currency={a.currency} />}</td>
                      <td className="px-3 py-1.5 text-end">{x.kind === 'payment' && <Money value={x.amount} currency={a.currency} className="text-cash" />}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Dialog>
  )
}
