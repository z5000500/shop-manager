import { useI18n } from '@/lib/i18n'
import { fmtMoney } from '@/lib/money'
import type { Product } from '@/data/types'
import { quickProducts } from './catalog'

/** Loose items without barcodes, each with a short code (PLU) the cashier can type or tap. */
export function QuickTiles({ onPick }: { onPick: (p: Product) => void }) {
  const { t, pick, dir } = useI18n()
  const items = quickProducts()
  return (
    <div className="shrink-0 border-t border-rule-soft px-6 pb-5 pt-5 short:pb-3 short:pt-3 @min-[880px]:px-8">
      <div className="mb-3 short:mb-2 flex items-baseline justify-between gap-4">
        <h3 className="text-sm font-semibold text-ink">{t('pos.quick')}</h3>
        <span className="truncate text-xs text-ink-3">{t('pos.quickHint')}</span>
      </div>
      <div
        className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollBy({ left: dir === 'rtl' ? -e.deltaY : e.deltaY })
        }}
      >
        {items.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onPick(p)}
            className="flex h-[66px] w-[124px] shrink-0 short:h-[56px] select-none flex-col justify-between rounded-lg border border-rule bg-field px-3.5 py-2.5 text-start transition-colors hover:border-rule-strong hover:bg-paper-2 active:bg-paper-2 short:py-2"
          >
            <span className="flex items-center justify-between gap-2">
              <span className="num text-[13px] font-semibold text-rail-ink">{p.plu}</span>
              <span className="num text-2xs text-ink-3">{fmtMoney(p.units[0].price)}</span>
            </span>
            <span className="truncate text-[14px] font-medium text-ink">{pick(p.name)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
