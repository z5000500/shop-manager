import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ArrowLeftRight, BellPlus, Check, Link2, Minus, PencilLine, Plus, ScrollText, Trash2 } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { tr, useMessages } from '@/lib/i18n/messages'
import { daysSince, fmtLongDate, fmtRelative, fmtShortDate, fmtTime } from '@/lib/format'
import { fmtMoney } from '@/lib/money'
import type { Account, AccountTx } from '@/data/types'
import { accountBalance, contactOf, lastActivity, useDb } from '@/store/db'
import { ExportMenu, sar, type ExportTable } from '@/components/ui/ExportMenu'
import { useAccountSales } from './useAccountSales'
import { useSettings } from '@/store/settings'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Money } from '@/components/ui/Money'
import { Plate } from '@/components/ui/Plate'
import { Segmented } from '@/components/ui/Segmented'
import { toast } from '@/components/ui/Toast'
import { errorText } from '@/lib/bridge'
import { AM, CURRENCY_NAMES } from './messages'
import { AccountDialog, ReminderDialog, TxDialog } from './dialogs'
import { VoucherEditor, type VoucherStart } from '@/features/vouchers/VoucherEditor'
import { balanceInk, balanceLabelKey, dayStr, statement, todayStr, type StatementDoc, type StatementRow } from './ledger'

type Range = 'all' | 'month' | '30' | '90'
const METHOD_KEY = { cash: 'pay.cash', mada: 'pay.madaShort', transfer: 'pay.transfer', credit: 'pay.credit' } as const

function rangeFrom(r: Range): string | undefined {
  if (r === 'all') return undefined
  const d = new Date()
  if (r === 'month') return `${todayStr().slice(0, 8)}01`
  d.setDate(d.getDate() - (r === '30' ? 30 : 90))
  return dayStr(d.toISOString())
}

