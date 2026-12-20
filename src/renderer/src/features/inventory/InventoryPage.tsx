import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ClipboardList, Play, Printer, Search, SlidersHorizontal, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { countOf, useMessages } from '@/lib/i18n/messages'
import { matches, normalizeArabic } from '@/lib/arabic'
import { fmtShortDate, fmtTime } from '@/lib/format'
import { fmtCount, fmtMoney, fmtWeight, parseFixed, type Halalas } from '@/lib/money'
import type { Product, StockMoveKind } from '@/data/types'
import type { StockUnitRef } from '../../../../shared/api'
import { useDb } from '@/store/db'
import { mainOf, unitSymbol, useCatalog } from '@/store/catalog'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, NumberInput, TextInput, inputClass } from '@/components/ui/Input'
import { Money } from '@/components/ui/Money'
import { toast } from '@/components/ui/Toast'
import { ExportMenu } from '@/components/ui/ExportMenu'
import { errorText } from '@/lib/bridge'
import { useCan } from '@/store/session'
import { TopbarSlot } from '@/components/shell/Topbar'
import { PRODUCT_FORMS } from '@/features/notifications/messages'
import { VM } from './messages'
import { useProductMoves } from './moves'
import { LabelPrintDialog } from './LabelPrintDialog'
import { ExpiryCell, ExpiryDialog, ExpiryPanel, expiryOf, leftText } from './expiry'

type Status = 'all' | 'low' | 'out' | 'none' | 'soon' | 'expired'
type State = 'out' | 'low' | 'ok' | 'none'
/** «none»: the product sells without counting its stock («غير متتبع») */
const statusOf = (p: Product): State => (p.stock === null ? 'none' : p.stock <= 0 ? 'out' : p.reorderAt !== undefined && p.stock <= p.reorderAt ? 'low' : 'ok')
/** what needs attention first: expired, then expiring soon (owner, 2026-11-28), then out of stock, low, the rest, untracked last */
const RANK: Record<State, number> = { out: 2, low: 3, ok: 4, none: 5 }
const rankOf = (p: Product) => {
  const ex = expiryOf(p)?.state
  return ex === 'expired' ? 0 : ex === 'soon' ? 1 : RANK[statusOf(p)]
}
const FILTERS: Status[] = ['all', 'low', 'out', 'none', 'soon', 'expired']
const weighed = (p: Product) => p.units[0]?.saleType === 'weight'
/** a quantity in a unit; a counted unit shows its fraction too (a carton made the base unit, sold by the piece) */
const fmtIn = (u: StockUnitRef, q: number) => (u.saleType === 'weight' ? fmtWeight(q) : q % 1000 === 0 ? fmtCount(q) : fmtWeight(q).replace(/0+$/, ''))
const fmtQty = (p: Product, q: number) => fmtIn(p.units[0], q)
/** «10 حبة», but «10 × 100 جرام» when the unit's own name starts with a number */
const withUnit = (n: string, unit: string) => (/^\d/.test(unit) ? `${n} × ${unit}` : `${n} ${unit}`)
/** stock value at cost: base-unit cost × quantity */
const valueOf = (p: Product): Halalas => Math.round(((p.stock ?? 0) * (p.units[0]?.cost ?? 0)) / 1000)

