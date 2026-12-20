import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Ban, BookOpenText, PackagePlus, Search, Undo2, Wallet, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { matches, normalizeArabic } from '@/lib/arabic'
import { fmtLongDate, fmtShortDate, fmtTime } from '@/lib/format'
import { fmtCount, fmtMoney, fmtWeight } from '@/lib/money'
import type { Purchase, PurchaseLine, PurchaseReturn } from '@/data/types'
import { accountBalance, anyAccount, useDb } from '@/store/db'
import { useCatalog, unitSymbol } from '@/store/catalog'
import { useSettings } from '@/store/settings'
import { errorText } from '@/lib/bridge'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Money } from '@/components/ui/Money'
import { Segmented } from '@/components/ui/Segmented'
import { toast } from '@/components/ui/Toast'
import { TopbarSlot } from '@/components/shell/Topbar'
import { TxDialog } from '@/features/accounts/dialogs'
import { ReasonField } from '@/features/invoices/shared'
import { UM } from './messages'
import { PurchaseEditor, type EditorMode } from './PurchaseEditor'

type Range = 'month' | '30' | 'all'
type Status = 'all' | 'credit' | 'paid' | 'returns' | 'cancelled'
type Doc = { kind: 'purchase'; d: Purchase } | { kind: 'return'; d: PurchaseReturn }
const METHOD_KEY = { cash: 'pay.cash', mada: 'pay.madaShort', transfer: 'pay.transfer' } as const

function inRange(at: string, r: Range) {
  if (r === 'all') return true
  const d = new Date()
  const from = r === 'month' ? new Date(d.getFullYear(), d.getMonth(), 1) : new Date(d.getTime() - 30 * 86_400_000)
  return new Date(at).getTime() >= from.getTime()
}

