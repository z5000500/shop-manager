/**
 * The business day a moment belongs to. The shop sets when its day ends
 * ("02:00"): a sale at 01:30 still counts for the day before. Local time of
 * this computer (the shop's time zone).
 */
export function businessDateOf(at: Date, closingTime: string): string {
  const [h, m] = closingTime.split(':').map(Number)
  const shifted = new Date(at.getTime() - ((h || 0) * 60 + (m || 0)) * 60_000)
  return localDay(shifted)
}

/** "YYYY-MM-DD" in local time */
export const localDay = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
