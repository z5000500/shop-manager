import { round, type Halalas, type Milli } from './money'

/**
 * The weighted average (owner's decision 2, confirmed 2026-11-05): the new
 * cost of one base unit = (stock held × current cost + value received) ÷
 * (stock held + quantity received). With nothing in stock to weigh (none left,
 * or stock not tracked) the purchase price is the new cost.
 * Example: 10 pieces at 1.00 in stock, 20 bought at 1.30 → 1.20 a piece.
 * Used by the database and by the demo screens, so both give the same number.
 */
export function weightedCost(held: Milli | null, currentCost: Halalas, receivedValue: Halalas, received: Milli): Halalas {
  const h = held !== null && held > 0 ? held : 0
  return round((h * currentCost + receivedValue * 1000) / (h + received))
}
