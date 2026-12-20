import { matches, normalizeArabic } from '@/lib/arabic'
import type { Product, ProductUnit } from '@/data/types'
import { useCatalog } from '@/store/catalog'

export interface Hit {
  product: Product
  unit: ProductUnit
}

const live = () => useCatalog.getState().products.filter((p) => p.active)

export function findByBarcode(code: string): Hit | null {
  for (const p of live()) for (const u of p.units) if (u.barcode === code) return { product: p, unit: u }
  return null
}

export function findByPlu(code: string): Hit | null {
  const p = live().find((x) => x.plu === code)
  return p ? { product: p, unit: p.units[0] } : null
}

/**
 * A label printed by a weighing scale: 13 digits starting 21 to 29, then the
 * product's short code (5 digits), then the weight in grams (5 digits), then
 * a check digit. It is read only when no product carries that barcode itself,
 * and only for a product whose short code matches and is sold by weight.
 * Gives the product and the weight in thousandths of a kilo.
 */
export function findByScaleLabel(code: string): { hit: Hit; qty: number } | null {
  if (!/^2[1-9]\d{11}$/.test(code)) return null
  const plu = code.slice(2, 7).replace(/^0+/, '')
  const grams = Number(code.slice(7, 12))
  if (!plu || !grams) return null
  const p = live().find((x) => x.plu && x.plu.replace(/^0+/, '') === plu && x.units[0]?.saleType === 'weight')
  return p ? { hit: { product: p, unit: p.units[0] }, qty: grams } : null
}

/** every sellable unit is its own result, so one click picks product + unit */
export function search(query: string, limit = 8): Hit[] {
  const q = normalizeArabic(query)
  if (!q) return []
  const out: Hit[] = []
  for (const p of live()) {
    const codeHit = p.plu === q || p.units.some((u) => u.barcode?.startsWith(q))
    if (codeHit || matches(q, p.name.ar, p.name.en)) for (const u of p.units) out.push({ product: p, unit: u })
    if (out.length >= limit) break
  }
  return out.slice(0, limit)
}

export const quickProducts = (): Product[] => live().filter((p) => p.quick)

/** "3*101" or "0.750*101": quantity prefix typed before a code */
export function splitQtyPrefix(input: string): { qty: string | null; rest: string } {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[*x×]\s*(.+)$/i.exec(input)
  return m ? { qty: m[1], rest: m[2].trim() } : { qty: null, rest: input.trim() }
}
