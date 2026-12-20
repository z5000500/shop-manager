import type { Lang } from '@/data/types'
import type { DateMode } from '@/store/settings'

/* Dates are stored as ISO strings and converted for display only.
   Every format uses Western digits (nu-latn). */

const cache = new Map<string, Intl.DateTimeFormat>()
function dtf(locale: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = locale + JSON.stringify(opts)
  let f = cache.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat(locale, opts)
    cache.set(key, f)
  }
  return f
}

const greg = (lang: Lang) => (lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB-u-ca-gregory')
const hijri = (lang: Lang) => (lang === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-latn' : 'en-GB-u-ca-islamic-umalqura')

/** a bare "YYYY-MM-DD" is a local day, not UTC midnight */
const toDate = (d: Date | string): Date => (typeof d === 'string' ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? d + 'T00:00:00' : d) : d)

/** "3 نوفمبر 2026 · 23 جمادى الأولى 1448 هـ" according to the date-display setting */
export function fmtLongDate(d: Date | string, lang: Lang, mode: DateMode, weekday = false): string {
  const date = toDate(d)
  const g = dtf(greg(lang), { weekday: weekday ? 'long' : undefined, day: 'numeric', month: 'long', year: 'numeric' }).format(date)
  const h = dtf(hijri(lang), { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
  const gNoWeekday = weekday ? dtf(greg(lang), { day: 'numeric', month: 'long', year: 'numeric' }).format(date) : g
  const wd = weekday ? dtf(greg(lang), { weekday: 'long' }).format(date) : ''
  switch (mode) {
    case 'g':
      return g
    case 'h':
      return weekday ? `${wd}، ${h}` : h
    case 'hg':
      return `${weekday ? wd + '، ' : ''}${h} · ${gNoWeekday}`
    default:
      return `${g} · ${h}`
  }
}

/** short numeric date "03/11/2026" (+ hijri "23/05/1448" when enabled) */
export function fmtShortDate(d: Date | string, lang: Lang, mode: DateMode): string {
  const date = toDate(d)
  const g = dtf('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date)
  const h = dtf('en-GB-u-ca-islamic-umalqura', { day: '2-digit', month: '2-digit', year: 'numeric' })
    .format(date)
    .replace(/\s?AH$/, '')
  const hLabel = lang === 'ar' ? `${h} هـ` : `${h} AH`
  switch (mode) {
    case 'g':
      return g
    case 'h':
      return hLabel
    case 'hg':
      return `${hLabel} · ${g}`
    default:
      return `${g} · ${hLabel}`
  }
}

/** "8:05 م" / "8:05 PM" */
export function fmtTime(d: Date | string, lang: Lang): string {
  return dtf(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(toDate(d))
}

/** whole days between a date and now */
export function daysSince(d: Date | string): number {
  // calendar days, so anything earlier today is 0 ("today")
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  return Math.round((start(new Date()) - start(toDate(d))) / 86_400_000)
}

export function isSameDay(a: Date | string, b: Date | string): boolean {
  const x = toDate(a)
  const y = toDate(b)
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate()
}

const relFmt: Partial<Record<Lang, Intl.RelativeTimeFormat>> = {}
/** "قبل ساعتين" / "2 hours ago"; older than a week falls back to the date */
export function fmtRelative(d: Date | string, lang: Lang, now: Date = new Date()): string {
  const rf = (relFmt[lang] ??= new Intl.RelativeTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB', { numeric: 'auto' }))
  const diff = (toDate(d).getTime() - now.getTime()) / 1000
  const abs = Math.abs(diff)
  if (abs < 60) return rf.format(0, 'minute')
  if (abs < 3600) return rf.format(Math.round(diff / 60), 'minute')
  if (abs < 86_400) return rf.format(Math.round(diff / 3600), 'hour')
  if (abs < 7 * 86_400) return rf.format(Math.round(diff / 86_400), 'day')
  return fmtShortDate(d, lang, 'g')
}
