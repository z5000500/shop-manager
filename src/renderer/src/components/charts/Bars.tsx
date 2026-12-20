import { useState } from 'react'
import { cn } from '@/lib/cn'

export interface BarRow {
  key: string
  label: string
  /** the first (or only) series, in its own unit (halalas, a count…) */
  a: number
  /** the second series, when two are compared on the same row */
  b?: number
  /** the figure written at the row's end */
  value: string
  /** more about the row, shown on hover or focus */
  note?: string
}

/**
 * Horizontal bars, one row per name (a product, a category, an employee): the
 * name, a thin bar from the start side with a 4 px rounded end, and the
 * figure at the end, so long Arabic names stay whole. With `series` each row
 * carries two bars (orange then blue) and a legend names them. The table under
 * the chart keeps every figure; exports and prints use that table, never the
 * chart.
 */
export function Bars({ rows, label, series }: { rows: BarRow[]; label: string; series?: [string, string] }) {
  const [hover, setHover] = useState<string | null>(null)
  const max = Math.max(...rows.map((r) => Math.max(r.a, r.b ?? 0)), 1)
  const width = (v: number) => (v > 0 ? `max(2px, ${(v / max) * 100}%)` : '0')
  return (
    <figure aria-label={label} className="min-w-0">
      {series && <Legend names={series} />}
      <ul className="grid gap-1">
        {rows.map((r) => {
          const on = hover === r.key
          return (
            <li
              key={r.key}
              tabIndex={0}
              aria-label={`${r.label}: ${r.value}${r.note ? ` · ${r.note}` : ''}`}
              onMouseEnter={() => setHover(r.key)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(r.key)}
              onBlur={() => setHover(null)}
              className={cn('relative grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-1.5 outline-none', on && 'bg-paper-2/70')}
            >
              <span className={cn('truncate text-[13px]', on ? 'text-ink' : 'text-ink-2')}>{r.label}</span>
              <span className={cn('grid gap-[2px]', r.b !== undefined ? 'py-0.5' : '')}>
                <span className="block h-2.5 rounded-e-[4px] bg-chart-a data-[single=true]:bg-chart-bar" data-single={r.b === undefined} style={{ width: width(r.a) }} />
                {r.b !== undefined && <span className="block h-2.5 rounded-e-[4px] bg-chart-b" style={{ width: width(r.b) }} />}
              </span>
              <span className="num whitespace-nowrap text-end text-[13px] font-semibold text-ink">{r.value}</span>
              {on && r.note && (
                <span role="tooltip" className="pointer-events-none absolute -top-7 start-[11.75rem] z-10 whitespace-nowrap rounded-md bg-ink px-2.5 py-1 text-xs text-paper shadow-pop">
                  {r.note}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </figure>
  )
}

/** the two series' names with their colours; text stays in the ink colours */
export function Legend({ names }: { names: [string, string] }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-2">
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2.5 rounded-[3px] bg-chart-a" />
        {names[0]}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2.5 rounded-[3px] bg-chart-b" />
        {names[1]}
      </span>
    </div>
  )
}
