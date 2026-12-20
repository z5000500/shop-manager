import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { daysLeft, expiryState } from '../../shared/expiry'
import * as t from '../db/schema'
import { addCategory, getCatalog, saveProduct, setExpiry, type ProductInput } from './catalog'
import { testShop } from './testing'

/**
 * Expiry dates (owner, 2026-11-28): one date per product, the nearest on the
 * shelf, and how early to be warned (a month by default; two, two and a half
 * or three months).
 */
function shop() {
  const s = testShop()
  const c = addCategory(s.ctx, { name: { ar: 'ألبان', en: 'Dairy' } })
  const input = (over: Partial<ProductInput> = {}): ProductInput => ({
    name: { ar: 'زبادي', en: 'Yoghurt' },
    categoryId: c.id,
    taxRate: 1500,
    stock: 24_000,
    active: true,
    avgCost: true,
    units: [{ name: { ar: 'علبة', en: 'Cup' }, saleType: 'piece', factor: 1, barcode: '6280000000401', price: 250, minPrice: 250, cost: 150 }],
    ...over
  })
  const yoghurt = saveProduct(s.ctx, input()).product
  const get = () => getCatalog(s.ctx).products.find((p) => p.id === yoghurt.id)!
  return { ...s, input, yoghurt, get }
}

describe('expiry dates', () => {
  it('a product starts with no date and a one-month warning', () => {
    const s = shop()
    expect(s.yoghurt.expiresOn).toBeUndefined()
    expect(s.yoghurt.expiryWarnDays).toBe(30)
  })

  it('the inventory page sets, changes and takes off the date, and the audit log keeps each change', () => {
    const s = shop()
    expect(setExpiry(s.ctx, { productId: s.yoghurt.id, expiresOn: '2026-12-20', warnDays: 60 })).toMatchObject({ expiresOn: '2026-12-20', expiryWarnDays: 60 })
    expect(setExpiry(s.ctx, { productId: s.yoghurt.id, expiresOn: '2027-01-05', warnDays: 75 }).expiresOn).toBe('2027-01-05')
    const off = setExpiry(s.ctx, { productId: s.yoghurt.id, expiresOn: null, warnDays: 75 })
    expect(off.expiresOn).toBeUndefined()
    expect(off.expiryWarnDays).toBe(75)
    const log = s.ctx.db.select().from(t.auditLog).where(eq(t.auditLog.action, 'product.expiry')).all()
    expect(log).toHaveLength(3)
  })

  it('refuses a day that does not exist and a warning period the owner did not offer', () => {
    const s = shop()
    expect(() => setExpiry(s.ctx, { productId: s.yoghurt.id, expiresOn: '2026-02-30', warnDays: 30 })).toThrow(/not a valid date/)
    expect(() => setExpiry(s.ctx, { productId: s.yoghurt.id, expiresOn: '2026-12-20', warnDays: 45 })).toThrow(/how early to be warned/)
    expect(() => saveProduct(s.ctx, s.input({ name: { ar: 'لبن', en: 'Laban' }, expiresOn: '2026-13-01', units: [{ ...s.input().units[0], barcode: '6280000000402' }] }))).toThrow(/not a valid date/)
  })

  it('the product form saves the date; a save that leaves it out keeps it', () => {
    const s = shop()
    saveProduct(s.ctx, { ...s.input({ expiresOn: '2026-12-31', expiryWarnDays: 90 }), id: s.yoghurt.id, units: [s.yoghurt.units[0]] })
    expect(s.get()).toMatchObject({ expiresOn: '2026-12-31', expiryWarnDays: 90 })
    // an import or an older screen that does not know about expiry dates
    saveProduct(s.ctx, { ...s.input(), id: s.yoghurt.id, units: [s.yoghurt.units[0]] })
    expect(s.get()).toMatchObject({ expiresOn: '2026-12-31', expiryWarnDays: 90 })
    // the form clearing the date
    saveProduct(s.ctx, { ...s.input({ expiresOn: null }), id: s.yoghurt.id, units: [s.yoghurt.units[0]] })
    expect(s.get().expiresOn).toBeUndefined()
  })

  it('an untracked product can carry a date too, and a double click saves once', () => {
    const s = shop()
    const bread = saveProduct(s.ctx, s.input({ name: { ar: 'خبز', en: 'Bread' }, stock: null, units: [{ ...s.input().units[0], barcode: '6280000000403' }] })).product
    const a = setExpiry(s.ctx, { productId: bread.id, expiresOn: '2026-12-02', warnDays: 30, opKey: 'exp-1' })
    const b = setExpiry(s.ctx, { productId: bread.id, expiresOn: '2026-12-02', warnDays: 30, opKey: 'exp-1' })
    expect(a).toEqual(b)
    expect(s.ctx.db.select().from(t.auditLog).where(eq(t.auditLog.action, 'product.expiry')).all()).toHaveLength(1)
  })
})

describe('days left and the warning', () => {
  const today = new Date(2026, 10, 28, 15, 30) // 28 Nov 2026, afternoon
  it('counts whole days from today', () => {
    expect(daysLeft('2026-11-28', today)).toBe(0)
    expect(daysLeft('2026-11-29', today)).toBe(1)
    expect(daysLeft('2026-12-28', today)).toBe(30)
    expect(daysLeft('2026-11-25', today)).toBe(-3)
    expect(daysLeft('2027-03-28', today)).toBe(120)
  })
  it('warns within the period, the expiry day included, and says expired the day after', () => {
    expect(expiryState(undefined, 30, today)).toBeNull()
    expect(expiryState('2026-12-28', 30, today)).toBe('soon')
    expect(expiryState('2026-12-29', 30, today)).toBe('ok')
    expect(expiryState('2027-01-27', 60, today)).toBe('soon')
    expect(expiryState('2026-11-28', 30, today)).toBe('soon')
    expect(expiryState('2026-11-27', 30, today)).toBe('expired')
  })
})
