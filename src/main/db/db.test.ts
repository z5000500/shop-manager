import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { drizzleOf, openSqlite, WrongKeyError } from './connection'
import { copyIsSound, copyOpenDatabase, removeDatabaseFiles } from './files'
import { uuidv7 } from './ids'
import { LATEST_VERSION, migrate, MIGRATIONS, NewerDatabaseError, schemaVersion } from './migrate'
import * as t from './schema'
import { SEQUENCES, seedNewShop } from './seed'

const KEY = 'ab'.repeat(32)
const OTHER_KEY = 'cd'.repeat(32)
const dirs: string[] = []
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'shop-db-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function freshShop() {
  const sqlite = openSqlite(':memory:', null)
  migrate(sqlite)
  const db = drizzleOf(sqlite)
  const seeded = seedNewShop(db, '2026-11-04T08:00:00.000Z')
  return { sqlite, db, ...seeded }
}

describe('schema upgrades', () => {
  it('brings a new database to the latest version', () => {
    const sqlite = openSqlite(':memory:', null)
    expect(migrate(sqlite)).toEqual({ from: 0, to: LATEST_VERSION })
    expect(schemaVersion(sqlite)).toBe(MIGRATIONS.length)
    expect(MIGRATIONS.map((m) => m.name)).toEqual(['0000_init', '0001_protect', '0002_zatca', '0003_vouchers', '0004_expiry'])
  })

  it('upgrades a shop made by version 1.0 (schema 2) and keeps its data; a copy is asked for first', () => {
    const sqlite = openSqlite(':memory:', null)
    // the database as version 1.0 left it
    for (const m of MIGRATIONS.slice(0, 2)) for (const statement of m.sql.split('--> statement-breakpoint')) if (statement.trim()) sqlite.exec(statement)
    sqlite.pragma('user_version = 2')
    seedNewShop(drizzleOf(sqlite), '2026-11-04T08:00:00.000Z')
    const asked: number[][] = []
    expect(migrate(sqlite, (from, to) => asked.push([from, to]))).toEqual({ from: 2, to: LATEST_VERSION })
    expect(asked).toEqual([[2, LATEST_VERSION]])
    expect(sqlite.prepare('select count(*) as n from users').get()).toEqual({ n: 1 })
    expect(sqlite.prepare('select count(*) as n from zatca_documents').get()).toEqual({ n: 0 })
    expect(sqlite.prepare('select count(*) as n from zatca_device').get()).toEqual({ n: 0 })
    // version 1.2 adds vouchers: their counters start at 1 for an upgraded shop too
    expect(sqlite.prepare("select name, next from sequences where name like 'voucher_%' order by name").all()).toEqual([
      { name: 'voucher_payment', next: 1 },
      { name: 'voucher_receipt', next: 1 }
    ])
  })

  it('does nothing the second time', () => {
    const sqlite = openSqlite(':memory:', null)
    migrate(sqlite)
    let called = false
    expect(migrate(sqlite, () => (called = true))).toEqual({ from: LATEST_VERSION, to: LATEST_VERSION })
    expect(called).toBe(false)
  })

  it('refuses a database made by a newer app', () => {
    const sqlite = openSqlite(':memory:', null)
    migrate(sqlite)
    sqlite.pragma(`user_version = ${LATEST_VERSION + 1}`)
    expect(() => migrate(sqlite)).toThrow(NewerDatabaseError)
  })
})

describe('a new shop', () => {
  it('starts with an empty shop card, one owner, the built-in units and Tijarty groups, every counter at 1', () => {
    const { db, ownerId } = freshShop()
    const org = db.select().from(t.organization).get()!
    expect(org).toMatchObject({ id: 1, nameAr: '', currency: 'SAR', taxRate: 1500, pricesIncludeTax: true })
    expect(db.select().from(t.users).all()).toMatchObject([{ id: ownerId, role: 'owner', active: true }])
    expect(db.select().from(t.unitDefs).all().map((u) => u.id)).toContain('kg')
    expect(db.select().from(t.accountCategories).all().map((c) => c.id)).toEqual(['customers', 'suppliers', 'personal'])
    expect(db.select().from(t.sequences).orderBy(t.sequences.name).all().map((s) => [s.name, s.next])).toEqual([...SEQUENCES].sort().map((n) => [n, 1]))
    expect(db.select().from(t.categories).all()).toEqual([])
    expect(db.select().from(t.expenseCategories).all()).toEqual([])
  })

  it('keeps only one shop card', () => {
    const { db } = freshShop()
    expect(() => db.insert(t.organization).values({ id: 2, nameAr: 'x', nameEn: 'x', vatNumber: '', phones: [], addressAr: '', addressEn: '', currency: 'SAR', taxRate: 1500, pricesIncludeTax: true, closingTime: '00:00', updatedAt: 'now' }).run()).toThrow()
  })
})

