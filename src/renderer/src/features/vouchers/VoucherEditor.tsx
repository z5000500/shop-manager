import { useEffect, useMemo, useRef, useState } from 'react'
import { Calculator, Info, Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { fmtMoney, parseMoney, type Halalas } from '@/lib/money'
import type { PurchasePayMethod, VoucherKind } from '@/data/types'
import { accountBalance, anyAccount, contactOf, useDb } from '@/store/db'
import { errorText } from '@/lib/bridge'
import { dateToIso, todayStr } from '@/features/accounts/ledger'
import { SupplierPicker } from '@/features/purchases/SupplierPicker'
import { Button } from '@/components/ui/Button'
import { DateField } from '@/components/ui/DateField'
import { Dialog } from '@/components/ui/Dialog'
import { Field, NumberInput, TextInput } from '@/components/ui/Input'
import { INK_HEX, Plate } from '@/components/ui/Plate'
import { Money } from '@/components/ui/Money'
import { toast } from '@/components/ui/Toast'
import { VM } from './messages'

interface Row {
  key: string
  accountId: string
  amount: string
  note: string
}

/** what opens the editor: the kind of voucher, and an account to start from (the accounts page) */
export interface VoucherStart {
  kind: VoucherKind
  accountId?: string
}

let seq = 0
const s2 = (h: number) => (h / 100).toFixed(2)
const PAY: { id: PurchasePayMethod; key: 'pay.cash' | 'pay.madaShort' | 'pay.transfer' }[] = [
  { id: 'cash', key: 'pay.cash' },
  { id: 'mada', key: 'pay.madaShort' },
  { id: 'transfer', key: 'pay.transfer' }
]
const emptyPaid = (): Record<PurchasePayMethod, string> => ({ cash: '', mada: '', transfer: '' })
const GRID = 'grid grid-cols-[minmax(0,1fr)_110px_120px_110px_minmax(0,160px)_36px] gap-2.5'

/** the number the next voucher of this kind will most likely take (the database gives the real one) */
export function nextVoucherNumber(kind: VoucherKind, numbers: string[]): string {
  const prefix = kind === 'payment' ? 'PV' : 'RV'
  const max = numbers.filter((n) => n.startsWith(prefix + '-')).reduce((a, n) => Math.max(a, Number(n.slice(3)) || 0), 0)
  return `${prefix}-${String(max + 1).padStart(4, '0')}`
}

/**
 * A voucher, laid out like the purchase form (owner, 2026-11-16): the amount
 * of the voucher, then the companies and reps (or customers) it was spread
 * over, each with what they got. A payment voucher takes supplier (creditor)
 * accounts, a receipt voucher customer (debtor) accounts.
 */
export function VoucherEditor({ start, onClose, onSaved }: { start: VoucherStart | null; onClose: () => void; onSaved: (number: string) => void }) {
  const { t, lang } = useI18n()
  const m = useMessages(VM)
  const accounts = useDb((s) => s.accounts)
  const txs = useDb((s) => s.transactions)
  const vouchers = useDb((s) => s.vouchers)
  const addVoucher = useDb((s) => s.addVoucher)
  const saving = useRef(false)
  const [date, setDate] = useState(todayStr())
  const [rows, setRows] = useState<Row[]>([])
  const [total, setTotal] = useState('')
  const [paid, setPaid] = useState(emptyPaid)
  const [note, setNote] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const open = start !== null
  const kind: VoucherKind = start?.kind ?? 'payment'
  const isPayment = kind === 'payment'

  useEffect(() => {
    if (!start) return
    setDate(todayStr())
    setRows([{ key: `vr${seq++}`, accountId: start.accountId ?? '', amount: '', note: '' }])
    setTotal('')
    setPaid(emptyPaid())
    setNote('')
    setShowErrors(false)
  }, [start])

  // the accounts this kind of voucher may pay: suppliers for a payment voucher, customers for a receipt voucher
  const candidates = useMemo(() => accounts.filter((a) => a.type === (isPayment ? 'creditor' : 'debtor') && !a.deletedAt), [accounts, isPayment])
  const currency = candidates.find((a) => a.id === rows[0]?.accountId)?.currency ?? 'SAR'
  const cur = t(`cur.${currency}` as 'cur.SAR')

  const lines = rows.map((r) => {
    const account = candidates.find((a) => a.id === r.accountId)
    const amount: Halalas = parseMoney(r.amount) ?? 0
    const balance = account ? accountBalance(account, txs) : 0
    return { ...r, amountText: r.amount, account, amount, balance, after: balance - amount }
  })
  const linesSum = lines.reduce((a, l) => a + l.amount, 0)
  const totalAmount = parseMoney(total) ?? 0
  const diff = totalAmount - linesSum
  const payments = PAY.map((p) => ({ method: p.id, amount: parseMoney(paid[p.id]) ?? 0 })).filter((p) => p.amount > 0)
  const paidSum = payments.reduce((a, p) => a + p.amount, 0)
  const paidLeft = totalAmount - paidSum
  const nextNo = nextVoucherNumber(kind, vouchers.map((v) => v.number))

  const setRow = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const addRow = () => setRows((rs) => [...rs, { key: `vr${seq++}`, accountId: '', amount: '', note: '' }])

  const save = async () => {
    if (saving.current) return
    if (!lines.length) return toast(m('ed.needLines'), 'warn')
    if (lines.some((l) => !l.account)) {
      setShowErrors(true)
      return toast(m('ed.needAccount'), 'warn')
    }
    if (lines.some((l) => l.amount <= 0)) {
      setShowErrors(true)
      return toast(m('ed.needAmount'), 'warn')
    }
    if (totalAmount <= 0) {
      setShowErrors(true)
      return toast(m('ed.needTotal'), 'warn')
    }
    if (diff !== 0) {
      setShowErrors(true)
      return toast(m('ed.mismatch', { sum: fmtMoney(linesSum), total: fmtMoney(totalAmount) }), 'warn')
    }
    // nothing typed for the ways of paying: the whole amount in cash
    const paidList = payments.length ? payments : [{ method: 'cash' as const, amount: totalAmount }]
    if (paidList.reduce((a, p) => a + p.amount, 0) !== totalAmount) return toast(m('ed.paidMismatch', { paid: fmtMoney(paidSum), total: fmtMoney(totalAmount) }), 'warn')
    saving.current = true
    try {
      const v = await addVoucher({ kind, date: dateToIso(date), lines: lines.map((l) => ({ accountId: l.accountId, amount: l.amount, note: l.note.trim() || undefined })), paid: paidList, note: note.trim() || undefined })
      toast(m('ed.saved', { no: v.number, amount: `${fmtMoney(v.total)} ${cur}` }))
      onSaved(v.number)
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
      title={m(isPayment ? 'ed.titlePayment' : 'ed.titleReceipt')}
      width="max-w-[1180px]"
      footer={
        <>
          <Button onClick={onClose} className="me-auto">
            {t('common.cancel')}
          </Button>
          <Button variant={isPayment ? 'primary' : 'cash'} onClick={() => void save()}>
            {m('ed.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-6">
        <p className="flex items-start gap-2.5 border-s-4 border-mada-line bg-mada-soft px-4 py-2.5 text-[13px] leading-relaxed text-ink">
          <Info className="mt-0.5 size-4 shrink-0 text-mada" />
          {m(isPayment ? 'ed.howPayment' : 'ed.howReceipt')}
        </p>

        <div className="grid items-start gap-x-5 gap-y-4 md:grid-cols-3">
          <Field label={m('ed.number')} hint={m('ed.numberHint', { no: nextNo })}>
            <div className="num flex h-10 items-center rounded-lg border border-dashed border-rule-strong bg-paper-2 px-3.5 text-sm font-semibold text-ink-2">{nextNo}</div>
          </Field>
          <Field label={m('ed.date')} htmlFor="vo-date">
            <DateField id="vo-date" value={date} max={todayStr()} onChange={setDate} />
          </Field>
          <Field label={m('ed.total')} htmlFor="vo-total" error={showErrors && totalAmount <= 0 ? m('ed.needTotal') : undefined}>
            <div className="flex gap-1.5">
              <NumberInput id="vo-total" value={total} onValueChange={setTotal} placeholder="0.00" suffix={cur} className="h-10 text-base font-semibold" />
              <Button className="shrink-0 px-3" onClick={() => setTotal(s2(linesSum))} disabled={!linesSum} icon={<Calculator className="size-4" />} title={m('ed.sumLines')} aria-label={m('ed.sumLines')} />
            </div>
          </Field>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0">
            <div className={cn(GRID, 'items-center border-b border-rule pb-2 text-xs font-medium text-ink-2')}>
              <span>{m(isPayment ? 'ed.col.account' : 'ed.col.customer')}</span>
              <span className="text-end">{m('ed.col.balance')}</span>
              <span className="text-end">{m(isPayment ? 'ed.col.amount' : 'ed.col.amountReceipt')}</span>
              <span className="text-end">{m('ed.col.after')}</span>
              <span>{m('ed.col.note')}</span>
              <span />
            </div>
            {rows.length === 0 && <p className="py-8 text-center text-sm text-ink-3">{m('ed.empty')}</p>}
            {lines.map((l) => (
              <div key={l.key} className={cn(GRID, 'items-center border-b border-rule-soft py-2.5')}>
                <div className="flex min-w-0 gap-1.5">
                  <SupplierPicker id={`vo-acc-${l.key}`} accounts={candidates} value={l.accountId} onChange={(id) => setRow(l.key, { accountId: id })} placeholder={m('ed.find')} empty={m('ed.noAccount')} invalid={showErrors && !l.account} />
                </div>
                <Money value={l.balance} currency={currency} className="num text-end text-sm text-ink-2" />
                <div className="flex items-center gap-1">
                  <NumberInput value={l.amountText} onValueChange={(v) => setRow(l.key, { amount: v })} placeholder="0.00" className={cn('h-10 font-semibold', showErrors && l.amount <= 0 && 'border-owe')} aria-label={m('ed.col.amount')} />
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <Money value={l.after} currency={currency} className={cn('num text-sm', l.after < 0 ? 'text-owe' : l.after === 0 && l.amount > 0 ? 'text-cash' : 'text-ink')} />
                  {l.balance > 0 && l.amount !== l.balance && (
                    <button type="button" onClick={() => setRow(l.key, { amount: s2(l.balance) })} className="shrink-0 rounded-md px-1.5 py-0.5 text-2xs font-medium text-mada hover:bg-mada-soft" title={m('ed.settle')}>
                      {m('ed.settle')}
                    </button>
                  )}
                </div>
                <TextInput value={l.note} onChange={(e) => setRow(l.key, { note: e.target.value })} maxLength={80} className="h-10" aria-label={m('ed.col.note')} />
                <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.key !== l.key))} className="inline-flex size-9 items-center justify-center rounded-md text-ink-3 hover:bg-owe-soft hover:text-owe" aria-label={t('common.remove')}>
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
            <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={addRow} className="mt-3">
              {m('ed.addLine')}
            </Button>
          </div>

          <aside className="grid content-start gap-5">
            <Plate size="md" ink={isPayment ? 'owe' : 'cash'} label={m('ed.total')} amount={totalAmount} currency={currency}>
              {m('ed.linesSum')} {fmtMoney(linesSum)}
              {diff !== 0 && totalAmount > 0 ? ` · ${m('ed.diff')} ${fmtMoney(diff)}` : ''}
            </Plate>
            {diff !== 0 && totalAmount > 0 && <p className="text-xs leading-relaxed text-warn">{m('ed.mismatch', { sum: fmtMoney(linesSum), total: fmtMoney(totalAmount) })}</p>}

            <div className="grid gap-4 border-t border-rule-soft pt-5">
              <div className="grid gap-2.5">
                <span className="text-[13px] font-medium text-ink-2">{m('ed.paid')}</span>
                {PAY.map((p) => (
                  <div key={p.id} className="grid grid-cols-[1fr_150px] items-center gap-3">
                    <label htmlFor={`vo-paid-${p.id}`} className="flex items-center gap-2 text-sm text-ink-2">
                      <span className="size-2.5 rounded-full" style={{ background: INK_HEX[p.id] }} />
                      {t(p.key)}
                    </label>
                    <NumberInput id={`vo-paid-${p.id}`} value={paid[p.id]} onValueChange={(v) => setPaid({ ...paid, [p.id]: v })} placeholder="0.00" suffix={cur} />
                  </div>
                ))}
              </div>
              <div className="flex gap-1.5">
                <Button size="sm" onClick={() => setPaid({ ...emptyPaid(), cash: s2(totalAmount) })} disabled={!totalAmount}>
                  {m('ed.allCash')}
                </Button>
                <Button size="sm" onClick={() => setPaid(emptyPaid())}>
                  {m('ed.clearPaid')}
                </Button>
              </div>
              {paidSum > 0 && paidLeft !== 0 && (
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-ink-2">{m(paidLeft > 0 ? 'ed.paidLeft' : 'ed.paidOver')}</span>
                  <Money value={Math.abs(paidLeft)} currency={currency} className="font-semibold text-owe" />
                </div>
              )}
              <p className="text-2xs leading-relaxed text-ink-3">{m('ed.paidHint')}</p>
            </div>

            <Field label={m('ed.note')} htmlFor="vo-note">
              <TextInput id="vo-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} dir={lang === 'ar' ? 'rtl' : 'ltr'} />
            </Field>
          </aside>
        </div>
      </div>
    </Dialog>
  )
}

/** the name on a voucher line, for lists and the slip (an account deleted since still has its name) */
export function accountName(accountId: string): string {
  const a = anyAccount(accountId)
  return a ? contactOf(a).name : '—'
}
