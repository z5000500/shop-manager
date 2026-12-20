import { useCan } from '@/store/session'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { FileSpreadsheet, FolderTree, PackagePlus, Search, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { countOf, useMessages } from '@/lib/i18n/messages'
import { matches, normalizeArabic } from '@/lib/arabic'
import { fmtCount, fmtMoney, fmtWeight, splitGross } from '@/lib/money'
import type { Product } from '@/data/types'
import { mainOf, subOf, useCatalog, unitSymbol } from '@/store/catalog'
import { Button } from '@/components/ui/Button'
import { TopbarSlot } from '@/components/shell/Topbar'
import { PRODUCT_FORMS } from '@/features/notifications/messages'
import { PM } from './messages'
import { ProductEditor } from './ProductEditor'
import { CategoriesDialog } from './CategoriesDialog'
import { ImportDialog } from './ImportDialog'
import { hasDatabase } from '@/lib/bridge'

const isLow = (p: Product) => p.stock !== null && p.reorderAt !== undefined && p.stock <= p.reorderAt

/** margin on the base unit; price and cost both include VAT */
function marginOf(p: Product): number | null {
  const u = p.units[0]
  if (!u || !u.price) return null
  return (u.price - u.cost) / u.price
}

export function ProductsPage() {
  const seesCost = useCan('cost')
  const { lang, pick } = useI18n()
  const m = useMessages(PM)
  const [params, setParams] = useSearchParams()
  const products = useCatalog((s) => s.products)
  const categories = useCatalog((s) => s.categories)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<string | null>(null)
  const filter = params.get('filter') // 'low' | 'inactive' | null
  const [editing, setEditing] = useState<Product | 'new' | null>(null)
  const [catsOpen, setCatsOpen] = useState(false)
  const [importing, setImporting] = useState(false)

  // «تعديل المنتج» from the till's right-click menu opens this page as /products?edit=<id>, the form already open
  const editParam = params.get('edit')
  useEffect(() => {
    if (!editParam) return
    const p = useCatalog.getState().products.find((x) => x.id === editParam)
    if (p) setEditing(p)
    const next = new URLSearchParams(params)
    next.delete('edit')
    setParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editParam])

  const setFilter = (f: string | null) => {
    const next = new URLSearchParams(params)
    if (f) next.set('filter', f)
    else next.delete('filter')
    setParams(next, { replace: true })
  }

  const list = useMemo(() => {
    const nq = normalizeArabic(q)
    return products
      .filter((p) => (filter === 'inactive' ? !p.active : p.active))
      .filter((p) => filter !== 'low' || isLow(p))
      .filter((p) => !cat || p.categoryId === cat || categories.find((c) => c.id === p.categoryId)?.parentId === cat)
      .filter((p) => !nq || matches(nq, p.name.ar, p.name.en) || p.plu === nq || p.units.some((u) => u.barcode?.includes(nq)))
  }, [products, categories, q, cat, filter])

  const lowCount = products.filter((p) => p.active && isLow(p)).length
  const inactiveCount = products.filter((p) => !p.active).length
  const filtered = !!(q || cat || filter)

  return (
    <div className="flex h-full flex-col">
      <TopbarSlot>
        <span className="text-[13px] text-ink-2">{countOf(lang, products.filter((p) => p.active).length, PRODUCT_FORMS)}</span>
      </TopbarSlot>

      <div className="flex shrink-0 flex-wrap items-center gap-3 px-8 pb-5 pt-6 short:pb-4 short:pt-5">
        <label className="relative flex h-10 w-[300px] items-center">
          <Search className="pointer-events-none absolute start-3 size-4 text-ink-3" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={m('search')}
            className="h-10 w-full rounded-lg border border-rule bg-field pe-8 ps-9 text-sm outline-none placeholder:text-ink-3 focus:border-mada focus:ring-2 focus:ring-mada-line"
          />
          {q && (
            <button type="button" onClick={() => setQ('')} className="absolute end-2 inline-flex size-6 items-center justify-center rounded text-ink-3 hover:text-ink" aria-label={m('clear')}>
              <X className="size-3.5" />
            </button>
          )}
        </label>

        <select
          value={cat ?? ''}
          onChange={(e) => setCat(e.target.value || null)}
          className="h-10 rounded-lg border border-rule bg-field px-3 text-sm text-ink outline-none focus:border-mada"
          aria-label={m('col.category')}
        >
          <option value="">{m('allCats')}</option>
          {categories
            .filter((c) => !c.parentId)
            .flatMap((main) => [main, ...categories.filter((c) => c.parentId === main.id)])
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.parentId ? `   — ${pick(c.name)}` : pick(c.name)}
              </option>
            ))}
        </select>

        <FilterChip on={filter === 'low'} onClick={() => setFilter(filter === 'low' ? null : 'low')} tone="warn">
          {m('low')} <span className="num">{lowCount}</span>
        </FilterChip>
        <FilterChip on={filter === 'inactive'} onClick={() => setFilter(filter === 'inactive' ? null : 'inactive')}>
          {m('inactive')} <span className="num">{inactiveCount}</span>
        </FilterChip>

        <div className="flex-1" />
        {hasDatabase && (
          <Button icon={<FileSpreadsheet className="size-4" />} onClick={() => setImporting(true)}>
            {m('import')}
          </Button>
        )}
        <Button icon={<FolderTree className="size-4" />} onClick={() => setCatsOpen(true)}>
          {m('cats')}
        </Button>
        <Button variant="primary" icon={<PackagePlus className="size-4" />} onClick={() => setEditing('new')}>
          {m('new')}
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[1000px] border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-10 bg-paper text-xs text-ink-3">
            <tr>
              {(['col.product', 'col.category', 'col.units', 'col.price', 'col.min', 'col.cost', 'col.costInc', 'col.margin', 'col.stock'] as const)
                .filter((k) => seesCost || !['col.cost', 'col.costInc', 'col.margin'].includes(k))
                .map((k, i) => (
                <th key={k} className={cn('h-11 border-b border-rule px-3 font-medium first:ps-8 last:pe-8', i >= 3 ? 'text-end' : 'text-start')}>
                  {m(k)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((p) => {
              const base = p.units[0]
              const weighed = base.saleType === 'weight'
              const margin = marginOf(p)
              const low = isLow(p)
              return (
                <tr key={p.id} onClick={() => setEditing(p)} className="cursor-pointer hover:bg-paper-2/60">
                  <td className="border-b border-rule-soft py-3.5 pe-3 ps-8">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-ink">{pick(p.name)}</span>
                      {!p.active && <span className="rounded-full bg-paper-2 px-2 text-2xs leading-5 text-ink-2">{m('stopped')}</span>}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-ink-3">
                      <span dir="auto" className="truncate">
                        {pick({ ar: p.name.en, en: p.name.ar })}
                      </span>
                      {p.plu && <span className="num shrink-0 rounded bg-rail/8 px-1.5 font-medium text-rail-ink">{p.plu}</span>}
                      <span className="num shrink-0">{base.barcode}</span>
                    </div>
                  </td>
                  <td className="border-b border-rule-soft px-3 py-3.5">
                    <div className="text-ink-2">{pick(mainOf(categories, p.categoryId)?.name ?? { ar: '—', en: '—' })}</div>
                    {subOf(categories, p.categoryId) && <div className="text-xs text-ink-3">{pick(subOf(categories, p.categoryId)!.name)}</div>}
                  </td>
                  <td className="border-b border-rule-soft px-3 py-3.5">
                    <div className="flex flex-wrap gap-1">
                      {p.units.map((u) => (
                        <span key={u.id} className={cn('rounded-full border px-2 text-2xs leading-5', u.saleType === 'weight' ? 'border-credit-line text-credit' : 'border-rule text-ink-2')}>
                          {pick(u.name)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="border-b border-rule-soft px-3 py-3.5 text-end">
                    <div className="num font-semibold text-ink">{fmtMoney(base.price)}</div>
                    <div className="text-2xs text-ink-3">{m('perUnit', { unit: pick(weighed ? unitSymbol(base) : base.name) })}</div>
                  </td>
                  <td className="num border-b border-rule-soft px-3 py-3.5 text-end text-ink-2">{fmtMoney(base.minPrice)}</td>
                  {/* the same two cost figures as the product form: before VAT, then with VAT (the saved one) */}
                  {seesCost && (
                    <>
                      <td className="num border-b border-rule-soft px-3 py-3.5 text-end text-ink-2">{fmtMoney(splitGross(base.cost, p.taxRate).net)}</td>
                      <td className="num border-b border-rule-soft px-3 py-3.5 text-end text-ink-2">{fmtMoney(base.cost)}</td>
                      <td className="num border-b border-rule-soft px-3 py-3.5 text-end text-ink-2">{margin === null ? '—' : `${Math.round(margin * 100)}%`}</td>
                    </>
                  )}
                  <td className="border-b border-rule-soft py-3.5 pe-8 ps-3 text-end">
                    {p.stock === null ? (
                      <span className="text-xs text-ink-3">{m('notTracked')}</span>
                    ) : (
                      <StockCell value={p.stock} reorder={p.reorderAt} weighed={weighed} symbol={pick(weighed ? unitSymbol(base) : base.name)} low={low} />
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {list.length === 0 && (
          <div className="px-8 py-20 text-center">
            <div className="text-[15px] font-medium text-ink">{m('noResults')}</div>
            <div className="mt-1 text-sm text-ink-3">{m('noResultsHint')}</div>
            {filtered && (
              <Button
                className="mt-4"
                onClick={() => {
                  setQ('')
                  setCat(null)
                  setFilter(null)
                }}
              >
                {m('clear')}
              </Button>
            )}
          </div>
        )}
      </div>

      <ProductEditor product={editing} onClose={() => setEditing(null)} />
      <CategoriesDialog open={catsOpen} onClose={() => setCatsOpen(false)} />
      <ImportDialog open={importing} onClose={() => setImporting(false)} />
    </div>
  )
}

function StockCell({ value, reorder, weighed, symbol, low }: { value: number; reorder?: number; weighed: boolean; symbol: string; low: boolean }) {
  const pct = reorder ? Math.min(value / (reorder * 3), 1) : 1
  return (
    <div className="inline-flex flex-col items-end gap-1">
      <span className={cn('flex items-baseline gap-1', low ? 'font-semibold text-owe' : 'text-ink')}>
        <span className="num">{weighed ? fmtWeight(value) : fmtCount(value)}</span>
        <span className="text-2xs font-normal text-ink-3">{symbol}</span>
      </span>
      {reorder !== undefined && (
        <span className="block h-1 w-16 overflow-hidden rounded-full bg-paper-2">
          <span className={cn('block h-full rounded-full', low ? 'bg-owe' : 'bg-cash')} style={{ width: `${pct * 100}%` }} />
        </span>
      )}
    </div>
  )
}

function FilterChip({ on, onClick, children, tone }: { on: boolean; onClick: () => void; children: React.ReactNode; tone?: 'warn' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        'inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition-colors',
        on ? (tone === 'warn' ? 'border-warn bg-warn-soft text-warn' : 'border-rail bg-rail text-on-rail') : 'border-rule bg-field text-ink-2 hover:text-ink'
      )}
    >
      {children}
    </button>
  )
}
