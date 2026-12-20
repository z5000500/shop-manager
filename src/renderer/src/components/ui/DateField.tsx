import { useEffect, useState } from 'react'
import { Popover } from 'radix-ui'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import type { Lang } from '@/data/types'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { fmtShortDate } from '@/lib/format'
import { addDays, dateOfHijri, hijriMonthDays, hijriOf, localDay, monthTitle, noonOf, weekdayNames, type Ymd } from '@/lib/hijri'
import { useSettings, type DateMode } from '@/store/settings'
import { inputClass } from './Input'

/** the calendar the owner reads first (Settings → Dates and language) */
export const primaryCalendar = (mode: DateMode): 'g' | 'h' => (mode === 'h' || mode === 'hg' ? 'h' : 'g')

const TEXT = {
  ar: { today: 'اليوم', prev: 'الشهر السابق', next: 'الشهر التالي' },
  en: { today: 'Today', prev: 'Previous month', next: 'Next month' }
}

/**
 * A day picker that follows the shop's primary calendar: a Hijri month grid
 * when the Hijri date comes first in Settings, a Gregorian one otherwise, with
 * the same day written in the other calendar underneath. Days are plain
 * "YYYY-MM-DD" local days, like the other date fields.
 */
export function DateField({ id, value, onChange, min, max, className, 'aria-label': ariaLabel }: { id?: string; value: string; onChange: (day: string) => void; min?: string; max?: string; className?: string; 'aria-label'?: string }) {
  const { lang, dir } = useI18n()
  const dateMode = useSettings((s) => s.dateMode)
  const cal = primaryCalendar(dateMode)
  const [open, setOpen] = useState(false)
  const main = fmtShortDate(value, lang, cal)
  const other = dateMode === 'g' || dateMode === 'h' ? '' : fmtShortDate(value, lang, cal === 'h' ? 'g' : 'h')
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" id={id} aria-label={ariaLabel} className={cn(inputClass, 'flex items-center gap-2 text-start', className)}>
          <CalendarDays className="size-4 shrink-0 text-ink-3" />
          <span className="num min-w-0 flex-1 truncate">{main}</span>
          {other && <span className="num shrink-0 text-2xs text-ink-3">{other}</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content dir={dir} align="start" sideOffset={6} className="z-50 w-[304px] rounded-xl bg-sheet p-3 shadow-pop outline-none">
          <MonthGrid
            cal={cal}
            value={value}
            min={min}
            max={max}
            lang={lang}
            dir={dir}
            onPick={(d) => {
              onChange(d)
              setOpen(false)
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function viewOf(day: string, cal: 'g' | 'h'): Ymd {
  const d = noonOf(day)
  return cal === 'h' ? { ...hijriOf(d), d: 1 } : { y: d.getFullYear(), m: d.getMonth() + 1, d: 1 }
}

function MonthGrid({ cal, value, min, max, lang, dir, onPick }: { cal: 'g' | 'h'; value: string; min?: string; max?: string; lang: Lang; dir: 'rtl' | 'ltr'; onPick: (day: string) => void }) {
  const text = TEXT[lang]
  const [view, setView] = useState(() => viewOf(value, cal))
  useEffect(() => setView(viewOf(value, cal)), [value, cal])

  const first = cal === 'h' ? dateOfHijri(view) : new Date(view.y, view.m - 1, 1, 12)
  const count = cal === 'h' ? hijriMonthDays(view.y, view.m) : new Date(view.y, view.m, 0).getDate()
  const today = localDay(new Date())
  const shift = (delta: number) => {
    let m = view.m + delta
    let y = view.y
    if (m < 1) {
      m = 12
      y--
    } else if (m > 12) {
      m = 1
      y++
    }
    setView({ y, m, d: 1 })
  }
  const Prev = dir === 'rtl' ? ChevronRight : ChevronLeft
  const Next = dir === 'rtl' ? ChevronLeft : ChevronRight
  const cells: (Date | null)[] = [...Array<null>(first.getDay()).fill(null), ...Array.from({ length: count }, (_, i) => addDays(first, i))]

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => shift(-1)} className="inline-flex size-8 items-center justify-center rounded-md text-ink-2 hover:bg-paper-2" aria-label={text.prev} title={text.prev}>
          <Prev className="size-4" />
        </button>
        <span className="text-sm font-semibold text-ink">{monthTitle(first, cal, lang)}</span>
        <button type="button" onClick={() => shift(1)} className="inline-flex size-8 items-center justify-center rounded-md text-ink-2 hover:bg-paper-2" aria-label={text.next} title={text.next}>
          <Next className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {weekdayNames(lang).map((w) => (
          <span key={w} className="py-1 text-2xs text-ink-3">
            {w}
          </span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={`b${i}`} />
          const day = localDay(d)
          const off = (!!min && day < min) || (!!max && day > max)
          const on = day === value
          return (
            <button
              key={day}
              type="button"
              disabled={off}
              onClick={() => onPick(day)}
              aria-pressed={on}
              className={cn(
                'num h-9 rounded-md text-[13px] transition-colors disabled:text-ink-3/50',
                on ? 'bg-rail font-semibold text-on-rail' : 'text-ink hover:bg-paper-2',
                day === today && !on && 'font-semibold text-mada'
              )}
            >
              {cal === 'h' ? hijriOf(d).d : d.getDate()}
            </button>
          )
        })}
      </div>
      <div className="flex items-center justify-between border-t border-rule-soft pt-2">
        <span className="num text-2xs text-ink-3">{fmtShortDate(value, lang, cal === 'h' ? 'g' : 'h')}</span>
        <button type="button" onClick={() => onPick(today)} disabled={(!!min && today < min) || (!!max && today > max)} className="text-[13px] font-medium text-mada hover:underline disabled:text-ink-3">
          {text.today}
        </button>
      </div>
    </div>
  )
}
