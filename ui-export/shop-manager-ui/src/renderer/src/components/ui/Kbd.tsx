import { cn } from '@/lib/cn'

export function Kbd({ children, tone = 'light', className }: { children: string; tone?: 'light' | 'dark'; className?: string }) {
  return (
    <kbd
      className={cn(
        'num inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border px-1.5 font-sans text-[11px] font-medium leading-none',
        tone === 'dark' ? 'border-current/35 opacity-90' : 'border-rule bg-field text-ink-2',
        className
      )}
    >
      {children}
    </kbd>
  )
}