export function AccountDetail({ account, onSelect, onDeleted }: { account: Account; onSelect: (id: string) => void; onDeleted: () => void }) {
  const { t, lang, pick } = useI18n()
  const m = useMessages(AM)
  const dateMode = useSettings((s) => s.dateMode)
  const txs = useDb((s) => s.transactions)
  const accounts = useDb((s) => s.accounts)
  const reminders = useDb((s) => s.reminders)
  const categories = useDb((s) => s.accountCategories)
  const purchases = useDb((s) => s.purchases)
  const purchaseReturns = useDb((s) => s.purchaseReturns)
  const sales = useAccountSales(account.type === 'debtor' ? [account.id] : [])
  const deleteTx = useDb((s) => s.deleteTx)
  const updateReminder = useDb((s) => s.updateReminder)
  const [tab, setTab] = useState<'statement' | 'reminders' | 'info'>('statement')
  const [range, setRange] = useState<Range>('all')
  const [txOpen, setTxOpen] = useState<{ kind: 'debt' | 'payment'; tx?: AccountTx } | null>(null)
  const [remOpen, setRemOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [deleting, setDeleting] = useState<AccountTx | null>(null)
  // a voucher started from this account: a payment voucher for a supplier, a receipt voucher for a customer
  const [voucher, setVoucher] = useState<VoucherStart | null>(null)

  const contact = contactOf(account)
  const balance = accountBalance(account, txs)
  const last = lastActivity(account, txs)
  const linked = accounts.filter((a) => a.contactId === account.contactId && a.id !== account.id)
  const isCreditor = account.type === 'creditor'

  // purchases from a supplier / sales to a customer, shown for the record
  const docs: StatementDoc[] = useMemo(
    () =>
      isCreditor
        ? [
            ...purchases
              .filter((p) => p.supplierAccountId === account.id)
              .map((p) => ({ type: 'purchase' as const, id: p.id, number: p.number, date: p.date, total: p.total, paidBy: p.paid.map((x) => x.method), cancelled: p.status === 'cancelled' })),
            ...purchaseReturns
              .filter((r) => r.supplierAccountId === account.id)
              .map((r) => ({ type: 'purchase-return' as const, id: r.id, number: r.number, date: r.date, total: r.total, paidBy: [] as string[] }))
          ]
        : sales.map((i) => ({ type: 'invoice' as const, id: i.id, number: i.number, date: i.issuedAt, total: i.total, paidBy: i.paidBy as string[], cancelled: i.status === 'cancelled' || i.status === 'replaced' })),
    [isCreditor, purchases, purchaseReturns, sales, account.id]
  )
  const st = useMemo(() => statement(account, txs, rangeFrom(range), undefined, docs), [account, txs, range, docs])
  const own = reminders.filter((r) => r.accountId === account.id).sort((a, b) => Number(!!a.done) - Number(!!b.done) || a.at.localeCompare(b.at))
  const openReminders = own.filter((r) => !r.done).length
  const typeLabel = m(account.type === 'debtor' ? 'acc.debtor' : 'acc.creditor')
  const cur = account.currency
  const pct = account.creditLimit ? Math.round((balance / account.creditLimit) * 100) : null
  const category = categories.find((c) => c.id === contact.categoryId)

  /** the statement on screen as a table, for PDF and Excel */
  const exported = (): ExportTable => {
    const docName = (d: StatementDoc) => tr(AM, lang, d.type === 'invoice' ? 'ref.invoice' : d.type === 'purchase' ? 'ref.purchase' : 'ref.purchase-return', { no: d.number })
    const words = (r: StatementRow): string => {
      if (r.kind === 'opening') return m('opening')
      const ref = r.tx?.ref
      const what = r.doc ? docName(r.doc) : ref ? tr(AM, lang, `ref.${ref.type}` as 'ref.invoice', { no: ref.number }) : m(r.kind === 'debt' ? 'col.debt' : 'col.payment')
      return [what, r.tx?.method ? t(METHOD_KEY[r.tx.method]) : '', r.tx?.note ?? '', r.doc?.cancelled ? m('docCancelled') : ''].filter(Boolean).join(' · ')
    }
    return {
      title: `${contact.name} · ${tr(AM, lang, isCreditor ? 'type.creditor' : 'type.debtor')}`,
      subtitle: `${m(`range.${range}`)} · ${t(`cur.${account.currency}` as 'cur.SAR')}`,
      fileName: contact.name,
      columns: [{ label: m('col.date') }, { label: m('col.desc') }, { label: m(isCreditor ? 'col.purchase' : 'col.sale'), money: true }, { label: m('col.debt'), money: true }, { label: m('col.payment'), money: true }, { label: m('col.balance'), money: true }],
      rows: [
        ...(st.carried !== null ? [[null, m('carried'), null, null, null, sar(st.carried)]] : []),
        ...st.rows.map((r) => [
          fmtShortDate(r.date.length === 10 ? r.date + 'T12:00:00' : r.date, lang, 'g'),
          words(r),
          r.doc && !r.doc.cancelled ? sar(r.doc.type === 'purchase-return' ? -r.doc.total : r.doc.total) : null,
          r.kind === 'debt' || r.kind === 'opening' ? sar(r.amount) : null,
          r.kind === 'payment' ? sar(r.amount) : null,
          sar(r.balance)
        ])
      ],
      footer: [null, m('remaining'), sar(st.docsTotal), sar(st.debts), sar(st.payments), sar(st.endBalance)]
    }
  }

  const docLink = (d: StatementDoc) =>
    d.type !== 'invoice' ? (
      <Link to={`/purchases?no=${d.number}`} className="font-medium text-mada hover:underline">
        {tr(AM, lang, d.type === 'purchase' ? 'ref.purchase' : 'ref.purchase-return', { no: d.number })}
      </Link>
    ) : (
      <Link to={`/invoices?no=${d.number}`} className="font-medium text-mada hover:underline">
        {tr(AM, lang, 'ref.invoice', { no: d.number })}
      </Link>
    )

  const describe = (r: StatementRow) => {
    const tx = r.tx
    if (r.kind === 'opening') return <span className="font-medium text-ink">{m('opening')}</span>
    if (r.kind === 'doc' && r.doc)
      return (
        <>
          {docLink(r.doc)}
          {r.doc.cancelled ? (
            <span className="ms-2 rounded-full bg-owe-soft px-2 text-2xs leading-5 text-owe">{m('docCancelled')}</span>
          ) : (
            <span className="ms-2 rounded-full bg-cash-soft px-2 text-2xs leading-5 text-cash">
              {m('paidNow')}
              {r.doc.paidBy.length ? `: ${r.doc.paidBy.map((x) => t(METHOD_KEY[x as keyof typeof METHOD_KEY])).join('، ')}` : ''}
            </span>
          )}
        </>
      )
    const ref = tx?.ref
    return (
      <>
        {r.doc ? (
          docLink(r.doc)
        ) : ref ? (
          ref.type === 'invoice' ? (
            <Link to={`/invoices?no=${ref.number}`} className="font-medium text-mada hover:underline">
              {tr(AM, lang, 'ref.invoice', { no: ref.number })}
            </Link>
          ) : ref.type === 'purchase' ? (
            <Link to={`/purchases?no=${ref.number}`} className="font-medium text-mada hover:underline">
              {tr(AM, lang, 'ref.purchase', { no: ref.number })}
            </Link>
          ) : ref.type === 'voucher' ? (
            <Link to={`/vouchers?no=${ref.number}`} className="font-medium text-mada hover:underline">
              {tr(AM, lang, 'ref.voucher', { no: ref.number })}
            </Link>
          ) : (
            <span className="font-medium text-ink">{tr(AM, lang, `ref.${ref.type}`, { no: ref.number })}</span>
          )
        ) : (
          <span className="font-medium text-ink">{tx?.kind === 'debt' ? m('addDebt') : m('addPayment')}</span>
        )}
        {r.doc && r.doc.total !== r.amount && <span className="ms-2 rounded-full bg-credit-soft px-2 text-2xs leading-5 text-credit">{m('partCredit')}</span>}
        {tx?.method && <span className="ms-2 rounded-full bg-paper-2 px-2 text-2xs leading-5 text-ink-2">{t(METHOD_KEY[tx.method])}</span>}
        {tx?.note && <span className="mt-0.5 block text-xs text-ink-3">{tx.note}</span>}
      </>
    )
  }

  const cell = 'border-b border-rule-soft px-3 py-3 align-top'

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-paper text-[13px]">
      <header className="border-b border-rule-soft px-8 py-6">
        <div className="flex items-start gap-4">
          <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-full text-base font-semibold', account.type === 'debtor' ? 'bg-credit-soft text-credit' : 'bg-owe-soft text-owe')}>{contact.name.slice(0, 1)}</span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-semibold text-ink">
              <bdi>{contact.name}</bdi>
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-2">
              <Badge tone={account.type === 'debtor' ? 'credit' : 'owe'} className="h-5 px-2 text-2xs">
                {typeLabel}
              </Badge>
              <span>{m(`kind.${contact.kind}`)}</span>
              {category && <span>· {pick(category.name)}</span>}
              {contact.phone && <span className="num">· {contact.phone}</span>}
              {cur !== 'SAR' && <span>· {CURRENCY_NAMES[cur][lang === 'ar' ? 0 : 1]}</span>}
            </div>
          </div>
          <Button size="sm" variant="ghost" icon={<PencilLine className="size-4" />} onClick={() => setEditOpen(true)}>
            {m('editAccount')}
          </Button>
        </div>
        {linked.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => onSelect(l.id)}
            className="mt-4 flex w-full items-center gap-3 border-s-4 border-rule-strong px-4 py-2.5 text-start text-xs hover:bg-paper-2"
          >
            <ArrowLeftRight className="size-3.5 shrink-0 text-ink-3" />
            <span className="flex-1 text-ink-2">
              {m('linked', { type: m(l.type === 'debtor' ? 'acc.debtor' : 'acc.creditor') })} · <span className="text-ink-3">{m('neverNetted')}</span>
            </span>
            <Money value={accountBalance(l, txs)} currency={l.currency} className="font-semibold text-ink" />
          </button>
        ))}
      </header>

      <div className="grid gap-6 px-8 py-7 lg:grid-cols-[minmax(0,1fr)_200px]">
        <Plate ink={balanceInk(account, balance)} size="md" label={m(balanceLabelKey(account, balance), { name: contact.name })} amount={balance} currency={cur}>
          {m('lastMove', { when: daysSince(last) === 0 ? m('today') : fmtRelative(last, lang) })}
          {account.creditLimit && pct !== null ? ` · ${m('limitUse', { limit: fmtMoney(account.creditLimit), pct: `${pct}%` })}` : ''}
        </Plate>
        <div className="grid content-start gap-3">
          <Button variant="primary" block icon={<Plus className="size-4" />} onClick={() => setTxOpen({ kind: 'debt' })}>
            {m('addDebt')}
          </Button>
          <Button variant="cash" block icon={<Minus className="size-4" />} onClick={() => setTxOpen({ kind: 'payment' })}>
            {m('addPayment')}
          </Button>
          <Button block icon={<ScrollText className="size-4" />} onClick={() => setVoucher({ kind: isCreditor ? 'payment' : 'receipt', accountId: account.id })}>
            {m(isCreditor ? 'paymentVoucher' : 'receiptVoucher')}
          </Button>
          <Button block icon={<BellPlus className="size-4" />} onClick={() => setRemOpen(true)}>
            {m('remind')}
          </Button>
        </div>
      </div>

      <div className="mx-8 mb-8 border-t border-rule-soft">
        <div className="flex flex-wrap items-center gap-3 py-5">
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'statement', label: m('tab.statement') },
              { value: 'reminders', label: `${m('tab.reminders')}${openReminders ? ` · ${openReminders}` : ''}` },
              { value: 'info', label: m('tab.info') }
            ]}
          />
          {tab === 'statement' && (
            <>
              <div className="flex-1" />
              <select value={range} onChange={(e) => setRange(e.target.value as Range)} className="h-9 rounded-lg border border-rule bg-field px-3 text-xs outline-none focus:border-mada" aria-label={m('col.date')}>
                {(['all', 'month', '30', '90'] as const).map((r) => (
                  <option key={r} value={r}>
                    {m(`range.${r}`)}
                  </option>
                ))}
              </select>
              <ExportMenu table={exported} />
            </>
          )}
          {tab === 'reminders' && (
            <>
              <div className="flex-1" />
              <Button size="sm" icon={<BellPlus className="size-4" />} onClick={() => setRemOpen(true)}>
                {m('rm.add')}
              </Button>
            </>
          )}
        </div>

        {/* on a narrow window the statement scrolls sideways instead of being cut at the edge */}
        {tab === 'statement' && (
          <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-separate border-spacing-0">
            <thead className="text-2xs text-ink-3">
              <tr>
                <th className="h-10 border-b border-rule pe-3 ps-0 text-start font-medium">{m('col.date')}</th>
                <th className="h-10 border-b border-rule px-3 text-start font-medium">{m('col.desc')}</th>
                <th className="h-10 border-b border-rule px-3 text-end font-medium" title={m('docHint')}>
                  {m(isCreditor ? 'col.purchase' : 'col.sale')}
                </th>
                <th className="h-10 border-b border-rule px-3 text-end font-medium">{m('col.debt')}</th>
                <th className="h-10 border-b border-rule px-3 text-end font-medium">{m('col.payment')}</th>
                <th className="h-10 border-b border-rule px-3 text-end font-medium">{m('col.balance')}</th>
                <th className="h-10 w-[68px] border-b border-rule pe-0" />
              </tr>
            </thead>
            <tbody>
              {st.carried !== null && (
                <tr className="bg-paper-2/50">
                  <td className={cn(cell, 'ps-0 text-xs text-ink-3')}>—</td>
                  <td className={cn(cell, 'text-ink-2')}>{m('carried')}</td>
                  <td className={cell} />
                  <td className={cell} />
                  <td className={cell} />
                  <td className={cn(cell, 'text-end')}>
                    <Money value={st.carried} currency={cur} className={cn('font-semibold', st.carried < 0 ? 'text-cash' : 'text-ink')} />
                  </td>
                  <td className={cell} />
                </tr>
              )}
              {st.rows.map((r) => {
                const tx = r.tx
                const backdated = tx && dayStr(tx.date) !== dayStr(tx.enteredAt)
                const isDoc = r.kind === 'doc'
                return (
                  <tr key={r.id} className={cn('group hover:bg-paper-2/60', isDoc && 'text-ink-2')}>
                    <td className={cn(cell, 'ps-0')}>
                      <div className="num text-ink">{fmtShortDate(r.date, lang, dateMode === 'h' || dateMode === 'hg' ? 'h' : 'g')}</div>
                      {(tx || isDoc) && <div className="text-2xs text-ink-3">{fmtTime(r.date, lang)}</div>}
                      {backdated && <div className="text-2xs text-mada">{m('enteredAt', { when: fmtShortDate(tx.enteredAt, lang, 'g') })}</div>}
                    </td>
                    <td className={cell}>{describe(r)}</td>
                    <td className={cn(cell, 'text-end')}>
                      {r.doc && (
                        <span className={cn('num', r.doc.cancelled ? 'text-ink-3 line-through' : 'text-ink-2')}>
                          {r.doc.type === 'purchase-return' ? '−' : ''}
                          {fmtMoney(r.doc.total)}
                        </span>
                      )}
                    </td>
                    <td className={cn(cell, 'text-end')}>{(r.kind === 'debt' || r.kind === 'opening') && <span className="num font-medium text-ink">{fmtMoney(r.amount)}</span>}</td>
                    <td className={cn(cell, 'text-end')}>{r.kind === 'payment' && <span className="num font-medium text-cash">{fmtMoney(r.amount)}</span>}</td>
                    <td className={cn(cell, 'text-end')}>
                      <span className={cn('num font-semibold', r.balance < 0 ? 'text-cash' : isDoc ? 'text-ink-3' : 'text-ink')}>
                        {r.balance < 0 ? '−' : ''}
                        {fmtMoney(Math.abs(r.balance))}
                      </span>
                    </td>
                    <td className={cn(cell, 'pe-0 py-2 text-end')}>
                      {tx && !tx.ref && (
                        <span className="inline-flex opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                          <button type="button" onClick={() => setTxOpen({ kind: tx.kind, tx })} className="inline-flex size-7 items-center justify-center rounded-md text-ink-3 hover:bg-paper-2 hover:text-ink" aria-label={m('editTx')} title={m('editTx')}>
                            <PencilLine className="size-3.5" />
                          </button>
                          <button type="button" onClick={() => setDeleting(tx)} className="inline-flex size-7 items-center justify-center rounded-md text-ink-3 hover:bg-owe-soft hover:text-owe" aria-label={m('deleteTx')} title={m('deleteTx')}>
                            <Trash2 className="size-3.5" />
                          </button>
                        </span>
                      )}
                      {(tx?.ref || isDoc) && (
                        <span className="inline-flex size-7 items-center justify-center text-ink-3" title={isDoc ? m('docHint') : m('linkedTx')}>
                          <Link2 className="size-3.5" />
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
              {st.rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-ink-3">
                    {m('noTx')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          </div>
        )}
        {tab === 'statement' && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 py-5">
            <span className="text-ink-2">
              {m(isCreditor ? 'totalPurchases' : 'totalSales')} <Money value={st.docsTotal} currency={cur} className="font-semibold text-ink-2" />
            </span>
            <span className="text-ink-2">
              {m('totalDebts')} <Money value={st.debts} currency={cur} className="font-semibold text-ink" />
            </span>
            <span className="text-ink-2">
              {m('totalPayments')} <Money value={st.payments} currency={cur} className="font-semibold text-cash" />
            </span>
            <span className="ms-auto text-ink-2">
              {m('remaining')} <Money value={st.endBalance} currency={cur} className={cn('text-[15px] font-semibold', st.endBalance < 0 ? 'text-cash' : 'text-ink')} />
            </span>
          </div>
        )}

        {tab === 'reminders' && (
          <ul>
            {own.length === 0 && <li className="px-4 py-10 text-center text-ink-3">{m('rm.none')}</li>}
            {own.map((r) => {
              const past = new Date(r.at).getTime() < Date.now()
              return (
                <li key={r.id} className={cn('flex items-center gap-4 border-b border-rule-soft py-4 last:border-b-0', r.done && 'opacity-55')}>
                  <div className="w-[104px] shrink-0">
                    <div className="font-medium text-ink">{fmtShortDate(r.at, lang, 'g')}</div>
                    <div className="text-xs text-ink-3">{fmtTime(r.at, lang)}</div>
                  </div>
                  <p className="min-w-0 flex-1 text-ink">{r.note}</p>
                  {!r.done && past && <Badge tone="warn">{fmtRelative(r.at, lang)}</Badge>}
                  {!r.done ? (
                    <Button size="sm" variant="ghost" icon={<Check className="size-4" />} onClick={() => updateReminder(r.id, { done: true }).catch((e) => toast(errorText(e), 'warn'))}>
                      {m('rm.done')}
                    </Button>
                  ) : (
                    <Check className="size-4 text-cash" />
                  )}
                </li>
              )
            })}
            <li className="py-4 text-xs text-ink-3">{m('rm.privacy')}</li>
          </ul>
        )}

        {tab === 'info' && (
          <dl className="grid gap-x-10 gap-y-4 py-5 sm:grid-cols-2">
            {(
              [
                [m('ac.kind'), m(`kind.${contact.kind}`)],
                [m('ac.phone'), contact.phone ? <span className="num">{contact.phone}</span> : '—'],
                [m('info.email'), contact.email ? <span dir="ltr">{contact.email}</span> : '—'],
                [m('ac.vat'), contact.vatNumber ? <span className="num">{contact.vatNumber}</span> : '—'],
                [m('ac.category'), category ? pick(category.name) : '—'],
                [m('ac.currency'), `${CURRENCY_NAMES[cur][lang === 'ar' ? 0 : 1]} (${cur})`],
                [m('ac.limit'), account.creditLimit ? <Money value={account.creditLimit} currency={cur} /> : '—'],
                [
                  m('ac.opening'),
                  account.openingBalance ? (
                    <span>
                      <Money value={account.openingBalance.amount} currency={cur} /> · {fmtShortDate(account.openingBalance.date, lang, 'g')}
                    </span>
                  ) : (
                    '—'
                  )
                ],
                [m('info.created'), fmtLongDate(account.createdAt, lang, dateMode)]
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="grid grid-cols-[140px_1fr] gap-4 border-b border-rule-soft pb-3">
                <dt className="text-ink-2">{k}</dt>
                <dd className="text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {txOpen && <TxDialog account={account} kind={txOpen.kind} tx={txOpen.tx} onClose={() => setTxOpen(null)} />}
      {remOpen && <ReminderDialog account={account} onClose={() => setRemOpen(false)} />}
      <VoucherEditor start={voucher} onClose={() => setVoucher(null)} onSaved={() => setVoucher(null)} />
      <AccountDialog open={editOpen} account={account} onClose={() => setEditOpen(false)} onDeleted={onDeleted} />
      <Dialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={m('deleteTx')}
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>{t('common.cancel')}</Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (deleting) {
                  try {
                    await deleteTx(deleting.id)
                  } catch (e) {
                    setDeleting(null)
                    return toast(errorText(e), 'warn')
                  }
                }
                setDeleting(null)
                toast(m('deleted'))
              }}
            >
              {m('deleteTx')}
            </Button>
          </>
        }
      >
        {deleting && (
          <div className="grid gap-3 text-sm">
            <p className="leading-relaxed text-ink">{m('deleteConfirm')}</p>
            <div className="flex items-center justify-between border-y border-rule-soft py-3">
              <span className="text-ink-2">
                {deleting.kind === 'debt' ? m('addDebt') : m('addPayment')} · {fmtShortDate(deleting.date, lang, 'g')}
              </span>
              <Money value={deleting.amount} currency={cur} className="font-semibold text-ink" />
            </div>
          </div>
        )}
      </Dialog>
    </div>
  )
}
