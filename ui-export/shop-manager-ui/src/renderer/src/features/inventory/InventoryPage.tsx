import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ClipboardList, Search, SlidersHorizontal, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { countOf, useMessages } from '@/lib/i18n/messages'
import { matches, normalizeArabic } from '@/lib/arabic'
import { fmtShortDate, fmtTime } from '@/lib/format'
import { fmtCount, fmtMoney, fmtWeight, parseFixed, type Halalas } from '@/lib/money'
import type { Product, StockMoveKind } from '@/data/types'
import { useDb } from '@/store/db'
import { mainOf, unitSymbol, useCatalog } from '@/store/catalog'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, NumberInput, TextInput, inputClass } from '@/components/ui/Input'
import { Money } from '@/components/ui/Money'
import { toast } from '@/components/ui/Toast'
import { TopbarSlot } from '@/components/shell/Topbar'
import { PRODUCT_FORMS } from '@/features/notifications/messages'
import { VM } from './messages'
import { movesFor } from './moves'

type Status = 'all' | 'low' | 'out'
const statusOf = (p: Product): 'out' | 'low' | 'ok' => (p.stock !== null && p.stock <= 0 ? 'out' : p.stock !== null && p.reorderAt !== undefined && p.stock <= p.reorderAt ? 'low' : 'ok')
const weighed = (p: Product) => p.units[0]?.saleType === 'weight'
const fmtQty = (p: Product, q: number) => (weighed(p) ? fmtWeight(q) : fmtCount(q))
/** stock value at cost: base-unit cost × quantity */
const valueOf = (p: Product): Halalas => Math.round(((p.stock ?? 0) * (p.units[0]?.cost ?? 0)) / 1000)

