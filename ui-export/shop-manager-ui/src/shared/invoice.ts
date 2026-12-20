import { allocate, lineAmount, splitGross, type BasisPoints, type Halalas, type Milli } from './money'

export interface PricedLine {
  /** incl. VAT, per unit (per kg for weighed units) */
  unitPrice: Halalas
  qty: Milli
  taxRate: BasisPoints
}

export interface LineTotals {
  /** before the invoice discount, incl. VAT */
  gross: Halalas
  discount: Halalas
  net: Halalas
  tax: Halalas
}

export interface Totals {
  lines: LineTotals[]
  gross: Halalas
  discount: Halalas
  net: Halalas
  tax: Halalas
  total: Halalas
}

/**
 * Prices are VAT-inclusive (shelf prices). Per line: gross = qty × price;
 * the invoice discount is spread over the lines by value (exact to the halala);
 * each line's discounted gross is split into net + VAT once. Totals are sums
 * of lines, so the customer pays exactly the shelf prices minus the discount.
 * The till and the database both use this, so a saved invoice matches the screen.
 */
export function computeTotals(lines: PricedLine[], discount: Halalas): Totals {
  const grosses = lines.map((l) => lineAmount(l.unitPrice, l.qty))
  const gross = grosses.reduce((a, b) => a + b, 0)
  const disc = Math.min(Math.max(discount, 0), gross)
  const shares = allocate(disc, grosses)
  const out = lines.map((l, i) => {
    const { net, tax } = splitGross(grosses[i] - shares[i], l.taxRate)
    return { gross: grosses[i], discount: shares[i], net, tax }
  })
  const net = out.reduce((a, l) => a + l.net, 0)
  const tax = out.reduce((a, l) => a + l.tax, 0)
  return { lines: out, gross, discount: disc, net, tax, total: net + tax }
}

/** status of a new invoice from the part left on the customer's account */
export const saleStatus = (credit: Halalas, total: Halalas): 'paid' | 'partial' | 'credit' => (credit === 0 ? 'paid' : credit === total ? 'credit' : 'partial')
