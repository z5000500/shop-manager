import { addTax, parseMoney, splitGross, type BasisPoints } from './money'

/*
 * Cost is shown in two boxes side by side, «التكلفة» (before VAT) and
 * «مع الضريبة» (with VAT); typing in either one fills the other (owner,
 * 2026-11-13, replacing the "type prices with / before VAT" switch). The
 * with-VAT figure is the one that is saved, as before.
 */

const s2 = (h: number) => (h / 100).toFixed(2)

/** «التكلفة» → «مع الضريبة»; empty while the typed text is not a number yet */
export function grossOf(net: string, rate: BasisPoints): string {
  const v = parseMoney(net)
  return v === null ? '' : s2(addTax(v, rate).gross)
}

/** «مع الضريبة» → «التكلفة» */
export function netOf(gross: string, rate: BasisPoints): string {
  const v = parseMoney(gross)
  return v === null ? '' : s2(splitGross(v, rate).net)
}
