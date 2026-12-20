import { describe, expect, it } from 'vitest'
import { ROLE_CAPS } from '../../shared/permissions'
import type { Category, Product } from '../../shared/types'
import { addAccount, addContact } from './accounts'
import { addUser, auditList, can, hashSecret, listUserAccounts, managerApproves, secretMatches, sessionInfo, signIn, signInNeeded, updateUser, workingUser } from './auth'
import { importCatalog, stockHistory } from './catalog'
import { getNoticeState, markNoticesRead } from './notices'
import { accountSales, getSales, returnItems, sell } from './sales'
import { finishSetup } from './setup'
import { openShift } from './shifts'
import { testShop } from './testing'

/** round B: reading sales by period, sign-in and roles, first-run setup, read notices */

const cats: Category[] = [{ id: 'dairy', name: { ar: 'ألبان', en: 'Dairy' } }]
const milk: Product = {
  id: 'p1',
  name: { ar: 'حليب', en: 'Milk' },
  categoryId: 'dairy',
  taxRate: 1500,
  stock: 100_000,
  active: true,
  units: [{ id: 'u-milk', name: { ar: 'حبة', en: 'Piece' }, saleType: 'piece', defId: 'piece', factor: 1, barcode: '6281234567890', price: 650, minPrice: 600, cost: 520 }]
}
const one = { productId: 'p1', unitId: 'u-milk', qty: 1000, unitPrice: 650 }

function shop() {
  const s = testShop('2026-09-01T07:00:00.000Z')
  importCatalog(s.ctx, { categories: cats, unitDefs: [], products: [milk] })
  const contact = addContact(s.ctx, { name: 'أبو فهد', kind: 'individual', categoryId: 'customers' })
  const account = addAccount(s.ctx, { account: { contactId: contact.id, type: 'debtor', currency: 'SAR' } })
  openShift(s.ctx, { openingFloat: 0 })
  const cash = () => sell(s.ctx, { lines: [one], discount: 0, payments: [{ method: 'cash', amount: 650 }] })
  const credit = () => sell(s.ctx, { lines: [one], discount: 0, customerAccountId: account.id, payments: [{ method: 'credit', amount: 650 }] })
  return { ...s, accountId: account.id, cash, credit }
}

describe('sales are read by period', () => {
  it('gives the invoices of the period, and an older invoice only when a credit note of the period points at it', () => {
    const s = shop()
    const old1 = s.cash() // 1 Sep
    const old2 = s.credit()
    s.setClock('2026-11-10T09:00:00.000Z')
    const recent = s.cash()
    // a return today on the September invoice
    const note = returnItems(s.ctx, { invoiceId: old1.id, picks: [{ index: 0, qty: 1000, restock: 'sellable' }], refund: [{ method: 'cash', amount: 650 }], reason: 'مرتجع' })

    const all = getSales(s.ctx)
    expect(all.invoices.map((i) => i.number)).toEqual(['000001', '000002', '000003'])
    expect(all.nextNumber).toBe('000004')

    const window = getSales(s.ctx, { since: '2026-11-01T00:00:00.000Z' })
    // old1 comes with its credit note; old2 stays out
    expect(window.invoices.map((i) => i.number)).toEqual([old1.number, recent.number])
    expect(window.creditNotes.map((n) => n.id)).toEqual([note.id])
    expect(window.invoices[0].lines).toHaveLength(1)

    const older = getSales(s.ctx, { before: '2026-11-01T00:00:00.000Z' })
    expect(older.invoices.map((i) => i.number)).toEqual([old1.number, old2.number])
    // an invoice always comes with all its credit notes, so what is left to give back is right
    expect(older.creditNotes.map((n) => n.id)).toEqual([note.id])
  })

  it('finds an invoice by its number whatever its date', () => {
    const s = shop()
    s.cash()
    s.setClock('2026-11-10T09:00:00.000Z')
    s.cash()
    expect(getSales(s.ctx, { number: '000001', exact: true }).invoices.map((i) => i.number)).toEqual(['000001'])
    expect(getSales(s.ctx, { number: '0000' }).invoices).toHaveLength(2)
    expect(getSales(s.ctx, { number: '999', exact: true }).invoices).toEqual([])
  })

  it('lists a customer’s sales without lines, and a product’s movements with their documents', () => {
    const s = shop()
    const a = s.credit()
    s.cash()
    const docs = accountSales(s.ctx, { accountIds: [s.accountId] })
    expect(docs).toMatchObject([{ number: a.number, total: 650, customerAccountId: s.accountId, status: 'credit', paidBy: [] }])
    const note = returnItems(s.ctx, { invoiceId: a.id, picks: [{ index: 0, qty: 1000, restock: 'sellable' }], refund: [{ method: 'credit', amount: 650 }], reason: 'مرتجع' })
    const history = stockHistory(s.ctx, { productId: 'p1' })
    // newest first; the opening quantity is the oldest line
    expect(history.map((h) => [h.kind, h.qty])).toEqual([
      ['return', 1000],
      ['sale', -1000],
      ['sale', -1000],
      ['opening', 100_000]
    ])
    expect(history[0].ref).toEqual({ type: 'credit-note', number: note.number, invoiceNumber: a.number })
    expect(history[2].ref).toEqual({ type: 'invoice', number: a.number })
    // the movements add up to the stock on hand
    expect(history.reduce((sum, h) => sum + h.qty, 0)).toBe(99_000)
  })
})

