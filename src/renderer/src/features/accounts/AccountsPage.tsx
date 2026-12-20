import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CalendarRange, Search, UserPlus, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { countOf, useMessages } from '@/lib/i18n/messages'
import { matches, normalizeArabic } from '@/lib/arabic'
import { daysSince, fmtRelative } from '@/lib/format'
import type { CurrencyCode } from '@/data/types'
import { accountBalance, lastActivity, useDb } from '@/store/db'
import { Button } from '@/components/ui/Button'
import { Money } from '@/components/ui/Money'
import { Segmented } from '@/components/ui/Segmented'
import { TopbarSlot } from '@/components/shell/Topbar'
import { ACCOUNT_FORMS } from '@/features/notifications/messages'
import { AM, CURRENCY_NAMES } from './messages'
import { AccountDetail } from './AccountDetail'
import { AccountDialog, PeriodReportDialog } from './dialogs'
import { balanceTextClass, sideTotals } from './ledger'

type Status = 'all' | 'open' | 'settled' | 'excess' | 'idle' | 'limit'
type Sort = 'balance' | 'recent' | 'name'

/** Tijarty inside the shop: every contact's debtor and creditor accounts, balances derived from transactions. */
export function AccountsPage() {
  const { t, lang, pick } = useI18n()
  const m = useMessages(AM)
  const [params, setParams] = useSearchParams()
  const accounts = useDb((s) => s.accounts)
  const contacts = useDb((s) => s.contacts)
  const txs = useDb((s) => s.transactions)
  const categories = useDb((s) => s.accountCategories)
  const [q, setQ] = useState('')
  const [type, setType] = useState<'all' | 'debtor' | 'creditor'>('all')
  const [cat, setCat] = useState('')
  const [cur, setCur] = useState<CurrencyCode | ''>('')
  const [status, setStatus] = useState<Status>(params.get('filter') === 'idle' ? 'idle' : 'all')
  const [sort, setSort] = useState<Sort>('balance')
  const [newOpen, setNewOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)

  const rows = useMemo(() => {
    const nq = normalizeArabic(q)
    return accounts
      .map((a) => {
        const c = contacts.find((x) => x.id === a.contactId)!
        const balance = accountBalance(a, txs)
        const last = lastActivity(a, txs)
        return { a, c, balance, last, days: daysSince(last) }
      })
      .filter((r) => type === 'all' || r.a.type === type)
      .filter((r) => !cat || r.c.categoryId === cat)
      .filter((r) => !cur || r.a.currency === cur)
      .filter((r) => {
        if (status === 'open') return r.balance !== 0
        if (status === 'settled') return r.balance === 0
        if (status === 'excess') return r.balance < 0
        if (status === 'idle') return r.balance !== 0 && r.days >= 30
        if (status === 'limit') return !!r.a.creditLimit && r.balance >= r.a.creditLimit * 0.8
        return true
      })
      .filter((r) => !nq || matches(nq, r.c.name, r.c.phone ?? ''))
      .sort((x, y) => (sort === 'name' ? x.c.name.localeCompare(y.c.name, 'ar') : sort === 'recent' ? y.last.localeCompare(x.last) : Math.abs(y.balance) - Math.abs(x.balance)))
  }, [accounts, contacts, txs, q, type, cat, cur, status, sort])

  const totals = useMemo(() => sideTotals(accounts, txs), [accounts, txs])
  const currencies = [...new Set(accounts.map((a) => a.currency))]
  const selectedId = params.get('account')
  const selected = accounts.find((a) => a.id === selectedId) ?? rows[0]?.a ?? null
  const select = (id: string) => {
    const next = new URLSearchParams(params)
    next.set('account', id)
    next.delete('filter')
    setParams(next, { replace: true })
  }
  // pin the first account shown, so the view doesn't jump when balances re-sort the list
  useEffect(() => {
    if (!selectedId && rows[0]) select(rows[0].a.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, rows])

  return (
    <div className="flex h-full min-h-0">
      <TopbarSlot>
        <span className="text-[13px] text-ink-2">{countOf(lang, accounts.length, ACCOUNT_FORMS)}</span>
        <Button size="sm" variant="ghost" icon={<CalendarRange className="size-4" />} onClick={() => setReportOpen(true)}>
          {m('periodReport')}
        </Button>
      </TopbarSlot>

      <section className="flex w-[350px] shrink-0 flex-col border-e border-rule-soft bg-paper 2xl:w-[400px]">
        <div className="grid shrink-0 gap-3 border-b border-rule-soft px-6 pb-5 pt-6 short:pt-5">
          <div className="flex gap-2">
            <label className="relative flex h-10 min-w-0 flex-1 items-center">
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
            <Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setNewOpen(true)}>
              {m('new')}
            </Button>
          </div>
          <Segmented
            value={type}
            onChange={setType}
            className="w-full"
            options={[
              { value: 'all', label: m('type.all') },
              { value: 'debtor', label: m('type.debtor') },
              { value: 'creditor', label: m('type.creditor') }
            ]}
          />
          <div className="grid grid-cols-3 gap-2">
            <select value={cat} onChange={(e) => setCat(e.target.value)} className="h-9 min-w-0 rounded-lg border border-rule bg-field px-2 text-[13px] outline-none focus:border-mada" aria-label={m('ac.category')}>
              <option value="">{m('allCats')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name)}
                </option>
              ))}
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value as Status)} className="h-9 min-w-0 rounded-lg border border-rule bg-field px-2 text-[13px] outline-none focus:border-mada" aria-label={m('st.all')}>
              {(['all', 'open', 'settled', 'excess', 'idle', 'limit'] as const).map((s) => (
                <option key={s} value={s}>
                  {m(`st.${s}`)}
                </option>
              ))}
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-9 min-w-0 rounded-lg border border-rule bg-field px-2 text-[13px] outline-none focus:border-mada" aria-label={m('sort.balance')}>
              {(['balance', 'recent', 'name'] as const).map((s) => (
                <option key={s} value={s}>
                  {m(`sort.${s}`)}
                </option>
              ))}
            </select>
          </div>
          {currencies.length > 1 && (
            <select value={cur} onChange={(e) => setCur(e.target.value as CurrencyCode | '')} className="h-9 rounded-lg border border-rule bg-field px-2 text-[13px] outline-none focus:border-mada" aria-label={m('ac.currency')}>
              <option value="">{m('allCur')}</option>
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {CURRENCY_NAMES[c][lang === 'ar' ? 0 : 1]}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* per-currency totals: never added across currencies */}
        <div className="grid shrink-0 gap-2 border-b border-rule-soft bg-paper px-6 py-4 text-xs">
          {totals.map(([c, v]) => (
            <div key={c} className="flex items-center justify-between gap-3">
              <span className="text-ink-2">
                {m('owedToUs')} <Money value={v.owedToUs} currency={c} className="font-semibold text-credit" />
              </span>
              <span className="text-ink-2">
                {m('weOwe')} <Money value={v.weOwe} currency={c} className="font-semibold text-owe" />
              </span>
            </div>
          ))}
        </div>

        <ul className="min-h-0 flex-1 overflow-y-auto">
          {rows.length === 0 && <li className="px-8 py-16 text-center text-sm text-ink-3">{m('none')}</li>}
          {rows.map((r) => {
            const on = selected?.id === r.a.id
            const pct = r.a.creditLimit ? Math.min(r.balance / r.a.creditLimit, 1.2) : null
            return (
              <li key={r.a.id}>
                <button
                  type="button"
                  onClick={() => select(r.a.id)}
                  aria-current={on}
                  className={cn('flex w-full items-start gap-3 border-b border-rule-soft px-6 py-4 text-start transition-colors', on ? 'bg-select' : 'hover:bg-paper-2/60')}
                >
                  <span className={cn('mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold', r.a.type === 'debtor' ? 'bg-credit-soft text-credit' : 'bg-owe-soft text-owe')}>{r.c.name.slice(0, 1)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <bdi className="truncate text-[13px] font-medium text-ink">{r.c.name}</bdi>
                      {r.balance === 0 ? (
                        <span className="shrink-0 text-xs text-ink-3">{m('settled')}</span>
                      ) : (
                        <Money value={r.balance} currency={r.a.currency} className={cn('shrink-0 text-[13px] font-semibold', balanceTextClass(r.a, r.balance))} />
                      )}
                    </span>
                    <span className="mt-1 flex items-center justify-between gap-2 text-2xs text-ink-3">
                      <span className="truncate">
                        {m(r.a.type === 'debtor' ? 'acc.debtor' : 'acc.creditor')}
                        {categories.find((c) => c.id === r.c.categoryId) ? ` · ${pick(categories.find((c) => c.id === r.c.categoryId)!.name)}` : ''}
                      </span>
                      <span className={cn('shrink-0', r.balance !== 0 && r.days >= 30 && 'text-warn')}>{r.days === 0 ? m('today') : fmtRelative(r.last, lang)}</span>
                    </span>
                    {pct !== null && (
                      <span className="mt-2 block h-1 overflow-hidden rounded-full bg-paper-2">
                        <span className={cn('block h-full rounded-full', pct >= 1 ? 'bg-owe' : pct >= 0.8 ? 'bg-warn' : 'bg-credit')} style={{ width: `${Math.max(Math.min(pct, 1), 0) * 100}%` }} />
                      </span>
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      {selected ? (
        <AccountDetail
          key={selected.id}
          account={selected}
          onSelect={select}
          onDeleted={() => {
            const next = new URLSearchParams(params)
            next.delete('account')
            setParams(next, { replace: true })
          }}
        />
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm text-ink-3">{m('pick')}</div>
      )}

      <AccountDialog open={newOpen} onClose={() => setNewOpen(false)} onCreated={(a) => select(a.id)} />
      <PeriodReportDialog open={reportOpen} onClose={() => setReportOpen(false)} />
    </div>
  )
}
