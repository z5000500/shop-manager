import { describe, expect, it } from 'vitest'
import type { Category, Product } from '../../shared/types'
import { BUILTIN_UNITS } from '../../shared/units'
import * as t from '../db/schema'
import { getCatalog, importCatalog, saveProduct } from './catalog'
import { testShop } from './testing'

/** phase 4.2: the demo catalogue becomes the shop's own, and screens not yet connected still move stock and cost */

const cats: Category[] = [
  { id: 'dairy-m', parentId: 'dairy', name: { ar: 'حليب ولبن', en: 'Milk & laban' } },
  { id: 'dairy', name: { ar: 'ألبان وبيض', en: 'Dairy & eggs' } }
]
const milk: Product = {
  id: 'p1',
  name: { ar: 'حليب طازج', en: 'Fresh milk' },
  categoryId: 'dairy-m',
  taxRate: 1500,
  stock: 24_000,
  reorderAt: 6_000,
  active: true,
  avgCost: true,
  units: [
    { id: 'u1', name: { ar: 'حبة', en: 'Piece' }, saleType: 'piece', defId: 'piece', factor: 1, barcode: '6281234567890', price: 650, minPrice: 600, cost: 520 },
    { id: 'u2', name: { ar: 'كرتون', en: 'Carton' }, saleType: 'piece', defId: 'carton', factor: null, barcode: '2000000000015', price: 7200, minPrice: 7000, cost: 6000 }
  ]
}

describe('demo catalogue copied into the shop', () => {
  it('keeps the ids, the sub-categories and the opening stock', () => {
    const s = testShop()
    expect(importCatalog(s.ctx, { categories: cats, unitDefs: BUILTIN_UNITS, products: [milk] })).toEqual({ products: 1, categories: 2 })
    const c = getCatalog(s.ctx)
    expect(c.products).toHaveLength(1)
    expect(c.products[0]).toMatchObject({ id: 'p1', stock: 24_000, units: [{ id: 'u1', factor: 1 }, { id: 'u2', factor: null }] })
    expect(c.categories.find((x) => x.id === 'dairy-m')?.parentId).toBe('dairy')
    const moves = s.db.select().from(t.stockMoves).all()
    expect(moves).toMatchObject([{ productId: 'p1', qty: 24_000, kind: 'opening' }])
  })

  it('happens only into an empty shop', () => {
    const s = testShop()
    importCatalog(s.ctx, { categories: cats, unitDefs: [], products: [milk] })
    expect(() => importCatalog(s.ctx, { categories: cats, unitDefs: [], products: [milk] })).toThrow(/already has/)
  })

  it('then saves like any other product', () => {
    const s = testShop()
    importCatalog(s.ctx, { categories: cats, unitDefs: [], products: [milk] })
    const { id: _id, units, createdAt: _c, updatedAt: _u, ...rest } = milk
    const { product } = saveProduct(s.ctx, { ...rest, id: 'p1', units: units.map((u) => (u.id === 'u1' ? { ...u, price: 700 } : u)) })
    expect(product.units[0].price).toBe(700)
    expect(product.stock).toBe(24_000)
  })
})