describe('signing in and roles', () => {
  it('keeps secrets as one-way hashes', () => {
    const h = hashSecret('1234')
    expect(h).not.toContain('1234')
    expect(secretMatches('1234', h)).toBe(true)
    expect(secretMatches('1235', h)).toBe(false)
    expect(secretMatches('1234', null)).toBe(false)
  })

  it('a shop with one owner and no password needs no sign-in; the first password turns it on', () => {
    const s = testShop()
    expect(signInNeeded(s.db)).toBe(false)
    expect(workingUser(s.db, null)).toMatchObject({ id: s.ownerId, role: 'owner' })
    // nobody else can be added while anyone could pick the owner's name
    expect(() => addUser(s.ctx, { name: 'سعيد', role: 'cashier', pin: '1234' })).toThrow(/owner’s password first/)
    updateUser(s.ctx, { id: s.ownerId, patch: { password: 'secret1' } })
    expect(signInNeeded(s.db)).toBe(true)
    expect(() => workingUser(s.db, null)).toThrow(/Sign in first/)
    expect(sessionInfo(s.db, null)).toMatchObject({ signInNeeded: true, user: null, users: [{ id: s.ownerId, secret: 'password' }] })
  })

  it('checks the password or PIN, and makes a guesser wait', () => {
    const s = testShop()
    updateUser(s.ctx, { id: s.ownerId, patch: { password: 'secret1' } })
    const cashier = addUser(s.ctx, { name: 'سعيد', role: 'cashier', pin: '4321' })
    expect(cashier).toMatchObject({ role: 'cashier', hasPin: true, hasPassword: false, active: true })
    expect(() => addUser(s.ctx, { name: 'x', role: 'cashier', pin: '12' })).toThrow(/4 to 6 digits/)
    expect(signIn(s.ctx, { userId: cashier.id, secret: '4321' })).toMatchObject({ id: cashier.id, role: 'cashier' })
    expect(workingUser(s.db, cashier.id)).toMatchObject({ role: 'cashier' })
    for (let i = 0; i < 5; i++) expect(() => signIn(s.ctx, { userId: s.ownerId, secret: 'wrong' })).toThrow(/not right/)
    // even the right password waits now
    expect(() => signIn(s.ctx, { userId: s.ownerId, secret: 'secret1' })).toThrow(/Too many wrong tries/)
    s.later(1)
    expect(signIn(s.ctx, { userId: s.ownerId, secret: 'secret1' })).toMatchObject({ role: 'owner' })
    expect(auditList(s.ctx, {}).some((a) => a.action === 'session.sign-in')).toBe(true)
  })

  it('the manager approves at the till with the owner’s password only', () => {
    const s = testShop()
    updateUser(s.ctx, { id: s.ownerId, patch: { password: 'secret1' } })
    addUser(s.ctx, { name: 'سعيد', role: 'cashier', pin: '4321' })
    expect(() => managerApproves(s.ctx, '4321')).toThrow(/not right/)
    expect(managerApproves(s.ctx, 'secret1')).toMatchObject({ id: s.ownerId })
  })

  it('keeps the shop reachable: an owner always, with a password while others exist', () => {
    const s = testShop()
    updateUser(s.ctx, { id: s.ownerId, patch: { password: 'secret1' } })
    const cashier = addUser(s.ctx, { name: 'سعيد', role: 'cashier', pin: '4321' })
    expect(() => updateUser(s.ctx, { id: s.ownerId, patch: { password: null } })).toThrow(/keeps a password/)
    expect(() => updateUser(s.ctx, { id: s.ownerId, patch: { role: 'cashier' } })).toThrow(/at least one owner/)
    expect(() => updateUser(s.ctx, { id: s.ownerId, patch: { active: false } })).toThrow(/at least one owner|your own account/)
    // a stopped user cannot come in
    updateUser(s.ctx, { id: cashier.id, patch: { active: false } })
    expect(() => signIn(s.ctx, { userId: cashier.id, secret: '4321' })).toThrow(/cannot sign in/)
    expect(listUserAccounts(s.db).find((u) => u.id === cashier.id)?.active).toBe(false)
    // alone again, the owner may drop the password and the app opens straight away
    updateUser(s.ctx, { id: s.ownerId, patch: { password: null } })
    expect(signInNeeded(s.db)).toBe(false)
  })

  it('follows the table the owner approved', () => {
    expect(can('cashier', 'sell')).toBe(true)
    expect(can('cashier', 'returns')).toBe(true)
    expect(can('cashier', 'editInvoice')).toBe(false)
    expect(can('cashier', 'cost')).toBe(false)
    expect(can('cashier', 'accounts')).toBe(false)
    expect(can('cashier', 'correctClosing')).toBe(false)
    expect(can('inventory', 'purchases')).toBe(true)
    expect(can('inventory', 'sell')).toBe(false)
    expect(ROLE_CAPS.owner).toContain('users')
  })
})

