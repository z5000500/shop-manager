import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { fmtMoney, type Halalas } from '@/lib/money'
import { useI18n } from '@/lib/i18n'
import type { CurrencyCode } from '@/data/types'

/**
 * The Riyal Ink signature: the one decisive money figure on a screen is
 * printed like a banknote denomination — an engraved guilloche field in the
 * ink of what the money is (cash, mada, …). No text runs around the border
 * (the owner removed the repeated microprint). Use at most one per screen.
 */
export type Ink = 'cash' | 'mada' | 'transfer' | 'credit' | 'owe' | 'rail'

/**
 * Each ink as a CSS colour for bars and colour keys. These are theme colours
 * (styles/index.css), so they follow light and dark mode.
 */
export const INK_HEX: Record<Ink, string> = {
  cash: 'var(--color-cash)',
  mada: 'var(--color-mada)',
  transfer: 'var(--color-transfer)',
  credit: 'var(--color-credit)',
  owe: 'var(--color-owe)',
  rail: 'var(--color-rail)'
}

/** The plate's own field: stays a deep ink in both light and dark mode. */
const PLATE_BG: Record<Ink, string> = {
  cash: 'var(--color-plate-cash)',
  mada: 'var(--color-plate-mada)',
  transfer: 'var(--color-plate-transfer)',
  credit: 'var(--color-plate-credit)',
  owe: 'var(--color-plate-owe)',
  rail: 'var(--color-plate-rail)'
}

const f = (n: number) => n.toFixed(1)

function wavePaths(w: number, h: number): string[] {
  const out: string[] = []
  const lines = 15
  const cy = h * 0.6
  const amp = h * 0.2
  const lambda = Math.max(140, w / 2.6)
  for (let k = 0; k < lines; k++) {
    const phase = (k / lines) * Math.PI * 2
    let d = ''
    for (let x = -8; x <= w + 8; x += 4) {
      const envelope = 0.55 + 0.45 * Math.sin((x / w) * Math.PI * 1.6 + 0.6)
      const y = cy + Math.sin((x / lambda) * Math.PI * 2 + phase) * amp * envelope + Math.sin(phase * 3 + x / 41) * 2.4
      d += `${x === -8 ? 'M' : 'L'}${f(x)} ${f(y)}`
    }
    out.push(d)
  }
  return out
}

/** hypotrochoid rosette, the classic engraved-lathe figure */
function rosette(cx: number, cy: number, scale: number, d: number, rot: number): string {
  const R = 7
  const r = 3
  const end = Math.PI * 2 * r
  let p = ''
  for (let t = 0; t <= end + 0.001; t += 0.018) {
    const x0 = (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t)
    const y0 = (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t)
    const x = cx + scale * (x0 * Math.cos(rot) - y0 * Math.sin(rot))
    const y = cy + scale * (x0 * Math.sin(rot) + y0 * Math.cos(rot))
    p += `${p ? 'L' : 'M'}${f(x)} ${f(y)}`
  }
  return p + 'Z'
}

function Engraving({ w, h, rtl }: { w: number; h: number; rtl: boolean }) {
  const art = useMemo(() => {
    const waves = wavePaths(w, h)
    const cx = rtl ? w * 0.1 : w * 0.9
    const cy = h * 0.92
    const s = Math.min(w, h * 2.2) / 34
    const roses = [rosette(cx, cy, s, 5.2, 0), rosette(cx, cy, s * 0.82, 4.4, 0.21), rosette(cx, cy, s * 0.6, 3.6, 0.42)]
    return { waves, roses }
  }, [w, h, rtl])

  return (
    <svg className="pointer-events-none absolute inset-0" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <g fill="none" stroke="#fff" strokeWidth="0.7" strokeOpacity="0.13">
        {art.waves.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      <g fill="none" stroke="#fff" strokeWidth="0.6" strokeOpacity="0.16">
        {art.roses.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
    </svg>
  )
}

export interface PlateSegment {
  ink: Ink
  amount: Halalas
}

interface PlateProps {
  ink: Ink
  label: ReactNode
  amount: Halalas
  currency?: CurrencyCode
  size?: 'lg' | 'md'
  /** split payments: the field is printed in proportional bands */
  segments?: PlateSegment[]
  children?: ReactNode
  className?: string
  /** amount announced politely to screen readers when it changes */
  live?: boolean
}

export function Plate({ ink, label, amount, currency = 'SAR', size = 'lg', segments, children, className, live }: PlateProps) {
  const { t, dir } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<{ w: number; h: number } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setBox((prev) => (prev && Math.abs(prev.w - width) < 1 && Math.abs(prev.h - height) < 1 ? prev : { w: Math.round(width), h: Math.round(height) }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const background = useMemo(() => {
    const parts = (segments ?? []).filter((s) => s.amount > 0)
    if (parts.length < 2) return PLATE_BG[ink]
    const total = parts.reduce((a, s) => a + s.amount, 0)
    let acc = 0
    const stops = parts.map((s) => {
      const from = (acc / total) * 100
      acc += s.amount
      const to = (acc / total) * 100
      return `${PLATE_BG[s.ink]} ${from.toFixed(2)}% ${to.toFixed(2)}%`
    })
    return `linear-gradient(${dir === 'rtl' ? 'to left' : 'to right'}, ${stops.join(', ')})`
  }, [segments, ink, dir])

  const negative = amount < 0
  return (
    <div
      ref={ref}
      className={cn(
        'relative isolate shrink-0 overflow-hidden rounded-2xl text-plate-fg transition-[background] duration-300',
        size === 'lg' ? 'px-8 pb-7 pt-6 short:px-6 short:pb-5 short:pt-5' : 'px-6 pb-5 pt-5',
        className
      )}
      style={{ background }}
    >
      {box && <Engraving w={box.w} h={box.h} rtl={dir === 'rtl'} />}
      <div className="relative">
        <div className={cn('font-medium text-plate-fg', size === 'lg' ? 'text-base' : 'text-sm')}>{label}</div>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1" aria-live={live ? 'polite' : undefined}>
          <span className={cn('num-hero font-bold leading-none tracking-[-0.02em]', size === 'lg' ? 'text-[64px] short:text-[52px]' : 'text-[44px]')}>
            {negative ? '−' : ''}
            {fmtMoney(Math.abs(amount))}
          </span>
          <span className={cn('font-medium text-plate-muted', size === 'lg' ? 'text-2xl' : 'text-lg')}>{t(`cur.${currency}` as 'cur.SAR')}</span>
        </div>
        {children && <div className="mt-4 text-sm text-plate-muted">{children}</div>}
      </div>
    </div>
  )
}
