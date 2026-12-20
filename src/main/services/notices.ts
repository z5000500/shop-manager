import { inArray, lt } from 'drizzle-orm'
import * as t from '../db/schema'
import { inTx, iso, type Ctx } from './context'

/**
 * Notifications are worked out from the shop's data each time (low stock, a
 * reminder that is due, a day not closed). The database keeps only which ones
 * were read, so they stay read after the app is closed and opened again.
 */

const KEEP_DAYS = 120

export function getNoticeState(ctx: Ctx): { read: string[] } {
  return { read: ctx.db.select({ key: t.noticeState.key }).from(t.noticeState).all().map((r) => r.key) }
}

export function markNoticesRead(ctx: Ctx, input: { keys: string[] }): void {
  if (!input.keys.length) return
  inTx(ctx, (tx) => {
    const now = ctx.now()
    const known = new Set(tx.select({ key: t.noticeState.key }).from(t.noticeState).where(inArray(t.noticeState.key, input.keys)).all().map((r) => r.key))
    for (const key of new Set(input.keys)) if (!known.has(key)) tx.insert(t.noticeState).values({ key, state: 'read', until: null, updatedAt: iso(now) }).run()
    // a notice's key changes with its situation, so old keys are never asked about again
    tx.delete(t.noticeState).where(lt(t.noticeState.updatedAt, iso(new Date(now.getTime() - KEEP_DAYS * 86_400_000)))).run()
  })
}
