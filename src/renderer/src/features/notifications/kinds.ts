import { Archive, BellRing, CalendarClock, CircleAlert, Hourglass, Landmark, LockOpen, PackageMinus, type LucideIcon } from 'lucide-react'
import type { Tone } from '@/components/ui/Badge'
import type { NoticeKind } from './notices'

export const KIND_ICON: Record<NoticeKind, LucideIcon> = { reminder: BellRing, limit: CircleAlert, stock: PackageMinus, expiry: CalendarClock, unclosed: LockOpen, idle: Hourglass, backup: Archive, zatca: Landmark }
export const TONE_CHIP: Record<Tone, string> = {
  mada: 'bg-mada-soft text-mada',
  owe: 'bg-owe-soft text-owe',
  warn: 'bg-warn-soft text-warn',
  rail: 'bg-paper-2 text-rail',
  credit: 'bg-credit-soft text-credit',
  cash: 'bg-cash-soft text-cash',
  transfer: 'bg-transfer-soft text-transfer',
  neutral: 'bg-paper-2 text-ink-2'
}
