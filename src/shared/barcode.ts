/**
 * EAN-13 helpers. Products without a manufacturer barcode get an internal
 * code in the GS1 "restricted circulation" range (prefix 20), which is
 * reserved for in-store use, so it can never clash with a real product.
 */
export function ean13CheckDigit(body12: string): string {
  const sum = body12.split('').reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0)
  return String((10 - (sum % 10)) % 10)
}

export const isEan13 = (code: string): boolean => /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === code[12]

export function generateInternalBarcode(taken: Set<string>, random: () => number = Math.random): string {
  for (;;) {
    let body = '20'
    for (let i = 0; i < 10; i++) body += String(Math.floor(random() * 10))
    const code = body + ean13CheckDigit(body)
    if (!taken.has(code)) return code
  }
}

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const R = L.map((c) => c.replace(/./g, (b) => (b === '0' ? '1' : '0')))
const G = R.map((c) => c.split('').reverse().join(''))
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']

/** 95 modules ("1" = bar) for a valid EAN-13, or null */
export function ean13Modules(code: string): string | null {
  if (!isEan13(code)) return null
  const d = code.split('').map(Number)
  const parity = PARITY[d[0]]
  let bits = '101'
  for (let i = 1; i <= 6; i++) bits += (parity[i - 1] === 'L' ? L : G)[d[i]]
  bits += '01010'
  for (let i = 7; i <= 12; i++) bits += R[d[i]]
  return bits + '101'
}
