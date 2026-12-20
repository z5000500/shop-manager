import { cn } from '@/lib/cn'
import { fmtMoney, type Halalas } from '@/lib/money'
import { useI18n } from '@/lib/i18n'
import type { CurrencyCode } from '@/data/types'

/** An amount with its currency, always together (spec: currency beside every amount). */
export function Money({
  value,
  currency = 'SAR',
  className,
  currencyClassName,
  showCurrency = true,
  signed = false
}: {
  value: Halalas
  currency?: CurrencyCode
  className?: string
  currencyClassName?: string
  showCurrency?: boolean
  /** prefix a + or − sign */
  signed?: boolean
}) {
  const { t } = useI18n()
  const sign = value < 0 ? '−' : signed && value > 0 ? '+' : ''
  return (
    <span className={cn('inline-flex items-baseline gap-1 whitespace-nowrap', className)}>
      <span className="num">
        {sign}
        {fmtMoney(Math.abs(value))}
      </span>
      {showCurrency && <span className={cn('text-[0.8em] font-normal opacity-75', currencyClassName)}>{t(`cur.${currency}` as 'cur.SAR')}</span>}
    </span>
  )
}
