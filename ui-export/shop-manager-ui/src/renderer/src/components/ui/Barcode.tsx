import { ean13Modules } from '@/lib/barcode'
import { cn } from '@/lib/cn'

/**
 * Printable EAN-13 symbol drawn from its 95 modules (guard bars run longer).
 * `fluid` stretches it to its container (labels sized in mm).
 */
export function Barcode({ value, height = 44, module = 1.6, className, fluid, digits = true, stretch }: { value: string; height?: number; module?: number; className?: string; fluid?: boolean; digits?: boolean; stretch?: boolean }) {
  const bits = ean13Modules(value)
  if (!bits) return <span className={cn('num text-sm text-ink-2', className)}>{value}</span>
  const quiet = 9 * module
  const w = 95 * module + quiet * 2
  const textH = digits ? 14 : 4
  const guard = new Set([0, 1, 2, 45, 46, 47, 48, 49, 92, 93, 94])
  const rects: { x: number; long: boolean }[] = []
  bits.split('').forEach((b, i) => {
    if (b === '1') rects.push({ x: quiet + i * module, long: guard.has(i) })
  })
  const text = `${value[0]}  ${value.slice(1, 7)}  ${value.slice(7)}`
  return (
    <svg
      viewBox={`0 0 ${w} ${height + textH}`}
      width={fluid || stretch ? '100%' : w}
      height={stretch ? '100%' : fluid ? undefined : height + textH}
      preserveAspectRatio={stretch ? 'none' : 'xMidYMid meet'}
      className={cn('block', className)}
      role="img"
      aria-label={value}
    >
      <rect width={w} height={height + textH} fill="#fff" />
      {rects.map((r) => (
        <rect key={r.x} x={r.x} y={2} width={module} height={r.long && digits ? height + 4 : height} fill="#13202c" />
      ))}
      {digits && (
        <text x={w / 2} y={height + 13} textAnchor="middle" fontSize="10.5" letterSpacing="1.2" fill="#13202c" fontFamily="Readex Pro Variable, sans-serif" direction="ltr">
          {text}
        </text>
      )}
    </svg>
  )
}
