import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export type Tone = 'neutral' | 'cash' | 'mada' | 'transfer' | 'credit' | 'owe' | 'warn' | 'rail'

const tones: Record<Tone, string> = {
  neutral: 'bg-field text-ink-2 border-rule',
  cash: 'bg-cash-soft text-cash border-cash-line',
  mada: 'bg-mada-soft text-mada border-mada-line',
  transfer: 'bg-transfer-soft text-transfer border-transfer-line',
  credit: 'bg-credit-soft text-credit border-credit-line',
  owe: 'bg-owe-soft text-owe border-owe-line',
  warn: 'bg-warn-soft text-warn border-warn-line',
  rail: 'bg-rail text-on-rail border-rail'
}

export function Badge({ tone = 'neutral', children, className, icon }: { tone?: Tone; children: ReactNode; className?: string; icon?: ReactNode }) {
  return (
    <span className={cn('inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-medium', tones[tone], className)}>
      {icon}
      {children}
    </span>
  )
}
