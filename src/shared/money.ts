/**
 * Money and quantity arithmetic. No floating-point totals anywhere:
 *  - money is integer halalas (1/100 of the currency unit)
 *  - quantities are integer milli-units (1 piece = 1000, 1.245 kg = 1245)
 *  - tax rates are basis points (15% = 1500)
 * Rounding is half away from zero, applied per invoice line.
 */
export type Halalas = number
export type Milli = number
export type BasisPoints = number

export const round = (x: number): number => Math.sign(x) * Math.round(Math.abs(x))

const ARABIC_INDIC = /[٠-٩۰-۹]/g
/** Converts Arabic-Indic digits to Western digits (the app shows Western digits only). */
export function westernDigits(input: string): string {
  return input.replace(ARABIC_INDIC, (d) => {
    const c = d.charCodeAt(0)
    return String(c >= 0x06f0 ? c - 0x06f0 : c - 0x0660)
  })
}

/** Exact decimal string → integer with `scale` decimals (half-up). null when not a number. */
export function parseFixed(input: string, scale: number): number | null {
  const s = westernDigits(input).trim().replace(/[,\s٬]/g, '').replace('٫', '.')
  if (s === '' || s === '.' || s === '-' || !/^-?\d*(\.\d*)?$/.test(s)) return null
  const negative = s.startsWith('-')
  const [intPart = '0', fracPart = ''] = s.replace('-', '').split('.')
  const padded = (fracPart + '0'.repeat(scale + 1)).slice(0, scale + 1)
  let value = Number(intPart || '0') * 10 ** scale + Number(padded.slice(0, scale) || '0')
  if (Number(padded[scale]) >= 5) value += 1
  return negative ? -value : value
}

export const parseMoney = (s: string): Halalas | null => parseFixed(s, 2)
export const parseQty = (s: string): Milli | null => parseFixed(s, 3)

/** price per unit × quantity (milli) → line amount */
export const lineAmount = (unitPrice: Halalas, qty: Milli): Halalas => round((unitPrice * qty) / 1000)

/** Splits a tax-inclusive amount into net + tax. */
export function splitGross(gross: Halalas, rate: BasisPoints): { net: Halalas; tax: Halalas } {
  const net = round((gross * 10000) / (10000 + rate))
  return { net, tax: gross - net }
}

/** Adds tax to a net amount. */
export function addTax(net: Halalas, rate: BasisPoints): { tax: Halalas; gross: Halalas } {
  const tax = round((net * rate) / 10000)
  return { tax, gross: net + tax }
}

/** Distributes `amount` over `weights` proportionally (largest remainder), exact to the halala. */
export function allocate(amount: Halalas, weights: number[]): Halalas[] {
  const total = weights.reduce((a, b) => a + b, 0)
  if (total <= 0 || amount === 0) return weights.map(() => 0)
  const raw = weights.map((w) => (amount * w) / total)
  const floored = raw.map((r) => Math.trunc(r))
  let rest = amount - floored.reduce((a, b) => a + b, 0)
  const order = raw
    .map((r, i) => ({ i, frac: Math.abs(r - Math.trunc(r)) }))
    .sort((a, b) => b.frac - a.frac)
  for (let k = 0; rest !== 0 && k < order.length; k++) {
    const step = Math.sign(rest)
    floored[order[k].i] += step
    rest -= step
  }
  return floored
}

const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nf3 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 })

/** 1234.5 SAR → "1,234.50" (Western digits in every language) */
export const fmtMoney = (h: Halalas): string => nf2.format(h / 100)
/** Money as typed in an input (no grouping) */
export const moneyInput = (h: Halalas): string => (h / 100).toFixed(2)
/** Weight quantity, always 3 decimals */
export const fmtWeight = (m: Milli): string => nf3.format(m / 1000)
/** Piece quantity, no trailing zeros */
export const fmtCount = (m: Milli): string => nf0.format(m / 1000)
export const fmtPercent = (bp: BasisPoints): string => `${nf0.format(bp / 100)}%`
