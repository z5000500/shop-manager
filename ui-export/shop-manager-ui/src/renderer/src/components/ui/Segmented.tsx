import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md'
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode }[]
  className?: string
  size?: 'md' | 'lg'
}) {
  return (
    <div role="radiogroup" className={cn('inline-grid auto-cols-fr grid-flow-col gap-1 rounded-xl border border-rule bg-paper-2 p-1', className)}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              'select-none rounded-lg px-4 font-medium transition-colors duration-150',
              size === 'lg' ? 'h-11 text-[15px]' : 'h-9 text-[13px]',
              on ? 'bg-sheet text-ink shadow-lift ring-1 ring-rule' : 'text-ink-3 hover:text-ink'
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
