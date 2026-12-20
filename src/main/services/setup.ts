import { eq } from 'drizzle-orm'
import type { SetupInput } from '../../shared/api'
import type { Db } from '../db/connection'
import * as t from '../db/schema'
import { hashSecret, isSetUp, ownerOf } from './auth'
import { audit, inTx, iso, refuse, type Ctx } from './context'
import { saveShopCard } from './shop'

/**
 * The first-run steps of a new shop (docs/BACKEND_PLAN.md phase 9): the shop's
 * details, its VAT rate and end of day, and the owner's name and password.
 * They run once; afterwards everything here is changed from Settings.
 */

export function finishSetup(db: Db, now: () => Date, input: SetupInput): { ownerId: string } {
  if (isSetUp(db)) refuse('This shop is already set up')
  const owner = ownerOf(db)
  const ctx: Ctx = { db, userId: owner.id, now }
  const name = { ar: input.name.ar.trim(), en: input.name.en.trim() }
  if (!name.ar) refuse('Write the shop’s name in Arabic')
  const ownerName = input.ownerName.trim()
  if (!ownerName) refuse('Write the owner’s name')
  if (input.password !== undefined && input.password.length < 4) refuse('The password needs at least 4 characters')
  // the card first (it checks the VAT rate, the end of day and the logo), then the owner, then the mark that setup is done
  return inTx(ctx, (tx) => {
    saveShopCard(
      { ...ctx, db: tx as unknown as Db },
      {
        name,
        vatNumber: input.vatNumber.trim(),
        crNumber: input.crNumber?.trim() || null,
        phones: input.phones.map((p) => p.trim()).filter(Boolean),
        address: { ar: input.address.ar.trim(), en: input.address.en.trim() },
        taxRate: input.taxRate,
        closingTime: input.closingTime,
        logo: input.logo ?? null
      }
    )
    tx.update(t.users)
      .set({ name: ownerName, passwordHash: input.password ? hashSecret(input.password) : null, updatedAt: iso(now()) })
      .where(eq(t.users.id, owner.id))
      .run()
    tx.insert(t.meta)
      .values({ key: 'setup_done', value: iso(now()) })
      .run()
    audit(tx, ctx, 'shop.setup', null, { detail: name.ar })
    return { ownerId: owner.id }
  })
}