/** Supplier invoices and returns: purchases bring stock in, returns send it back and come off the supplier balance. */
export function PurchasesPage() {
  const { t, lang } = useI18n()
  const m = useMessages(UM)
  const [params, setParams] = useSearchParams()
  const purchases = useDb((s) => s.purchases)
  const returns = useDb((s) => s.purchaseReturns)
  const accounts = useDb((s) => s.accounts)
  const contacts = useDb((s) => s.contacts)
  const [q, setQ] = useState('')
  const [range, setRange] = useState<Range>('all')
  const [supplier, setSupplier] = useState('')
  const [status, setStatus] = useState<Status>('all')
  const [editor, setEditor] = useState<EditorMode | null>(null)

  const nameOf = (accountId: string) => {
    const a = anyAccount(accountId)
    return contacts.find((c) => c.id === a?.contactId)?.name ?? '—'
  }

  const docs: Doc[] = useMemo(() => [...purchases.map((d) => ({ kind: 'purchase' as const, d })), ...returns.map((d) => ({ kind: 'return' as const, d }))], [purchases, returns])
  const list = useMemo(() => {
    const nq = normalizeArabic(q)
    return docs
      .filter(({ d }) => inRange(d.date, range))
      .filter(({ d }) => !supplier || d.supplierAccountId === supplier)
      .filter((x) => {
        if (status === 'returns') return x.kind === 'return'
        if (x.kind === 'return') return status === 'all'
        const p = x.d
        if (status === 'credit') return p.credit > 0 && p.status !== 'cancelled'
        if (status === 'paid') return p.credit === 0 && p.status !== 'cancelled'
        if (status === 'cancelled') return p.status === 'cancelled'
        return true
      })
      .filter((x) => !nq || x.d.number.toLowerCase().includes(nq) || (x.kind === 'purchase' && (x.d.supplierRef ?? '').toLowerCase().includes(nq)) || matches(nq, nameOf(x.d.supplierAccountId)))
      .sort((a, b) => b.d.date.localeCompare(a.d.date))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, q, range, supplier, status, contacts])

  const selectedNo = params.get('no')
  const selected = docs.find((x) => x.d.number === selectedNo) ?? list[0] ?? null
  const select = (number: string) => {
    const next = new URLSearchParams(params)
    next.set('no', number)
    setParams(next, { replace: true })
  }
  const sarTotal = list.reduce((a, x) => (x.d.currency !== 'SAR' ? a : x.kind === 'return' ? a - x.d.total : x.d.status === 'cancelled' ? a : a + x.d.total), 0)

  return (
    <div className="flex h-full min-h-0">
      <TopbarSlot>
        <span className="text-[13px] text-ink-2">
          <span className="num">{list.length}</span> · <Money value={sarTotal} />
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
          <Segmented value={range} onChange={setRange} options={(['month', '30', 'all'] as const).map((r) => ({ value: r, label: m(`range.${r}`) }))} />
          <select value={supplier} onChange={(e) => setSupplier(e.target.value)} className="h-10 max-w-[180px] rounded-lg border border-rule bg-field px-3 text-sm outline-none focus:border-mada" aria-label={m('col.supplier')}>
            <option value="">{m('allSuppliers')}</option>
            {accounts
              .filter((a) => a.type === 'creditor')
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {contacts.find((c) => c.id === a.contactId)?.name}
                </option>
              ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value as Status)} className="h-10 rounded-lg border border-rule bg-field px-3 text-sm outline-none focus:border-mada" aria-label={m('col.status')}>
            {(['all', 'credit', 'paid', 'returns', 'cancelled'] as const).map((s) => (
              <option key={s} value={s}>
                {m(`st.${s}`)}
              </option>
            ))}
          </select>
          <div className="flex-1" />
          <Button size="sm" variant="primary" icon={<PackagePlus className="size-4" />} onClick={() => setEditor('purchase')} className="h-9">
            {m('buy')}
          </Button>
          <Button size="sm" icon={<Undo2 className="size-4" />} onClick={() => setEditor('return')} className="h-9">
            {m('return')}
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[600px] border-separate border-spacing-0 text-[13px]">
            <thead className="sticky top-0 z-10 bg-paper text-xs text-ink-3">
              <tr>
                {(['col.no', 'col.date', 'col.supplier', 'col.total', 'col.paid', 'col.credit'] as const).map((k, i) => (
                  <th key={k} className={cn('h-9 whitespace-nowrap border-b border-rule px-3 font-medium first:ps-5 last:pe-5', i >= 3 ? 'text-end' : 'text-start')}>
                    {m(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((x) => {
                const on = selected?.d.id === x.d.id
                const isRet = x.kind === 'return'
                const off = x.kind === 'purchase' && x.d.status === 'cancelled'
                const paidSum = x.kind === 'purchase' ? x.d.paid.reduce((a, p) => a + p.amount, 0) : 0
                return (
                  <tr key={x.d.id} onClick={() => select(x.d.number)} className={cn('cursor-pointer', on ? 'bg-select' : 'hover:bg-paper-2/60', off && 'text-ink-3')}>
                    <td className="border-b border-rule-soft py-3.5 pe-3 ps-8">
                      <div className="num whitespace-nowrap font-semibold text-ink">{x.d.number}</div>
                      {off && (
                        <Badge tone="owe" className="mt-0.5 h-5 px-2 text-2xs">
                          {m('cancelled')}
                        </Badge>
                      )}
                      {isRet && (
                        <Badge tone="warn" className="mt-0.5 h-5 px-2 text-2xs">
                          {m('return')}
                        </Badge>
                      )}
                    </td>
                    <td className="whitespace-nowrap border-b border-rule-soft px-3 py-3.5 text-ink-2">{fmtShortDate(x.d.date, lang, 'g')}</td>
                    <td className="max-w-[200px] border-b border-rule-soft px-3 py-3.5">
                      <bdi className="block truncate text-ink">{nameOf(x.d.supplierAccountId)}</bdi>
                      <span className="num block truncate text-2xs text-ink-3">
                        {x.kind === 'purchase' ? x.d.supplierRef ?? '—' : x.d.purchaseNumber ?? '—'} · {x.d.lines.length}
                      </span>
                    </td>
                    <td className={cn('whitespace-nowrap border-b border-rule-soft px-3 py-3.5 text-end', off && 'line-through')}>
                      <Money value={isRet ? -x.d.total : x.d.total} currency={x.d.currency} className="font-semibold text-ink" />
                    </td>
                    <td className="whitespace-nowrap border-b border-rule-soft px-3 py-3.5 text-end">{paidSum ? <Money value={paidSum} currency={x.d.currency} className="text-cash" /> : <span className="text-ink-3">—</span>}</td>
                    <td className="whitespace-nowrap border-b border-rule-soft py-3.5 pe-8 ps-3 text-end">
                      {isRet ? (
                        <Money value={-x.d.total} currency={x.d.currency} className="font-medium text-cash" />
                      ) : x.d.credit ? (
                        <Money value={x.d.credit} currency={x.d.currency} className="font-medium text-owe" />
                      ) : (
                        <span className="text-ink-3">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {list.length === 0 && (
            <div className="px-8 py-20 text-center">
              <div className="text-[15px] font-medium text-ink">{m('none')}</div>
              <div className="mt-1 text-sm text-ink-3">{m('noneHint')}</div>
            </div>
          )}
        </div>
      </section>

      {selected?.kind === 'purchase' && <PurchaseDetail key={selected.d.id} p={selected.d} supplierName={nameOf(selected.d.supplierAccountId)} />}
      {selected?.kind === 'return' && <ReturnDetail key={selected.d.id} r={selected.d} supplierName={nameOf(selected.d.supplierAccountId)} />}

      <PurchaseEditor
        mode={editor}
        onClose={() => setEditor(null)}
        onSaved={(number) => {
          setEditor(null)
          select(number)
        }}
      />
    </div>
  )
}

/** Supplier box shared by both documents: current balance and the way to the statement. */
function SupplierBox({ accountId, currency, name }: { accountId: string; currency: Purchase['currency']; name: string }) {
  const m = useMessages(UM)
  const txs = useDb((s) => s.transactions)
  const account = anyAccount(accountId)
  const balance = account ? accountBalance(account, txs) : 0
  return (
    <div className="mt-5 flex items-center justify-between gap-4 border-s-4 border-rule-strong px-4 py-2.5">
      <div className="min-w-0">
        <bdi className="block truncate text-sm font-semibold text-ink">{name}</bdi>
        <span className="text-xs text-ink-2">
          {m('supplierBalance')} <Money value={balance} currency={currency} className={cn('font-semibold', balance < 0 ? 'text-cash' : 'text-owe')} />
        </span>
      </div>
      {account && !account.deletedAt && (
        <Link to={`/accounts?account=${account.id}`} className="inline-flex shrink-0 items-center gap-1.5 rounded-md py-1 text-[13px] font-medium text-mada hover:underline">
          <BookOpenText className="size-4" />
          {m('openAccount')}
        </Link>
      )}
    </div>
  )
}

function Lines({ lines, currency, title, out }: { lines: PurchaseLine[]; currency: Purchase['currency']; title: string; out?: boolean }) {
  const { pick } = useI18n()
  const m = useMessages(UM)
  const products = useCatalog((s) => s.products)
  return (
    <>
      <h3 className="mb-3 text-base font-semibold text-ink">{title}</h3>
      <ul className="grid">
        {lines.map((l, i) => {
          const prod = products.find((x) => x.id === l.productId)
          const base = prod?.units[0]
          const baseName = base ? pick(base.saleType === 'weight' ? unitSymbol(base) : base.name) : ''
          const q = l.saleType === 'weight' ? fmtWeight(l.qty) : fmtCount(l.qty)
          const stock = l.stockQty ? String(l.stockQty / 1000) : ''
          return (
            <li key={i} className="border-b border-rule-soft py-3 last:border-b-0">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate font-medium text-ink">{pick(l.name)}</span>
                <Money value={l.gross} currency={currency} className="font-semibold text-ink" />
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-3 text-xs text-ink-2">
                <span>
                  <span className="num">{q}</span> {pick(l.unitName)} × <span className="num">{fmtMoney(l.cost)}</span>
                </span>
                {l.stockQty ? (
                  <span className={out ? 'text-owe' : 'text-cash'}>{out ? m('ret.stockOut', { qty: stock, unit: baseName }) : m('stockIn', { qty: stock, unit: baseName })}</span>
                ) : (
                  <span className="text-ink-3">{m('stockUnknown')}</span>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}

function PurchaseDetail({ p, supplierName }: { p: Purchase; supplierName: string }) {
  const { t, lang } = useI18n()
  const m = useMessages(UM)
  const dateMode = useSettings((s) => s.dateMode)
  const cancelPurchase = useDb((s) => s.cancelPurchase)
  const [paying, setPaying] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const account = anyAccount(p.supplierAccountId)
  const live = account && !account.deletedAt
  const off = p.status === 'cancelled'

  return (
    <aside className="flex w-[370px] shrink-0 flex-col bg-paper 2xl:w-[440px]">
      <div className="shrink-0 border-b border-rule-soft px-8 pb-6 pt-7">
        <div className="flex items-center gap-2">
          <h2 className="text-xl font-semibold text-ink">{m('purchase', { no: p.number })}</h2>
          {off ? <Badge tone="owe">{m('cancelled')}</Badge> : <Badge tone="neutral">{m('received')}</Badge>}
        </div>
        <p className="mt-0.5 text-xs text-ink-2">
          {fmtLongDate(p.date, lang, dateMode)} · {fmtTime(p.date, lang)}
          {p.supplierRef && (
            <>
              {' '}
              · {m('supplierRef')} <span className="num">{p.supplierRef}</span>
            </>
          )}
        </p>
        <SupplierBox accountId={p.supplierAccountId} currency={p.currency} name={supplierName} />
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button size="sm" variant="cash" icon={<Wallet className="size-4" />} disabled={!live} onClick={() => setPaying(true)}>
            {m('payNow')}
          </Button>
          <Button size="sm" variant="danger" icon={<Ban className="size-4" />} disabled={off} onClick={() => setCancelling(true)}>
            {m('cancel')}
          </Button>
        </div>
        {off && p.cancelReason && <p className="mt-3 text-xs text-owe">{m('cancelledBecause', { reason: p.cancelReason })}</p>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-8 py-7 text-[13px]">
        <Lines lines={p.lines} currency={p.currency} title={m('lines')} />
        <dl className="mt-6 grid gap-3 border-y border-rule-soft py-5">
          <Row k={m('net')} v={<Money value={p.net} currency={p.currency} />} />
          <Row k={m('vat')} v={<Money value={p.tax} currency={p.currency} />} />
          <Row k={<span className="font-semibold text-ink">{m('total')}</span>} v={<Money value={p.total} currency={p.currency} className="text-[15px] font-semibold text-ink" />} />
          <div className="my-1 border-t border-rule-soft" />
          {p.paid.map((x) => (
            <Row key={x.method} k={`${m('paidNow')} · ${t(METHOD_KEY[x.method])}`} v={<Money value={x.amount} currency={p.currency} className="text-cash" />} />
          ))}
          <Row k={m('onAccount')} v={<Money value={p.credit} currency={p.currency} className={cn('font-semibold', p.credit ? 'text-owe' : 'text-ink-3')} />} />
          <p className="mt-2 text-2xs leading-relaxed text-ink-3">{m('onAccountHint')}</p>
        </dl>
        {p.note && <p className="mt-5 border-s-4 border-rule-strong px-4 py-2.5 text-ink-2">{p.note}</p>}
      </div>

      {paying && account && <TxDialog account={account} kind="payment" onClose={() => setPaying(false)} />}
      <Dialog
        open={cancelling}
        onOpenChange={(o) => !o && setCancelling(false)}
        title={m('cancelTitle', { no: p.number })}
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => setCancelling(false)}>{t('common.back')}</Button>
            <Button
              variant="danger"
              onClick={() => {
                if (!reason.trim()) {
                  setShowErrors(true)
                  return toast(m('cancelNeed'), 'warn')
                }
                cancelPurchase(p.id, reason.trim())
                  .then(() => {
                    toast(m('cancelDone', { no: p.number }))
                    setCancelling(false)
                  })
                  .catch((e) => toast(errorText(e), 'warn'))
              }}
            >
              {m('cancel')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <p className="border-s-4 border-owe-line bg-owe-soft px-4 py-3 text-[13px] leading-relaxed text-ink">{m('cancelBody')}</p>
          <ReasonField label={m('cancelReason')} value={reason} onChange={setReason} placeholder={m('cancelPh')} invalid={showErrors && !reason.trim()} examples={[m('cancelR1'), m('cancelR2'), m('cancelR3')]} />
        </div>
      </Dialog>
    </aside>
  )
}

function ReturnDetail({ r, supplierName }: { r: PurchaseReturn; supplierName: string }) {
  const { t, lang } = useI18n()
  const m = useMessages(UM)
  const dateMode = useSettings((s) => s.dateMode)
  return (
    <aside className="flex w-[370px] shrink-0 flex-col bg-paper 2xl:w-[440px]">
      <div className="shrink-0 border-b border-rule-soft px-8 pb-6 pt-7">
        <div className="flex items-center gap-2">
          <h2 className="text-xl font-semibold text-ink">{m('ret.doc', { no: r.number })}</h2>
          <Badge tone="warn">{m('return')}</Badge>
        </div>
        <p className="mt-0.5 text-xs text-ink-2">
          {fmtLongDate(r.date, lang, dateMode)} · {fmtTime(r.date, lang)}
          {r.purchaseNumber && (
            <>
              {' '}
              ·{' '}
              <Link to={`/purchases?no=${r.purchaseNumber}`} replace className="text-mada hover:underline">
                {m('ret.linked', { no: r.purchaseNumber })}
              </Link>
            </>
          )}
        </p>
        <SupplierBox accountId={r.supplierAccountId} currency={r.currency} name={supplierName} />
        <p className="mt-3 text-xs text-ink-2">
          {m('ret.reason')}: <span className="text-ink">{r.reason}</span>
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-8 py-7 text-[13px]">
        <Lines lines={r.lines} currency={r.currency} title={m('ret.items')} out />
        <dl className="mt-6 grid gap-3 border-y border-rule-soft py-5">
          <Row k={m('net')} v={<Money value={r.net} currency={r.currency} />} />
          <Row k={m('vat')} v={<Money value={r.tax} currency={r.currency} />} />
          <Row k={<span className="font-semibold text-ink">{m('total')}</span>} v={<Money value={r.total} currency={r.currency} className="text-[15px] font-semibold text-ink" />} />
          <p className="mt-1 text-xs font-medium text-cash">{m('ret.deducted', { amount: `${fmtMoney(r.total)} ${t(`cur.${r.currency}` as 'cur.SAR')}` })}</p>
        </dl>
      </div>
    </aside>
  )
}

function Row({ k, v }: { k: ReactNode; v: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-ink-2">{k}</dt>
      <dd>{v}</dd>
    </div>
  )
}
