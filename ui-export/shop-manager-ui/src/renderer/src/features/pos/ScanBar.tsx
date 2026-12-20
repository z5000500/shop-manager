import { forwardRef, useMemo, useState } from 'react'
import { ScanBarcode } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { fmtCount, fmtMoney, fmtWeight } from '@/lib/money'
import { Kbd } from '@/components/ui/Kbd'
import { search, splitQtyPrefix, type Hit } from './catalog'

interface ScanBarProps {
  value: string
  onChange: (v: string) => void
  /** Enter pressed with no highlighted suggestion → treat as barcode / code */
  onSubmit: (raw: string) => void
  onPick: (hit: Hit, qtyText: string | null) => void
  onNavigateCart: (delta: number) => void
}

export const ScanBar = forwardRef<HTMLInputElement, ScanBarProps>(function ScanBar({ value, onChange, onSubmit, onPick, onNavigateCart }, ref) {
  const { t, pick } = useI18n()
  const [active, setActive] = useState(0)
  const { qty, rest } = splitQtyPrefix(value)
  // pure digits of barcode length are scans, not searches
  const looksLikeScan = /^\d{8,}$/.test(rest)
  const hits = useMemo(() => (looksLikeScan ? [] : search(rest)), [rest, looksLikeScan])
  const open = value.trim().length > 0 && !looksLikeScan

  return (
    <div className="relative px-6 pb-4 pt-6 short:pb-3 short:pt-4 @min-[880px]:px-8">
      <div className="flex h-14 short:h-12 items-center gap-4 rounded-xl border-2 border-rail bg-field px-5 focus-within:ring-4 focus-within:ring-rail/15">
        <ScanBarcode className="size-6 shrink-0 text-rail-ink" strokeWidth={1.75} />
        <input
          ref={ref}
          value={value}
          onChange={(e) => {
            onChange(e.target.value)
            setActive(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              if (open && hits.length) setActive((a) => Math.min(a + 1, hits.length - 1))
              else onNavigateCart(1)
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              if (open && hits.length) setActive((a) => Math.max(a - 1, 0))
              else onNavigateCart(-1)
            } else if (e.key === 'Enter') {
              e.preventDefault()
              const exactCode = /^\d+$/.test(rest)
              if (open && hits.length && !exactCode) onPick(hits[active], qty)
              else if (value.trim()) onSubmit(value)
            } else if (e.key === 'Escape' && value) {
              e.preventDefault()
              onChange('')
            }
          }}
          placeholder={t('pos.scanPlaceholder')}
          aria-label={t('pos.scanPlaceholder')}
          aria-expanded={open}
          aria-controls="pos-search-results"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          className="h-full min-w-0 flex-1 bg-transparent text-[17px] text-ink outline-none placeholder:text-ink-3"
        />
        <Kbd>F2</Kbd>
      </div>

      {open && (
        <div
          id="pos-search-results"
          role="listbox"
          className="absolute inset-x-8 top-[calc(100%-6px)] z-30 max-h-[380px] overflow-y-auto rounded-2xl bg-sheet p-2 shadow-pop animate-pop-in"
        >
          {hits.length === 0 && <div className="px-4 py-6 text-center text-sm text-ink-2">{t('pos.noResults', { q: rest })}</div>}
          {hits.map((h, i) => {
            const stock = h.product.stock
            return (
              <button
                key={h.unit.id}
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onPick(h, qty)}
                className={cn('grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 rounded-lg px-4 py-3 text-start', i === active ? 'bg-select' : 'hover:bg-paper-2')}
              >
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-medium text-ink">
                    {pick(h.product.name)} <span className="font-normal text-ink-2">· {pick(h.unit.name)}</span>
                  </span>
                  <span className="block truncate text-xs text-ink-3">
                    <span className="num">{h.product.plu ? `PLU ${h.product.plu}` : h.unit.barcode}</span>
                    {stock !== null &&
                      ` · ${t('pos.inStock', {
                        n: h.unit.saleType === 'weight' ? `${fmtWeight(stock)} ${t('common.kg')}` : `${fmtCount(Math.floor(stock / (h.unit.factor ?? 1) / 1000) * 1000)} ${pick(h.unit.name)}`
                      })}`}
                  </span>
                </span>
                {h.unit.saleType === 'weight' && <span className="rounded-full border border-credit-line px-2 py-0.5 text-2xs text-credit">{t('pos.byWeight')}</span>}
                <span className="num text-[15px] font-semibold text-ink">{fmtMoney(h.unit.price)}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
})
