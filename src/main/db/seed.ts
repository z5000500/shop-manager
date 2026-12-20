import { BUILTIN_UNITS } from '../../shared/units'
import type { Db } from './connection'
import { uuidv7 } from './ids'
import { accountCategories, auditLog, meta, organization, sequences, unitDefs, users } from './schema'

/** gapless counters a shop needs; each number is reserved inside the transaction that saves its document */
export const SEQUENCES = ['invoice', 'credit_note', 'purchase', 'purchase_return', 'expense', 'internal_barcode', 'zatca_counter', 'voucher_payment', 'voucher_receipt'] as const
export type SequenceName = (typeof SEQUENCES)[number]

/** the account groups Tijarty starts with; a shop adds its own */
export const BUILTIN_ACCOUNT_CATEGORIES = [
  { id: 'customers', nameAr: 'عملاء', nameEn: 'Customers' },
  { id: 'suppliers', nameAr: 'موردون', nameEn: 'Suppliers' },
  { id: 'personal', nameAr: 'شخصي', nameEn: 'Personal' }
]

/**
 * What a brand-new shop starts with: an empty shop card (filled in Settings, or
 * by the first-run wizard later), one owner account, the built-in units and
 * account groups, and every counter at 1. Product and expense categories are
 * always made by the shop itself.
 */
export function seedNewShop(db: Db, at: string): { ownerId: string; deviceId: string } {
  const ownerId = uuidv7()
  const deviceId = uuidv7()
  db.transaction((tx) => {
    tx.insert(meta)
      .values([
        { key: 'created_at', value: at },
        { key: 'device_id', value: deviceId }
      ])
      .run()
    tx.insert(organization)
      .values({ id: 1, nameAr: '', nameEn: '', vatNumber: '', crNumber: null, phones: [], addressAr: '', addressEn: '', currency: 'SAR', taxRate: 1500, pricesIncludeTax: true, closingTime: '00:00', logo: null, updatedAt: at })
      .run()
    tx.insert(users).values({ id: ownerId, name: 'المالك', role: 'owner', active: true, createdAt: at }).run()
    tx.insert(unitDefs)
      .values(BUILTIN_UNITS.map((u) => ({ id: u.id, nameAr: u.name.ar, nameEn: u.name.en, saleType: u.saleType, symbolAr: u.symbol?.ar ?? null, symbolEn: u.symbol?.en ?? null, builtIn: true, createdAt: at })))
      .run()
    tx.insert(accountCategories)
      .values(BUILTIN_ACCOUNT_CATEGORIES.map((c) => ({ ...c, builtIn: true, createdAt: at })))
      .run()
    // a later migration may already have added a counter (vouchers): it stays at 1 either way
    tx.insert(sequences)
      .values(SEQUENCES.map((name) => ({ name, next: 1 })))
      .onConflictDoNothing()
      .run()
    tx.insert(auditLog).values({ id: uuidv7(), at, userId: null, action: 'shop.create', target: deviceId }).run()
  })
  return { ownerId, deviceId }
}