describe('protections inside the database', () => {
  function withInvoice() {
    const s = freshShop()
    const at = '2026-11-04T09:00:00.000Z'
    s.db.insert(t.categories).values({ id: 'c1', nameAr: 'ألبان', nameEn: 'Dairy', createdAt: at }).run()
    s.db.insert(t.products).values({ id: 'p1', nameAr: 'حليب', nameEn: 'Milk', search: 'حليب milk', categoryId: 'c1', taxRate: 1500, stock: 10000, quick: false, active: true, avgCost: true, priceEntry: 'inclusive', createdAt: at, updatedAt: at }).run()
    s.db.insert(t.invoices).values({ id: 'i1', number: '000001', uuid: uuidv7(), counter: 1, issuedAt: at, businessDate: '2026-11-04', cashierId: s.ownerId, net: 870, tax: 130, discount: 0, total: 1000, status: 'paid' }).run()
    s.db.insert(t.invoiceLines).values({ id: 'l1', invoiceId: 'i1', position: 0, productId: 'p1', nameAr: 'حليب', nameEn: 'Milk', unitNameAr: 'حبة', unitNameEn: 'Piece', saleType: 'piece', qty: 1000, unitPrice: 1000, taxRate: 1500, net: 870, tax: 130, gross: 1000, discount: 0 }).run()
    return s
  }

  it('never deletes or alters an issued invoice, but lets its status change', () => {
    const { db } = withInvoice()
    expect(() => db.delete(t.invoices).where(eq(t.invoices.id, 'i1')).run()).toThrow(/never deleted/)
    expect(() => db.update(t.invoices).set({ total: 1 }).where(eq(t.invoices.id, 'i1')).run()).toThrow(/never altered/)
    expect(() => db.update(t.invoiceLines).set({ qty: 1 }).where(eq(t.invoiceLines.id, 'l1')).run()).toThrow(/never altered/)
    db.update(t.invoices).set({ status: 'returned', reprints: 1 }).where(eq(t.invoices.id, 'i1')).run()
    expect(db.select().from(t.invoices).get()).toMatchObject({ status: 'returned', reprints: 1, total: 1000 })
  })

  it('keeps the audit log append-only', () => {
    const { db } = freshShop()
    expect(() => db.update(t.auditLog).set({ action: 'x' }).run()).toThrow(/append-only/)
    expect(() => db.delete(t.auditLog).run()).toThrow(/append-only/)
    expect(db.select().from(t.auditLog).all()).toHaveLength(1)
  })

  it('records one salary per employee per month at most', () => {
    const { db } = freshShop()
    const at = '2026-11-01T00:05:00.000Z'
    db.insert(t.employees).values({ id: 'e1', name: 'أحمد', salary: 300000, frequency: 'monthly', startDate: '2026-10-01', firstPayDate: '2026-10-01', status: 'active', createdAt: at }).run()
    const salary = { employeeId: 'e1', kind: 'accrual' as const, amount: 300000, period: '2026-11', date: at, enteredAt: at }
    db.insert(t.payrollEntries).values({ id: 'pe1', ...salary }).run()
    expect(() => db.insert(t.payrollEntries).values({ id: 'pe2', ...salary }).run()).toThrow(/UNIQUE/)
    // a payment in the same month is fine
    db.insert(t.payrollEntries).values({ id: 'pe3', ...salary, kind: 'payment' }).run()
  })

  it('refuses zero or negative amounts on account transactions', () => {
    const { db } = freshShop()
    const at = '2026-11-04T09:00:00.000Z'
    db.insert(t.contacts).values({ id: 'k1', name: 'سالم', search: 'سالم', kind: 'customer', categoryId: 'customers', createdAt: at }).run()
    db.insert(t.accounts).values({ id: 'a1', contactId: 'k1', type: 'debtor', currency: 'SAR', balance: 0, createdAt: at }).run()
    expect(() => db.insert(t.accountTx).values({ id: 'x1', accountId: 'a1', kind: 'debt', amount: 0, date: at, enteredAt: at }).run()).toThrow(/CHECK/)
  })
})

describe('the encrypted file', () => {
  it('is unreadable without the key and opens again with it', () => {
    const dir = tempDir()
    const file = join(dir, 'shop.db')
    const sqlite = openSqlite(file, KEY)
    migrate(sqlite)
    seedNewShop(drizzleOf(sqlite), '2026-11-04T08:00:00.000Z')
    sqlite.close()
    expect(readFileSync(file).subarray(0, 15).toString('latin1')).not.toBe('SQLite format 3')
    expect(() => openSqlite(file, OTHER_KEY)).toThrow(WrongKeyError)
    const again = openSqlite(file, KEY)
    expect(schemaVersion(again)).toBe(LATEST_VERSION)
    expect(drizzleOf(again).select().from(t.users).all()).toHaveLength(1)
    again.close()
  })

  it('copies an open database into a sound backup that only the key opens', () => {
    const dir = tempDir()
    const file = join(dir, 'shop.db')
    const sqlite = openSqlite(file, KEY)
    migrate(sqlite)
    seedNewShop(drizzleOf(sqlite), '2026-11-04T08:00:00.000Z')
    const dest = join(dir, 'backups', 'copy.db')
    expect(copyOpenDatabase(sqlite, file, dest)).toBeGreaterThan(0)
    expect(copyIsSound(dest, KEY)).toBe(true)
    // checked and left as one self-contained file
    expect(readdirSync(join(dir, 'backups'))).toEqual(['copy.db'])
    expect(copyIsSound(dest, OTHER_KEY)).toBe(false)
    expect(copyIsSound(join(dir, 'missing.db'), KEY)).toBe(false)
    sqlite.close()
    removeDatabaseFiles(file)
    // the copy still holds the shop after the original is gone
    const restored = openSqlite(dest, KEY)
    expect(drizzleOf(restored).select().from(t.organization).get()?.currency).toBe('SAR')
    restored.close()
  })
})
