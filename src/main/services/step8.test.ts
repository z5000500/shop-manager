import { describe, expect, it } from 'vitest'
import type { Category, Product } from '../../shared/types'
import { addAccount, addContact } from './accounts'
import { importCatalog } from './catalog'
import { cancelInvoice, getSales, replaceInvoice, replacementNote, returnItems, saleEffects, sell } from './sales'
import { closeShift, getShiftFigures, getShifts, openShift } from './shifts'
import { testShop } from './testing'
import { getUsers } from './users'

/** phase 4.4: what the till and the invoices page get back after each operation */

const cats: Category[] = [{ id: 'dairy', name: { ar: 'ألبان', en: 'Dairy' } }]
const milk: Product = {
  id: 'p1',
  name: { ar: 'حليب', en: 'Milk' },
  categoryId: 'dairy',
  taxRate: 1500,
  stock: 10_000,
  active: true,
  units: [{ id: 'u-milk', name: { ar: 'حبة', en: 'Piece' }, saleType: 'piece', defId: 'piece', factor: 1, barcode: '6281234567890', price: 650, minPrice: 600, cost: 520 }]
}

function shop() {
  const s = testShop('2026-11-13T07:00:00.000Z')
  importCatalog(s.ctx, { categories: cats, unitDefs: [], products: [milk] })
  const contact = addContact(s.ctx, { name: 'أبو فهد', kind: 'individual', categoryId: 'customers' })
  const account = addAccount(s.ctx, { account: { contactId: contact.id, type: 'debtor', currency: 'SAR' } })
  openShift(s.ctx, { openingFloat: 50_000 })
  return { ...s, accountId: account.id }
}
const two = { productId: 'p1', unitId: 'u-milk', qty: 2000, unitPrice: 650 }

describe('what a sale gives back to the screens', () => {
  it('a credit sale: its entry on the account and the new stock', () => {
    const s = shop()
    const inv = sell(s.ctx, { lines: [two], discount: 0, customerAccountId: s.accountId, payments: [{ method: 'credit', amount: 1300 }] })
    const fx = saleEffects(s.db, { invoiceIds: [inv.id], noteIds: [] })
    expect(fx.entries).toMatchObject([{ accountId: s.accountId, kind: 'debt', amount: 1300, ref: { type: 'invoice', number: inv.number } }])
    expect(fx.stock).toEqual([{ productId: 'p1', stock: 8_000 }])
  })

  it('a cash sale: no entry, only stock', () => {
    const s = shop()
    const inv = sell(s.ctx, { lines: [two], discount: 0, payments: [{ method: 'cash', amount: 1300 }], tendered: 2000 })
    expect(inv).toMatchObject({ number: '000001', total: 1300, change: 700, status: 'paid' })
    expect(saleEffects(s.db, { invoiceIds: [inv.id], noteIds: [] })).toEqual({ entries: [], stock: [{ productId: 'p1', stock: 8_000 }] })
  })

  it('a return given back to the account, then a cancellation', () => {
    const s = shop()
    const inv = sell(s.ctx, { lines: [two], discount: 0, customerAccountId: s.accountId, payments: [{ method: 'credit', amount: 1300 }] })
    const note = returnItems(s.ctx, { invoiceId: inv.id, picks: [{ index: 0, qty: 1000, restock: 'sellable' }], refund: [{ method: 'credit', amount: 650 }], reason: 'تالفة العبوة' })
    const fx = saleEffects(s.db, { invoiceIds: [], noteIds: [note.id] })
    expect(fx.entries).toMatchObject([{ kind: 'payment', amount: 650, ref: { type: 'credit-note', number: note.number } }])
    expect(fx.stock).toEqual([{ productId: 'p1', stock: 9_000 }])
    const cx = cancelInvoice(s.ctx, { invoiceId: inv.id, reason: 'أُلغيت' })
    expect(saleEffects(s.db, { invoiceIds: [], noteIds: [cx.id] }).stock).toEqual([{ productId: 'p1', stock: 10_000 }])
    expect(getSales(s.ctx).invoices[0].status).toBe('cancelled')
  })

  it('an edit: the new invoice, the original marked replaced, and the credit note between them', () => {
    const s = shop()
    const inv = sell(s.ctx, { lines: [two], discount: 0, payments: [{ method: 'cash', amount: 1300 }] })
    const next = replaceInvoice(s.ctx, { originalId: inv.id, draft: { lines: [{ ...two, qty: 3000 }], discount: 0, payments: [{ method: 'cash', amount: 1950 }] }, reason: 'نسي حبة' })
    const note = replacementNote(s.db, inv.id)
    expect(note).toMatchObject({ kind: 'replace', invoiceId: inv.id, total: 1300 })
    expect(next.replaces).toEqual({ id: inv.id, number: inv.number })
    expect(saleEffects(s.db, { invoiceIds: [next.id], noteIds: [note.id] }).stock).toEqual([{ productId: 'p1', stock: 7_000 }])
  })
})

describe('shifts and people', () => {
  it('opening a new shift ends the one still taking money; it waits for its closing', () => {
    const s = shop()
    sell(s.ctx, { lines: [two], discount: 0, payments: [{ method: 'cash', amount: 1300 }] })
    const first = getShifts(s.ctx)[0]
    expect(getShiftFigures(s.ctx, { shiftId: first.id })).toMatchObject({ invoices: 1, salesTotal: 1300 })
    s.later(60 * 16)
    openShift(s.ctx, { openingFloat: 50_000 })
    const all = getShifts(s.ctx)
    expect(all).toHaveLength(2)
    expect(all.every((x) => !x.closedAt)).toBe(true)
    const closed = closeShift(s.ctx, { shiftId: first.id, entered: { cash: 1300, mada: null, transfer: null } })
    expect(closed.closing).toMatchObject({ expected: 1300, counted: 1300, difference: 0 })
  })

  it('names the owner and says who is acting', () => {
    const s = shop()
    const { users, actingUserId } = getUsers(s.ctx)
    expect(actingUserId).toBe(s.ownerId)
    expect(users).toEqual([{ id: s.ownerId, name: 'المالك', role: 'owner', employeeId: undefined }])
  })
})
