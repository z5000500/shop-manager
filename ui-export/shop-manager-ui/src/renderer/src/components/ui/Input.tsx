import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { westernDigits } from '@/lib/money'

export const inputClass =
  'h-10 w-full rounded-lg border border-rule bg-field px-3.5 text-sm text-ink transition-colors duration-150 placeholder:text-ink-3 hover:border-rule-strong focus:border-mada focus:outline-none focus:ring-2 focus:ring-mada-line disabled:bg-paper-2 disabled:text-ink-3'

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput({ className, ...rest }, ref) {
  return <input ref={ref} className={cn(inputClass, className)} {...rest} />
})

/**
 * Numeric entry: Western digits only (Arabic-Indic digits are converted as you
 * type), one decimal point, selects everything on focus for quick overwrite.
 */
export const NumberInput = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
    value: string
    onValueChange: (v: string) => void
    decimals?: number
    suffix?: ReactNode
  }
>(function NumberInput({ value, onValueChange, decimals = 2, suffix, className, onFocus, ...rest }, ref) {
  return (
    <div className="relative">
      <input
        ref={ref}
        inputMode="decimal"
        autoComplete="off"
        dir="ltr"
        value={value}
        onFocus={(e) => {
          e.currentTarget.select()
          onFocus?.(e)
        }}
        onChange={(e) => {
          const raw = westernDigits(e.target.value).replace(/[^\d.]/g, '')
          const [i, ...rest2] = raw.split('.')
          const frac = rest2.join('').slice(0, decimals)
          onValueChange(rest2.length ? `${i}.${frac}` : i)
        }}
        className={cn(inputClass, 'num text-end', suffix ? 'pe-14' : '', className)}
        {...rest}
      />
      {suffix && <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs text-ink-3">{suffix}</span>}
    </div>
  )
})

export function Field({ label, hint, error, children, htmlFor }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="grid content-start gap-2">
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-ink-2">
        {label}
      </label>
      {children}
      {error ? <p className="text-xs leading-5 text-owe">{error}</p> : hint ? <p className="text-xs leading-5 text-ink-3">{hint}</p> : null}
    </div>
  )
}
