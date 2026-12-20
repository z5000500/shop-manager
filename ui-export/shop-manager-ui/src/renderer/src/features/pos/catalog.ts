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
