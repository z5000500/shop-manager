import { eq } from 'drizzle-orm'
import type { SettingKey, ShopCard, ShopCardPatch } from '../../shared/api'
import type { CurrencyCode } from '../../shared/types'
import * as t from '../db/schema'
import { audit, inTx, iso, organizationOf, refuse, type Ctx } from './context'

type OrgRow = typeof t.organization.$inferSelect

export const shopCardOut = (o: OrgRow): ShopCard => ({
  name: { ar: o.nameAr, en: o.nameEn },
  vatNumber: o.vatNumber,
  crNumber: o.crNumber ?? undefined,
  phones: o.phones,
  address: { ar: o.addressAr, en: o.addressEn },
  defaultCurrency: o.currency as CurrencyCode,
  taxRate: o.taxRate,
  pricesIncludeTax: o.pricesIncludeTax,
  closingTime: o.closingTime,
  logo: o.logo ?? undefined
})

export function getShop(ctx: Ctx): { card: ShopCard; settings: Partial<Record<SettingKey, unknown>> } {
  const card = shopCardOut(organizationOf(ctx.db))
  const settings: Partial<Record<SettingKey, unknown>> = {}
  for (const row of ctx.db.select().from(t.settings).all()) settings[row.key as SettingKey] = row.value
  return { card, settings }
}

/** changes part of the shop card; the audit log keeps what each field was before */
export function saveShopCard(ctx: Ctx, patch: ShopCardPatch): ShopCard {
  return inTx(ctx, (tx) => {
    const old = organizationOf(tx)
    if (patch.taxRate !== undefined && (!Number.isInteger(patch.taxRate) || patch.taxRate < 0 || patch.taxRate > 10000)) refuse('The VAT rate must be between 0% and 100%')
    if (patch.closingTime !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(patch.closingTime)) refuse('The end of the business day must be a time like 02:00')
    if (patch.logo && patch.logo.length > 300 * 1024) refuse('The logo is too large')
    const next: Partial<OrgRow> = {}
    if (patch.name) Object.assign(next, { nameAr: patch.name.ar, nameEn: patch.name.en })
    if (patch.address) Object.assign(next, { addressAr: patch.address.ar, addressEn: patch.address.en })
    if (patch.vatNumber !== undefined) next.vatNumber = patch.vatNumber
    if ('crNumber' in patch) next.crNumber = patch.crNumber || null
    if (patch.phones) next.phones = patch.phones
    if (patch.defaultCurrency) next.currency = patch.defaultCurrency
    if (patch.taxRate !== undefined) next.taxRate = patch.taxRate
    if (patch.pricesIncludeTax !== undefined) next.pricesIncludeTax = patch.pricesIncludeTax
    if (patch.closingTime) next.closingTime = patch.closingTime
    if ('logo' in patch) next.logo = patch.logo || null
    const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(old[k as keyof OrgRow]) !== JSON.stringify(v)))
    if (!Object.keys(changed).length) return shopCardOut(old)
    tx.update(t.organization)
      .set({ ...changed, updatedAt: iso(ctx.now()), updatedBy: ctx.userId })
      .where(eq(t.organization.id, 1))
      .run()
    const before = Object.fromEntries(Object.keys(changed).map((k) => [k, k === 'logo' ? (old.logo ? 'image' : null) : old[k as keyof OrgRow]]))
    const after = Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, k === 'logo' ? (v ? 'image' : null) : v]))
    audit(tx, ctx, 'shop.edit', 'organization', { before, after })
    return shopCardOut(organizationOf(tx))
  })
}

export function saveSetting(ctx: Ctx, input: { key: SettingKey; value: unknown }): void {
  inTx(ctx, (tx) => {
    const old = tx.select().from(t.settings).where(eq(t.settings.key, input.key)).get()
    if (old && JSON.stringify(old.value) === JSON.stringify(input.value)) return
    const row = { key: input.key, value: input.value, updatedAt: iso(ctx.now()), updatedBy: ctx.userId }
    tx.insert(t.settings).values(row).onConflictDoUpdate({ target: t.settings.key, set: { value: row.value, updatedAt: row.updatedAt, updatedBy: row.updatedBy } }).run()
    // designs are long; the log notes that they changed, policies are kept in full
    const small = input.key !== 'receipt' && input.key !== 'label'
    audit(tx, ctx, 'setting.edit', input.key, small ? { before: old?.value ?? null, after: input.value } : {})
  })
}