describe('first-run setup', () => {
  it('names the shop and its owner once, with or without a password', () => {
    const s = testShop()
    expect(sessionInfo(s.db, null).setupDone).toBe(false)
    const base = { name: { ar: 'بقالة النور', en: 'Al Noor' }, vatNumber: '300000000000003', phones: ['0500000000'], address: { ar: 'الرياض', en: '' }, taxRate: 1500, closingTime: '02:00', ownerName: 'خالد' }
    expect(() => finishSetup(s.db, s.ctx.now, { ...base, name: { ar: ' ', en: '' } })).toThrow(/name in Arabic/)
    expect(() => finishSetup(s.db, s.ctx.now, { ...base, closingTime: '25:00' })).toThrow(/time like/)
    // a refused setup leaves nothing half done
    expect(sessionInfo(s.db, null).setupDone).toBe(false)
    finishSetup(s.db, s.ctx.now, { ...base, password: 'secret1' })
    const info = sessionInfo(s.db, s.ownerId)
    expect(info).toMatchObject({ setupDone: true, signInNeeded: true, shop: { name: { ar: 'بقالة النور' } }, user: { name: 'خالد', role: 'owner' } })
    expect(() => finishSetup(s.db, s.ctx.now, base)).toThrow(/already set up/)
  })
})

describe('notifications', () => {
  it('stay read after a restart, and old keys are dropped', () => {
    const s = testShop()
    markNoticesRead(s.ctx, { keys: ['stock:p1,p2', 'unclosed:s1'] })
    markNoticesRead(s.ctx, { keys: ['stock:p1,p2'] })
    expect(getNoticeState(s.ctx).read.sort()).toEqual(['stock:p1,p2', 'unclosed:s1'])
    s.setClock('2027-06-01T08:00:00.000Z')
    markNoticesRead(s.ctx, { keys: ['idle:a1'] })
    expect(getNoticeState(s.ctx).read).toEqual(['idle:a1'])
  })
})
