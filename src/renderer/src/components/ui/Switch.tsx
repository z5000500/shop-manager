import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

/** On/off setting with its label and an optional one-line explanation. */
export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group flex w-full items-start gap-3 rounded-lg py-1 text-start disabled:opacity-50"
    >
      <span className={cn('relative mt-0.5 inline-flex h-[22px] w-[38px] shrink-0 rounded-full transition-colors duration-150', checked ? 'bg-cash' : 'bg-switch group-hover:bg-switch-hover')}>
        <span className={cn('absolute top-[3px] size-4 rounded-full bg-white shadow-sm transition-[inset-inline-start] duration-150', checked ? 'start-[19px]' : 'start-[3px]')} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{label}</span>
        {hint && <span className="mt-0.5 block text-xs leading-relaxed text-ink-3">{hint}</span>}
      </span>
    </button>
  )
}

/** Same footprint as a text field (label on top, 40 px control) so it lines up in a form row. */
export function SwitchField({ label, checked, onChange, on, off, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; on: ReactNode; off: ReactNode; hint?: ReactNode }) {
  return (
    // a narrow column shortens the on/off words with «…» instead of pushing the box out of its column
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-1.5">
      <span className="text-[13px] font-medium text-ink-2">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="flex h-10 min-w-0 items-center gap-3 rounded-lg border border-rule bg-field px-3 text-start text-sm text-ink transition-colors hover:border-rule-strong"
      >
        <span className={cn('relative inline-flex h-[22px] w-[38px] shrink-0 rounded-full transition-colors duration-150', checked ? 'bg-cash' : 'bg-switch')}>
          <span className={cn('absolute top-[3px] size-4 rounded-full bg-white shadow-sm transition-[inset-inline-start] duration-150', checked ? 'start-[19px]' : 'start-[3px]')} />
        </span>
        <span className="min-w-0 truncate">{checked ? on : off}</span>
      </button>
      {hint && <p className="text-xs leading-relaxed text-ink-3">{hint}</p>}
    </div>
  )
}