export function InventoryPage() {
  const { t, lang, pick } = useI18n()
  const m = useMessages(VM)
  const [params, setParams] = useSearchParams()
  const products = useCatalog((s) => s.products)
  const categories = useCatalog((s) => s.categories)
  const adjustStock = useDb((s) => s.adjustStock)
  const saving = useRef(false)
  const seesCost = useCan('cost')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  // a notice opens the page filtered: ?filter=low, soon or expired
  const [status, setStatus] = useState<Status>(() => FILTERS.find((f) => f === params.get('filter')) ?? 'all')
  const [counting, setCounting] = useState(false)
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [adjusting, setAdjusting] = useState<Product | null>(null)
  const [printFor, setPrintFor] = useState<{ product: Product; unitId?: string } | null>(null)
  const [expiring, setExpiring] = useState<Product | null>(null)
  const [adjustKind, setAdjustKind] = useState<StockMoveKind>('count')

  // every product on sale shows, the untracked ones too (owner, 2026-11-28); only tracked ones have a value and a status
  const listed = products.filter((p) => p.active)
  const tracked = listed.filter((p) => p.stock !== null)
  const list = useMemo(() => {
    const nq = normalizeArabic(q)
    return listed
      .filter((p) => !cat || mainOf(categories, p.categoryId)?.id === cat)
      .filter((p) => {
        const st = statusOf(p)
        if (status === 'soon' || status === 'expired') return expiryOf(p)?.state === status
        return status === 'all' || (status === 'low' ? st === 'low' || st === 'out' : st === status)
      })
      .filter((p) => !nq || matches(nq, p.name.ar, p.name.en) || p.units.some((u) => u.barcode?.includes(nq)) || p.plu === nq)
      .sort((a, b) => rankOf(a) - rankOf(b) || a.name.ar.localeCompare(b.name.ar, 'ar'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, categories, q, cat, status])

  const total = tracked.reduce((a, p) => a + valueOf(p), 0)
  const lowN = tracked.filter((p) => statusOf(p) === 'low').length
  const outN = tracked.filter((p) => statusOf(p) === 'out').length
  const noneN = listed.length - tracked.length
  const soonN = listed.filter((p) => expiryOf(p)?.state === 'soon').length
  const expiredN = listed.filter((p) => expiryOf(p)?.state === 'expired').length
  const selectedId = params.get('product')
  const selected = products.find((p) => p.id === selectedId) ?? list[0] ?? null
  const select = (id: string) => {
    const next = new URLSearchParams(params)
    next.set('product', id)
    setParams(next, { replace: true })
  }

  // «طباعة الباركود» from the till's right-click menu opens this page as /inventory?product=…&print=<unit>
  const printParam = params.get('print')
  useEffect(() => {
    if (!printParam) return
    const p = products.find((x) => x.id === params.get('product'))
    if (p) setPrintFor({ product: p, unitId: printParam })
    const next = new URLSearchParams(params)
    next.delete('print')
    setParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printParam])
  // the product asked for in the address is scrolled into view
  useEffect(() => {
    if (selectedId) document.querySelector(`[data-product="${CSS.escape(selectedId)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selectedId])

  // stock count: differences between counted and recorded quantities; an untracked product starts from what was counted
  const diffs = listed
    .map((p) => {
      const c = counts[p.id]
      if (c === undefined || c === '') return null
      const counted = weighed(p) ? parseFixed(c, 3) : (parseFixed(c, 0) ?? 0) * 1000
      if (counted === null) return null
      if (p.stock === null) return { p, delta: counted, start: true }
      if (counted === p.stock) return null
      return { p, delta: counted - p.stock, start: false }
    })
    .filter((x): x is { p: Product; delta: number; start: boolean } => x !== null)
  const diffValue = diffs.reduce((a, d) => a + Math.round((d.delta * (d.p.units[0]?.cost ?? 0)) / 1000), 0)
  const saveCount = async () => {
    if (!diffs.length) return toast(m('countNothing'), 'warn')
    if (saving.current) return
    saving.current = true
    try {
      // the whole count is saved in one step: all its differences, or none
      await adjustStock(diffs.map((d) => ({ productId: d.p.id, kind: 'count' as const, qty: d.delta, reason: m(d.start ? 'mv.start' : 'mv.count') })))
      toast(m('countDone', { n: diffs.length }))
      setCounting(false)
      setCounts({})
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      saving.current = false
    }
  }

  return (
    <div className="flex h-full min-h-0">
      <TopbarSlot>
        <span className="text-[13px] text-ink-2">{countOf(lang, listed.length, PRODUCT_FORMS)}</span>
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
            <option value="none">{m('st.none')}</option>
            <option value="soon">{m('st.soon')}</option>
            <option value="expired">{m('st.expired')}</option>
          </select>
          <div className="flex-1" />
          <ExportMenu
            table={() => ({
              title: t('nav.inventory'),
              subtitle: fmtShortDate(new Date().toISOString(), lang, 'g'),
              columns: [{ label: m('col.product') }, { label: m('allCats') }, { label: m('col.qty') }, { label: m('col.reorder') }, { label: m('col.expiry') }, ...(seesCost ? [{ label: m('col.value'), money: true }] : []), { label: m('col.status') }],
              rows: list.map((p) => [
                pick(p.name),
                pick(mainOf(categories, p.categoryId)?.name ?? { ar: '', en: '' }),
                p.stock === null ? null : p.stock / 1000,
                p.reorderAt !== undefined ? p.reorderAt / 1000 : null,
                // the expiry date in words for the file: the date, then what is left
                p.expiresOn ? `${fmtShortDate(p.expiresOn + 'T12:00:00', lang, 'g')} · ${leftText(m, lang, expiryOf(p)!.left)}` : '',
                ...(seesCost ? [p.stock === null ? null : valueOf(p) / 100] : []),
                m(`st.${statusOf(p)}`)
              ]),
              footer: seesCost ? [m('value'), null, null, null, null, list.reduce((a, p) => a + valueOf(p), 0) / 100, null] : undefined
            })}
          />
          {!counting && (
            <Button icon={<ClipboardList className="size-4" />} onClick={() => setCounting(true)}>
              {m('count')}
            </Button>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-b border-rule bg-paper px-5 py-2 text-xs">
          {seesCost && (
            <span className="text-ink-2">
              {m('value')} <Money value={total} className="text-[13px] font-semibold text-ink" />
            </span>
          )}
          <span className="text-warn">{m('lowCount', { n: lowN })}</span>
          <span className="text-owe">{m('outCount', { n: outN })}</span>
          {noneN > 0 && (
            <span className="text-ink-3">
              {m('st.none')} <span className="num">{noneN}</span>
            </span>
          )}
          {soonN > 0 && <span className="font-medium text-warn">{m('soonCount', { n: soonN })}</span>}
          {expiredN > 0 && <span className="font-medium text-owe">{m('expiredCount', { n: expiredN })}</span>}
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
                <th className="h-11 border-b border-rule px-3 text-start font-medium">{m('col.expiry')}</th>
                {seesCost && <th className="h-11 border-b border-rule px-3 text-end font-medium">{m('col.value')}</th>}
                <th className="h-11 border-b border-rule pe-8 ps-3 text-start font-medium">{m('col.status')}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => {
                const on = selected?.id === p.id
                const st = statusOf(p)
                const sym = pick(weighed(p) ? unitSymbol(p.units[0]) : p.units[0].name)
                return (
                  <tr key={p.id} data-product={p.id} onClick={() => select(p.id)} className={cn('cursor-pointer', on ? 'bg-select' : 'hover:bg-paper-2/60')}>
                    <td className="border-b border-rule-soft py-3 pe-3 ps-8">
                      <div className="font-medium text-ink">{pick(p.name)}</div>
                      <div className="text-2xs text-ink-3">{pick(mainOf(categories, p.categoryId)?.name ?? { ar: '—', en: '—' })}</div>
                    </td>
                    <td className="whitespace-nowrap border-b border-rule-soft px-3 py-3 text-end">
                      {st === 'none' ? (
                        <span className="text-xs text-ink-3">{m('notTracked')}</span>
                      ) : (
                        <>
                          <span className={cn('num font-semibold', st === 'out' ? 'text-owe' : st === 'low' ? 'text-warn' : 'text-ink')}>{fmtQty(p, p.stock ?? 0)}</span> <span className="text-2xs text-ink-3">{sym}</span>
                        </>
                      )}
                    </td>
                    {counting && (
                      <td className="w-[130px] border-b border-rule-soft px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <NumberInput value={counts[p.id] ?? ''} onValueChange={(v) => setCounts((c) => ({ ...c, [p.id]: v }))} decimals={weighed(p) ? 3 : 0} placeholder={st === 'none' ? '—' : fmtQty(p, p.stock ?? 0)} className="h-8" aria-label={m('col.counted')} />
                      </td>
                    )}
                    <td className="num whitespace-nowrap border-b border-rule-soft px-3 py-3 text-end text-ink-2">{p.reorderAt !== undefined ? fmtQty(p, p.reorderAt) : '—'}</td>
                    <td className="border-b border-rule-soft px-3 py-2.5">
                      <ExpiryCell product={p} />
                    </td>
                    {seesCost && (
                      <td className="whitespace-nowrap border-b border-rule-soft px-3 py-3 text-end">{st === 'none' ? <span className="text-ink-3">—</span> : <Money value={valueOf(p)} className="text-ink-2" />}</td>
                    )}
                    <td className="border-b border-rule-soft py-2.5 pe-6 ps-3">
                      {/* the status, and beside it this product's barcode labels (owner, 2026-11-28) */}
                      <div className="flex items-center justify-between gap-3">
                        <Badge tone={st === 'out' ? 'owe' : st === 'low' ? 'warn' : 'neutral'}>{m(`st.${st}`)}</Badge>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setPrintFor({ product: p })
                          }}
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-rule bg-field px-2.5 text-xs font-medium text-ink-2 hover:border-rule-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mada-line"
                          title={m('printTitle')}
                          aria-label={`${m('printTitle')}: ${pick(p.name)}`}
                        >
                          <Printer className="size-3.5" />
                          {m('print')}
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {list.length === 0 && <p className="px-8 py-20 text-center text-sm text-ink-3">{m('none')}</p>}
        </div>

        {counting && (
          <div className="flex shrink-0 items-center gap-3 border-t border-rule bg-paper px-5 py-3">
            <span className="text-[13px] text-ink-2">{seesCost ? m('countChanged', { n: diffs.length, value: `${diffValue < 0 ? '−' : '+'}${fmtMoney(Math.abs(diffValue))} ${t('cur.SAR')}` }) : m('countChangedN', { n: diffs.length })}</span>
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

      {selected && (
        <ProductMoves
          product={selected}
          onAdjust={() => {
            setAdjustKind('count')
            setAdjusting(selected)
          }}
          onExpiry={() => setExpiring(selected)}
          // expired stock thrown away: the adjustment opens on «منتهي الصلاحية»
          onRecordExpired={
            selected.stock !== null
              ? () => {
                  setAdjustKind('expired')
                  setAdjusting(selected)
                }
              : undefined
          }
        />
      )}
      <AdjustDialog product={adjusting} initialKind={adjustKind} onClose={() => setAdjusting(null)} />
      <LabelPrintDialog product={printFor?.product ?? null} unitId={printFor?.unitId} onClose={() => setPrintFor(null)} />
      <ExpiryDialog product={expiring} onClose={() => setExpiring(null)} />
    </div>
  )
}

function ProductMoves({ product, onAdjust, onExpiry, onRecordExpired }: { product: Product; onAdjust: () => void; onExpiry: () => void; onRecordExpired?: () => void }) {
  const { lang, pick } = useI18n()
  const m = useMessages(VM)
  const moves = useProductMoves(product)
  const sym = pick(weighed(product) ? unitSymbol(product.units[0]) : product.units[0].name)
  const st = statusOf(product)
  const countDefault = m('mv.count')

  return (
    <aside className="flex w-[370px] shrink-0 flex-col bg-paper 2xl:w-[420px]">
      <div className="shrink-0 border-b border-rule-soft px-8 pb-6 pt-7">
        <h2 className="truncate text-xl font-semibold text-ink">{pick(product.name)}</h2>
        <div className="mt-5 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-1.5 text-xs text-ink-2">{m('current')}</div>
            {st === 'none' ? (
              <>
                {/* sold without counting: its first count starts the counting */}
                <div className="text-[22px] font-semibold leading-none text-ink-3">{m('notTracked')}</div>
                <p className="mt-2 text-xs leading-relaxed text-ink-3">{m('startHint')}</p>
              </>
            ) : (
              <>
                <div className={cn('flex items-baseline gap-1.5', st === 'out' ? 'text-owe' : st === 'low' ? 'text-warn' : 'text-ink')}>
                  <span className="num-hero text-[34px] font-bold leading-none">{fmtQty(product, product.stock ?? 0)}</span>
                  <span className="text-sm">{sym}</span>
                </div>
                {product.reorderAt !== undefined && <div className="mt-2 text-xs text-ink-3">{m('reorderAt', { qty: `${fmtQty(product, product.reorderAt)} ${sym}` })}</div>}
              </>
            )}
          </div>
          {st === 'none' ? (
            <Button size="sm" variant="primary" className="shrink-0" icon={<Play className="size-4" />} onClick={onAdjust}>
              {m('start')}
            </Button>
          ) : (
            <Button size="sm" className="shrink-0" icon={<SlidersHorizontal className="size-4" />} onClick={onAdjust}>
              {m('adjust')}
            </Button>
          )}
        </div>
        <ExpiryPanel product={product} onEdit={onExpiry} onRecordExpired={onRecordExpired} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-8 py-7 text-[13px]">
        <h3 className="mb-3 text-base font-semibold text-ink">{m('history')}</h3>
        {moves.length === 0 && <p className="py-10 text-center text-ink-3">{m('noHistory')}</p>}
        <ol className="grid">
          {moves.map((mv) => {
            const labelOf = (u: StockUnitRef) => pick(u.saleType === 'weight' ? unitSymbol(u) : u.name)
            // a base-unit change: the stock after it in the new unit, before it in the old one
            if (mv.kind === 'unit' && mv.change)
              return (
                <li key={mv.id} className="flex items-start justify-between gap-3 border-b border-rule-soft py-3 last:border-b-0">
                  <div className="min-w-0">
                    <span className="font-medium text-ink">{m('mv.unit', { unit: pick(mv.change.to.name) })}</span>
                    <div className="text-2xs text-ink-3">
                      {fmtShortDate(mv.at, lang, 'g')} · {fmtTime(mv.at, lang)}
                      {mv.note ? ` · ${mv.note}` : ''}
                    </div>
                  </div>
                  {mv.after !== null && mv.qty !== null && (
                    <div className="shrink-0 text-end">
                      <span className="num font-semibold text-ink">{withUnit(fmtIn(mv.change.to, mv.after), labelOf(mv.change.to))}</span>
                      <div className="num text-2xs text-ink-3">{m('wasQty', { qty: withUnit(fmtIn(mv.change.from, mv.after - mv.qty), labelOf(mv.change.from)) })}</div>
                    </div>
                  )}
                </li>
              )
            const label = mv.ref ? m(`mv.${mv.kind as Exclude<typeof mv.kind, 'unit'>}`, { no: mv.ref }) : m(`mv.${mv.kind as Exclude<typeof mv.kind, 'unit'>}`)
            // a line before a base-unit change keeps the unit it was recorded in
            const show = (q: number) => (mv.unit ? withUnit(fmtIn(mv.unit, q), labelOf(mv.unit)) : fmtQty(product, q))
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
                    {/* a count's own reason shows when it says more than «تسوية جرد» (say, «بدء التتبع») */}
                    {mv.note && (mv.kind !== 'count' || mv.note !== countDefault) ? ` · ${mv.note}` : ''}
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
                      {show(Math.abs(mv.qty))}
                    </span>
                  )}
                  {mv.after !== null && <div className="num text-2xs text-ink-3">{m('afterMove', { qty: show(mv.after) })}</div>}
                </div>
              </li>
            )
          })}
        </ol>
      </div>
    </aside>
  )
}

function AdjustDialog({ product, initialKind = 'count', onClose }: { product: Product | null; initialKind?: StockMoveKind; onClose: () => void }) {
  const { t, pick } = useI18n()
  const m = useMessages(VM)
  const adjustStock = useDb((s) => s.adjustStock)
  const saving = useRef(false)
  const [kind, setKind] = useState<StockMoveKind>('count')
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    setKind(initialKind)
    setValue('')
    setNote('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product])

  if (!product) return null
  const w = weighed(product)
  const sym = pick(w ? unitSymbol(product.units[0]) : product.units[0].name)
  // an untracked product starts counting: the quantity typed is what it has now, from zero (owner, 2026-11-28)
  const starting = product.stock === null
  const typed = w ? parseFixed(value, 3) : value ? (parseFixed(value, 0) ?? 0) * 1000 : null
  const current = product.stock ?? 0
  const delta = typed === null ? 0 : starting ? typed : kind === 'count' ? typed - current : -typed
  const save = async () => {
    if (starting ? typed === null : !delta) return toast(m(starting ? 'adj.typeQty' : 'adj.same'), 'warn')
    if (saving.current) return
    saving.current = true
    try {
      await adjustStock([{ productId: product.id, kind: starting ? 'count' : kind, qty: delta, reason: note.trim() || m(starting ? 'mv.start' : `mv.${kind}`) }])
      toast(starting ? m('adj.started', { name: pick(product.name) }) : m('adj.done'))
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
      title={m(starting ? 'adj.startTitle' : 'adj.title', { name: pick(product.name) })}
      description={starting ? m('startHint') : undefined}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={save}>
            {m(starting ? 'adj.startSave' : 'adj.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {!starting && (
          <Field label={m('adj.reason')} htmlFor="adj-kind">
            <select id="adj-kind" value={kind} onChange={(e) => setKind(e.target.value as StockMoveKind)} className={inputClass}>
              {(['count', 'damaged', 'expired', 'other'] as const).map((k) => (
                <option key={k} value={k}>
                  {m(`mv.${k}`)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={starting ? m('adj.now') : kind === 'count' ? m('adj.counted') : m('adj.removed')} htmlFor="adj-qty">
          <NumberInput
            id="adj-qty"
            autoFocus
            value={value}
            onValueChange={setValue}
            decimals={w ? 3 : 0}
            suffix={sym}
            placeholder={!starting && kind === 'count' ? fmtQty(product, current) : '0'}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void save()
              }
            }}
          />
        </Field>
        <Field label={m('adj.note')} htmlFor="adj-note">
          <TextInput id="adj-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={100} />
        </Field>
        <div className="grid gap-2.5 border-y border-rule-soft py-4 text-sm">
          {!starting && (
            <div className="flex justify-between">
              <span className="text-ink-2">{m('adj.diff')}</span>
              <span className={cn('num font-semibold', delta > 0 ? 'text-cash' : delta < 0 ? 'text-owe' : 'text-ink-3')}>
                {delta > 0 ? '+' : delta < 0 ? '−' : ''}
                {fmtQty(product, Math.abs(delta))} {sym}
              </span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-ink-2">{m('adj.after')}</span>
            <span className="num font-semibold text-ink">{starting && typed === null ? '—' : `${fmtQty(product, current + delta)} ${sym}`}</span>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
