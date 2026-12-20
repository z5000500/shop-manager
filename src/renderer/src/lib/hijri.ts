import type { Lang } from '@/data/types'

/*
 * Umm al-Qura (Hijri) dates. The browser knows this calendar for formatting
 * (Intl), but not the other way round, so a Hijri day is turned into a
 * Gregorian one by a tabular estimate corrected against Intl: the tabular
 * calendar is never more than a couple of days off Umm al-Qura.
 */

export interface Ymd {
  y: number
  m: number
  d: number
}

const DAY = 86_400_000
const numeric = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric' })

/** a local calendar day at noon: safe from any clock change at midnight */
export const noonOf = (day: string): Date => new Date(day + 'T12:00:00')
export const localDay = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12)

export function hijriOf(date: Date): Ymd {
  const p = numeric.formatToParts(date)
  const get = (type: string) => Number(p.find((x) => x.type === type)?.value ?? 0)
  return { y: get('year'), m: get('month'), d: get('day') }
}

const cmp = (a: Ymd, b: Ymd) => a.y - b.y || a.m - b.m || a.d - b.d

/** the Gregorian day (local noon) of a Hijri date; a day past the end of a short month lands on its last day */
export function dateOfHijri(h: Ymd): Date {
  // tabular Islamic calendar: days since 1 Muharram 1 AH, which is Julian day 1948439.5
  const days = Math.ceil(29.5 * (h.m - 1)) + (h.y - 1) * 354 + Math.floor((3 + 11 * h.y) / 30) + h.d - 1
  const utc = new Date((1948439.5 + days - 2440587.5) * DAY)
  let date = new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate(), 12)
  for (let i = 0; i < 8; i++) {
    const got = hijriOf(date)
    const c = cmp(got, h)
    if (c === 0) return date
    // the target day does not exist (a 29-day month): stay on the last day of that month
    if (c > 0 && got.y === h.y && got.m === h.m && h.d > got.d) return date
    if (c > 0 && (got.m !== h.m || got.y !== h.y) && hijriOf(addDays(date, -1)).m === h.m && h.d > 29) return addDays(date, -1)
    date = addDays(date, c < 0 ? 1 : -1)
  }
  return date
}

export function hijriMonthDays(y: number, m: number): number {
  const first = dateOfHijri({ y, m, d: 1 })
  const next = dateOfHijri(m === 12 ? { y: y + 1, m: 1, d: 1 } : { y, m: m + 1, d: 1 })
  return Math.round((next.getTime() - first.getTime()) / DAY)
}

const locale = (lang: Lang, cal: 'g' | 'h') => (cal === 'h' ? (lang === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-latn' : 'en-GB-u-ca-islamic-umalqura') : lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB-u-ca-gregory')

/** "جمادى الآخرة 1448" / "November 2026" for the month a date falls in */
export function monthTitle(date: Date, cal: 'g' | 'h', lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang, cal), { month: 'long', year: 'numeric' }).format(date).replace(/\s?AH$/, '')
}

/** short weekday names from Sunday to Saturday */
export function weekdayNames(lang: Lang): string[] {
  const f = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB', { weekday: 'short' })
  // 15 November 2026 is a Sunday
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(2026, 10, 15 + i, 12)))
}
