import { useState } from 'react'
import { useI18n } from '@/lib/i18n'
import { fmtMoney, type Halalas } from '@/lib/money'

export interface SignedDatum {
  key: string
  label: string
  value: Halalas
}

function niceMax(v: number): number {
  if (v <= 0) return 100
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const n = v / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p
}

/**
 * A difference per day around a zero line (the daily closings): a shortage
 * hangs below the line in the shortage colour, an overage stands above it in
 * the cash colour, nothing for a day that matched. The side of the line says
 * which, so the colour is never the only sign. Hover or focus a day.
 */
export function SignedColumns({ data, height = 180, label }: { data: SignedDatum[]; height?: number; label: string }) {
  const { dir, t } = useI18n()
  const [hover, setHover] = useState<string | null>(null)
  const max = niceMax(Math.max(...data.map((d) => Math.abs(d.value)), 0))
  const rows = dir === 'rtl' ? [...data].reverse() : data
  const W = 640
  const pad = 44
  const step = (W - pad - 8) / Math.max(rows.length, 1)
  const bar = Math.max(2, Math.min(18, step * 0.55))
  const mid = (height - 22) / 2 + 6
  const scale = (height - 34) / 2 / max
  const shown = rows.find((d) => d.key === hover)

  return (
    <figure className="relative min-w-0" aria-label={label}>
      <svg viewBox={`0 0 ${W} ${height}`} className="block w-full" role="img" aria-label={label}>
        {[1, 0, -1].map((f) => (
          <g key={f}>
            <line x1={dir === 'rtl' ? 8 : pad} x2={dir === 'rtl' ? W - pad : W - 8} y1={mid - f * max * scale} y2={mid - f * max * scale} className={f === 0 ? 'stroke-chart-base' : 'stroke-chart-grid'} strokeWidth="1" />
            <text x={dir === 'rtl' ? W - 4 : 4} y={mid - f * max * scale + 3} textAnchor={dir === 'rtl' ? 'end' : 'start'} fontSize="10" className="num fill-ink-3">
              {f === 0 ? '0' : `${f > 0 ? '+' : '−'}${Math.round(max / 100).toLocaleString('en-US')}`}
            </text>
          </g>
        ))}
        {rows.map((d, i) => {
          const x0 = (dir === 'rtl' ? 8 : pad) + i * step
          const x = x0 + (step - bar) / 2
          const h = Math.max(Math.abs(d.value) * scale, d.value ? 2 : 0)
          const r = Math.min(4, bar / 2, h)
          const up = d.value > 0
          // the rounded end is the far end from the zero line
          const path = up
            ? `M${x} ${mid}V${mid - h + r}Q${x} ${mid - h} ${x + r} ${mid - h}H${x + bar - r}Q${x + bar} ${mid - h} ${x + bar} ${mid - h + r}V${mid}Z`
            : `M${x} ${mid}V${mid + h - r}Q${x} ${mid + h} ${x + r} ${mid + h}H${x + bar - r}Q${x + bar} ${mid + h} ${x + bar} ${mid + h - r}V${mid}Z`
          return (
            <g key={d.key} tabIndex={0} onMouseEnter={() => setHover(d.key)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(d.key)} onBlur={() => setHover(null)} className="outline-none">
              <rect x={x0} y={6} width={step} height={height - 28} className={hover === d.key ? 'fill-paper-2' : 'fill-transparent'} />
              {h > 0 && <path d={path} className={up ? 'fill-cash' : 'fill-owe'} />}
              {(rows.length <= 16 || i % Math.ceil(rows.length / 12) === 0) && (
                <text x={x0 + step / 2} y={height - 4} textAnchor="middle" fontSize="10" className="fill-ink-3">
                  {d.label}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      {shown && (
        <figcaption className="pointer-events-none absolute start-1/2 top-0 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1 text-xs text-paper shadow-pop rtl:translate-x-1/2">
          {shown.label} · <span className="num font-semibold">{shown.value === 0 ? '0.00' : `${shown.value > 0 ? '+' : '−'}${fmtMoney(Math.abs(shown.value))}`}</span> {t('cur.SAR')}
        </figcaption>
      )}
    </figure>
  )
}