export function InventoryPage() {
  const { t, lang, pick } = useI18n()
  const m = useMessages(VM)
  const [params, setParams] = useSearchParams()
  const products = useCatalog((s) => s.products)
  const categories = useCatalog((s) => s.categories)
  const addStockMove = useDb((s) => s.addStockMove)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [status, setStatus] = useState<Status>(params.get('filter') === 'low' ? 'low' : 'all')
  const [counting, setCounting] = useState(false)
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [adjusting, setAdjusting] = useState<Product | null>(null)

  const tracked = products.filter((p) => p.active && p.stock !== null)
  const list = useMemo(() => {
    const nq = normalizeArabic(q)
    return tracked
      .filter((p) => !cat || mainOf(categories, p.categoryId)?.id === cat)
      .filter((p) => status === 'all' || (status === 'low' ? statusOf(p) !== 'ok' : statusOf(p) === 'out'))
      .filter((p) => !nq || matches(nq, p.name.ar, p.name.en) || p.units.some((u) => u.barcode?.includes(nq)) || p.plu === nq)
      .sort((a, b) => (statusOf(a) === statusOf(b) ? a.name.ar.localeCompare(b.name.ar, 'ar') : statusOf(a) === 'out' ? -1 : statusOf(b) === 'out' ? 1 : statusOf(a) === 'low' ? -1 : 1))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, categories, q, cat, status])

  const total = tracked.reduce((a, p) => a + valueOf(p), 0)
  const lowN = tracked.filter((p) => statusOf(p) === 'low').length
  const outN = tracked.filter((p) => statusOf(p) === 'out').length
  const selectedId = params.get('product')
  const selected = products.find((p) => p.id === selectedId) ?? list[0] ?? null
  const select = (id: string) => {
    const next = new URLSearchParams(params)
    next.set('product', id)
    setParams(next, { replace: true })
  }

  // stock count: differences between counted and recorded quantities
  const diffs = tracked
    .map((p) => {
      const c = counts[p.id]
      if (c === undefined || c === '') return null
      const counted = weighed(p) ? parseFixed(c, 3) : (parseFixed(c, 0) ?? 0) * 1000
      if (counted === null || counted === p.stock) return null
      return { p, delta: counted - (p.stock ?? 0) }
    })
    .filter((x): x is { p: Product; delta: number } => x !== null)
  const diffValue = diffs.reduce((a, d) => a + Math.round((d.delta * (d.p.units[0]?.cost ?? 0)) / 1000), 0)
  const saveCount = () => {
    if (!diffs.length) return toast(m('countNothing'), 'warn')
    for (const d of diffs) addStockMove({ productId: d.p.id, kind: 'count', qty: d.delta, reason: m('mv.count') })
    toast(m('countDone', { n: diffs.length }))
    setCounting(false)
    setCounts({})
  }

  return (
    <div className="flex h-full min-h-0">
      <TopbarSlot>
        <span className="text-[13px] text-ink-2">{countOf(lang, tracked.length, PRODUCT_FORMS)}</span>
      </TopbarSlot>

      <section className="flex min-w-0 flex-1 flex-col border-e border-rule-soft bg-paper">
        <div className="flex shrink-0 flex-wrap items-center gap-3 px-8 pb-5 pt-6 short:pb-4 short:pt-5">
          <label className="relative flex h-10 w-[240px] items-center">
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
          <select value={cat} onChange={(e) => setCat(e.target.value)} className="h-10 rounded-lg border border-rule bg-field px-3 text-sm outline-none focus:border-mada" aria-label={m('allCats')}>
            <option value="">{m('allCats')}</option>
            {categories
              .filter((c) => !c.parentId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {pick(c.name)}
                </option>
              ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value as Status)} className="h-10 rounded-lg border border-rule bg-field px-3 text-sm outline-none focus:border-mada" aria-label={m('col.status')}>
            <option value="all">{m('st.all')}</option>
            <option value="low">{m('st.low')}</option>
            <option value="out">{m('st.out')}</option>
          </select>
          <div className="flex-1" />
          {!counting && (
            <Button icon={<ClipboardList className="size-4" />} onClick={() => setCounting(true)}>
              {m('count')}
            </Button>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-b border-rule bg-paper px-5 py-2 text-xs">
          <span className="text-ink-2">
            {m('value')} <Money value={total} className="text-[13px] font-semibold text-ink" />
          </span>
          <span className="text-warn">{m('lowCount', { n: lowN })}</span>
          <span className="text-owe">{m('outCount', { n: outN })}</span>
          {counting && <span className="text-mada">{m('countHint')}</span>}
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[600px] border-separate border-spacing-0 text-[13px]">
            <thead className="sticky top-0 z-10 bg-paper text-xs text-ink-3">
              <tr>
                <th className="h-11 border-b border-rule pe-3 ps-8 text-start font-medium">{m('col.product')}</th>
                <th className="h-11 border-b border-rule px-3 text-end font-medium">{m('col.qty')}</th>
                {counting && <th className="h-11 border-b border-rule px-3 text-end font-medium">{m('col.counted')}</th>}
                <th className="h-11 border-b border-rule px-3 text-end font-medium">{m('col.reorder')}</th>
                <th className="h-11 border-b border-rule px-3 text-end font-medium">{m('col.value')}</th>
                <th className="h-11 border-b border-rule pe-8 ps-3 text-start font-medium">{m('col.status')}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => {
                const on = selected?.id === p.id
                const st = statusOf(p)
                const sym = pick(weighed(p) ? unitSymbol(p.units[0]) : p.units[0].name)
                return (
                  <tr key={p.id} onClick={() => select(p.id)} className={cn('cursor-pointer', on ? 'bg-select' : 'hover:bg-paper-2/60')}>
                    <td className="border-b border-rule-soft py-3 pe-3 ps-8">
                      <div className="font-medium text-ink">{pick(p.name)}</div>
                      <div className="text-2xs text-ink-3">{pick(mainOf(categories, p.categoryId)?.name ?? { ar: '—', en: '—' })}</div>
                    </td>
                    <td className="whitespace-nowrap border-b border-rule-soft px-3 py-3 text-end">
                      <span className={cn('num font-semibold', st === 'out' ? 'text-owe' : st === 'low' ? 'text-warn' : 'text-ink')}>{fmtQty(p, p.stock ?? 0)}</span> <span className="text-2xs text-ink-3">{sym}</span>
                    </td>
                    {counting && (
                      <td className="w-[130px] border-b border-rule-soft px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <NumberInput value={counts[p.id] ?? ''} onValueChange={(v) => setCounts((c) => ({ ...c, [p.id]: v }))} decimals={weighed(p) ? 3 : 0} placeholder={fmtQty(p, p.stock ?? 0)} className="h-8" aria-label={m('col.counted')} />
                      </td>
                    )}
                    <td className="num whitespace-nowrap border-b border-rule-soft px-3 py-3 text-end text-ink-2">{p.reorderAt !== undefined ? fmtQty(p, p.reorderAt) : '—'}</td>
                    <td className="whitespace-nowrap border-b border-rule-soft px-3 py-3 text-end">
                      <Money value={valueOf(p)} className="text-ink-2" />
                    </td>
                    <td className="border-b border-rule-soft py-3 pe-8 ps-3">
                      <Badge tone={st === 'out' ? 'owe' : st === 'low' ? 'warn' : 'neutral'}>{m(`st.${st}`)}</Badge>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {list.length === 0 && <p className="px-8 py-20 text-center text-sm text-ink-3">{m('none')}</p>}
          {products.some((p) => p.active && p.stock === null) && (
            <p className="px-5 py-3 text-xs text-ink-3">
              {m('untracked', { n: products.filter((p) => p.active && p.stock === null).length })} ·{' '}
              <Link to="/products" className="text-mada hover:underline">
                {t('nav.products')}
              </Link>
            </p>
          )}
        </div>

        {counting && (
          <div className="flex shrink-0 items-center gap-3 border-t border-rule bg-paper px-5 py-3">
            <span className="text-[13px] text-ink-2">{m('countChanged', { n: diffs.length, value: `${diffValue < 0 ? '−' : '+'}${fmtMoney(Math.abs(diffValue))} ${t('cur.SAR')}` })}</span>
            <div className="flex-1" />
            <Button
              onClick={() => {
                setCounting(false)
                setCounts({})
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={saveCount}>
              {m('countSave')}
            </Button>
          </div>
        )}
      </section>

      {selected && <ProductMoves product={selected} onAdjust={() => setAdjusting(selected)} />}
      <AdjustDialog product={adjusting} onClose={() => setAdjusting(null)} />
    </div>
  )
}

function ProductMoves({ product, onAdjust }: { product: Product; onAdjust: () => void }) {
  const { lang, pick } = useI18n()
  const m = useMessages(VM)
  const invoices = useDb((s) => s.invoices)
  const creditNotes = useDb((s) => s.creditNotes)
  const purchases = useDb((s) => s.purchases)
  const purchaseReturns = useDb((s) => s.purchaseReturns)
  const stockMoves = useDb((s) => s.stockMoves)
  const audit = useDb((s) => s.audit)
  const moves = useMemo(
    () => movesFor(product.id, { invoices, creditNotes, purchases, purchaseReturns, stockMoves, audit }, product.stock),
    [product, invoices, creditNotes, purchases, purchaseReturns, stockMoves, audit]
  )
  const sym = pick(weighed(product) ? unitSymbol(product.units[0]) : product.units[0].name)
  const st = statusOf(product)

  return (
    <aside className="flex w-[370px] shrink-0 flex-col bg-paper 2xl:w-[420px]">
      <div className="shrink-0 border-b border-rule-soft px-8 pb-6 pt-7">
        <h2 className="truncate text-xl font-semibold text-ink">{pick(product.name)}</h2>
        <div className="mt-5 flex items-end justify-between gap-4">
          <div>
            <div className="mb-1.5 text-xs text-ink-2">{m('current')}</div>
            <div className={cn('flex items-baseline gap-1.5', st === 'out' ? 'text-owe' : st === 'low' ? 'text-warn' : 'text-ink')}>
              <span className="num-hero text-[34px] font-bold leading-none">{fmtQty(product, product.stock ?? 0)}</span>
              <span className="text-sm">{sym}</span>
            </div>
            {product.reorderAt !== undefined && <div className="mt-2 text-xs text-ink-3">{m('reorderAt', { qty: `${fmtQty(product, product.reorderAt)} ${sym}` })}</div>}
          </div>
          <Button size="sm" icon={<SlidersHorizontal className="size-4" />} onClick={onAdjust}>
            {m('adjust')}
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-8 py-7 text-[13px]">
        <h3 className="mb-3 text-base font-semibold text-ink">{m('history')}</h3>
        {moves.length === 0 && <p className="py-10 text-center text-ink-3">{m('noHistory')}</p>}
        <ol className="grid">
          {moves.map((mv) => {
            const label = mv.ref ? m(`mv.${mv.kind}`, { no: mv.ref }) : m(`mv.${mv.kind}`)
            return (
              <li key={mv.id} className="flex items-start justify-between gap-3 border-b border-rule-soft py-3 last:border-b-0">
                <div className="min-w-0">
                  {mv.link ? (
                    <Link to={mv.link} className="font-medium text-mada hover:underline">
                      {label}
                    </Link>
                  ) : (
                    <span className="font-medium text-ink">{label}</span>
                  )}
                  <div className="text-2xs text-ink-3">
                    {fmtShortDate(mv.at, lang, 'g')} · {fmtTime(mv.at, lang)}
                    {mv.note && mv.kind !== 'count' ? ` · ${mv.note}` : ''}
                  </div>
                </div>
                <div className="shrink-0 text-end">
                  {mv.qty === null ? (
                    <span className="text-2xs text-ink-3" title={m('unknownQty')}>
                      ?
                    </span>
                  ) : (
                    <span className={cn('num font-semibold', mv.qty > 0 ? 'text-cash' : 'text-owe')}>
                      {mv.qty > 0 ? '+' : '−'}
                      {fmtQty(product, Math.abs(mv.qty))}
                    </span>
                  )}
                  {mv.after !== null && <div className="num text-2xs text-ink-3">{m('afterMove', { qty: fmtQty(product, mv.after) })}</div>}
                </div>
              </li>
            )
          })}
        </ol>
      </div>
    </aside>
  )
}

function AdjustDialog({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const { t, pick } = useI18n()
  const m = useMessages(VM)
  const addStockMove = useDb((s) => s.addStockMove)
  const [kind, setKind] = useState<StockMoveKind>('count')
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    setKind('count')
    setValue('')
    setNote('')
  }, [product])

  if (!product) return null
  const w = weighed(product)
  const sym = pick(w ? unitSymbol(product.units[0]) : product.units[0].name)
  const typed = w ? parseFixed(value, 3) : value ? (parseFixed(value, 0) ?? 0) * 1000 : null
  const current = product.stock ?? 0
  const delta = typed === null ? 0 : kind === 'count' ? typed - current : -typed
  const save = () => {
    if (!delta) return toast(m('adj.same'), 'warn')
    addStockMove({ productId: product.id, kind, qty: delta, reason: note.trim() || m(`mv.${kind}`) })
    toast(m('adj.done'))
    onClose()
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={m('adj.title', { name: pick(product.name) })}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={save}>
            {m('adj.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={m('adj.reason')} htmlFor="adj-kind">
          <select id="adj-kind" value={kind} onChange={(e) => setKind(e.target.value as StockMoveKind)} className={inputClass}>
            {(['count', 'damaged', 'expired', 'other'] as const).map((k) => (
              <option key={k} value={k}>
                {m(`mv.${k}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={kind === 'count' ? m('adj.counted') : m('adj.removed')} htmlFor="adj-qty">
          <NumberInput id="adj-qty" autoFocus value={value} onValueChange={setValue} decimals={w ? 3 : 0} suffix={sym} placeholder={kind === 'count' ? fmtQty(product, current) : '0'} />
        </Field>
        <Field label={m('adj.note')} htmlFor="adj-note">
          <TextInput id="adj-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={100} />
        </Field>
        <div className="grid gap-2.5 border-y border-rule-soft py-4 text-sm">
          <div className="flex justify-between">
            <span className="text-ink-2">{m('adj.diff')}</span>
            <span className={cn('num font-semibold', delta > 0 ? 'text-cash' : delta < 0 ? 'text-owe' : 'text-ink-3')}>
              {delta > 0 ? '+' : delta < 0 ? '−' : ''}
              {fmtQty(product, Math.abs(delta))} {sym}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-2">{m('adj.after')}</span>
            <span className="num font-semibold text-ink">
              {fmtQty(product, current + delta)} {sym}
            </span>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
