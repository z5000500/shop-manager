/**
 * Expiry dates (owner, 2026-11-28): a product may carry one date, the nearest
 * expiry on the shelf, and a warning period: a month by default, or two, two
 * and a half or three months. The inventory page and the bell warn once the
 * date is within that period, and again once it has passed.
 */

/** the warning periods the owner can choose, in days: 1, 2, 2½ and 3 months */
export const EXPIRY_WARN_DAYS = [30, 60, 75, 90] as const
export const DEFAULT_WARN_DAYS = 30

/** 'YYYY-MM-DD' that is a real calendar day */
export function isDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** whole days from today to the expiry day: 0 = it expires today, −3 = it expired three days ago */
export function daysLeft(expiresOn: string, today: Date = new Date()): number {
  const [y, m, d] = expiresOn.split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000)
}

export type ExpiryState = 'expired' | 'soon' | 'ok'

/** expired once the day has passed; «soon» within the warning period (the expiry day itself included) */
export function expiryState(expiresOn: string | null | undefined, warnDays: number = DEFAULT_WARN_DAYS, today: Date = new Date()): ExpiryState | null {
  if (!expiresOn) return null
  const left = daysLeft(expiresOn, today)
  return left < 0 ? 'expired' : left <= warnDays ? 'soon' : 'ok'
}
