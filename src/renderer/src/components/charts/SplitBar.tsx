import { cn } from '@/lib/cn'

export interface SplitPart {
  key: string
  label: string
  value: number
  color: string
}

/**
 * Thin segmented bar (8px): one whole split into parts, read beside the rows
 * that carry the figures. 2px surface gaps between parts, no text on the bar.
 */
export function SplitBar({ parts, className }: { parts: SplitPart[]; className?: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0)
  const shown = parts.filter((p) => p.value > 0)
  return (
    <div
      role="img"
      aria-label={shown.map((p) => `${p.label} ${Math.round((p.value / (total || 1)) * 100)}%`).join('، ')}
      className={cn('flex h-2 gap-[2px] overflow-hidden rounded-full bg-sheet', className)}
    >
      {shown.map((p) => (
        <div key={p.key} title={p.label} style={{ flexGrow: p.value, flexBasis: 0, background: p.color }} className="first:rounded-s-full last:rounded-e-full" />
      ))}
    </div>
  )
}
