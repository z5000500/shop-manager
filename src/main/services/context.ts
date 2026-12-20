import type { RunResult } from 'better-sqlite3'
import { eq, sql } from 'drizzle-orm'
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core'
import type { ApiErrorCode } from '../../shared/api'
import { businessDateOf, localDay } from '../../shared/dates'
import type { Db } from '../db/connection'
import { uuidv7 } from '../db/ids'
import * as t from '../db/schema'
import type { SequenceName } from '../db/seed'

/** the database, or the transaction an operation runs in: both answer the same queries */
export type Tx = BaseSQLiteDatabase<'sync', RunResult, typeof t>

/** who is doing the operation and what time it is (tests set the clock) */
export interface Ctx {
  db: Db
  userId: string
  now: () => Date
  /**
   * Set while the shop is connected to ZATCA: stamps an invoice or a credit
   * note inside the transaction that issues it (src/main/zatca). It never
   * throws: a sale is not lost because a stamp failed.
   */
  stamp?: (tx: Tx, kind: 'invoice' | 'credit-note', id: string) => void
}

/** a refusal the screens can explain: bad data, a rule, something already done */
export class OpError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string
  ) {
    super(message)
  }
}

export const refuse = (message: string): never => {
  throw new OpError('conflict', message)
}
export const notFound = (what: string): never => {
  throw new OpError('not-found', `${what} was not found`)
}

export const newId = () => uuidv7()
export const iso = (d: Date) => d.toISOString()

/** runs one operation in one transaction: everything is saved, or nothing */
export function inTx<T>(ctx: Ctx, run: (tx: Tx) => T): T {
  return ctx.db.transaction((tx) => run(tx))
}

/** reserves the next gapless number of a counter inside the current transaction */
export function nextSeq(tx: Tx, name: SequenceName): number {
  const row = tx
    .update(t.sequences)
    .set({ next: sql`${t.sequences.next} + 1` })
    .where(eq(t.sequences.name, name))
    .returning({ next: t.sequences.next })
    .get()
  if (!row) throw new Error(`missing counter ${name}`)
  return row.next - 1
}

export const pad = (n: number, width: number) => String(n).padStart(width, '0')

export function audit(tx: Tx, ctx: Ctx, action: string, target: string | null, extra: { detail?: string; before?: unknown; after?: unknown } = {}): void {
  tx.insert(t.auditLog)
    .values({
      id: newId(),
      at: iso(ctx.now()),
      userId: ctx.userId,
      action,
      target,
      detail: extra.detail ?? null,
      before: extra.before === undefined ? null : JSON.stringify(extra.before),
      after: extra.after === undefined ? null : JSON.stringify(extra.after)
    })
    .run()
}

/**
 * Pressing a button twice must not save twice: every saving operation carries
 * a key made when the screen opened the action. A key seen before returns the
 * id saved the first time instead of saving again.
 */
export function once(tx: Tx, ctx: Ctx, key: string | undefined, kind: string, run: () => string): { id: string; repeated: boolean } {
  if (key) {
    const seen = tx.select().from(t.operations).where(eq(t.operations.key, key)).get()
    if (seen) {
      if (seen.kind !== kind) refuse('This operation key was already used for something else')
      return { id: seen.resultId ?? '', repeated: true }
    }
  }
  const id = run()
  if (key) tx.insert(t.operations).values({ key, kind, resultId: id, at: iso(ctx.now()) }).run()
  return { id, repeated: false }
}

/**
 * The shift money moves into right now: the latest one opened that is neither
 * closed nor ended by a newer shift. None when no shift is open.
 */
export function currentShiftId(tx: Tx): string | null {
  const s = tx
    .select({ id: t.shifts.id })
    .from(t.shifts)
    .where(sql`${t.shifts.closedAt} is null and ${t.shifts.endedAt} is null`)
    .orderBy(sql`${t.shifts.openedAt} desc`)
    .get()
  return s?.id ?? null
}

/**
 * The shift a dated money movement belongs to: the open shift when it is
 * dated today; an entry for an earlier day is history (for example a payment
 * copied from the paper notebook) and belongs to no closing. Cash taken from
 * or put in the drawer today needs an open shift, or the closing could not
 * account for it.
 */
export function shiftForDated(tx: Tx, ctx: Ctx, date: string, method?: string | null): string | null {
  const now = ctx.now()
  const day = date.length === 10 ? date : localDay(new Date(date))
  const today = day === localDay(now) || day === businessDateOf(now, organizationOf(tx).closingTime)
  if (!today) return null
  const shift = currentShiftId(tx)
  if (!shift && method === 'cash') refuse('Open a shift first: cash from the drawer belongs to a shift')
  return shift
}

export function organizationOf(tx: Tx) {
  const org = tx.select().from(t.organization).where(eq(t.organization.id, 1)).get()
  if (!org) throw new Error('the shop card is missing')
  return org
}

/** the business day of a moment, by the shop's own end-of-day time */
export const businessDate = (tx: Tx, at: Date) => businessDateOf(at, organizationOf(tx).closingTime)

/** amounts and dates that come from people are checked before anything is written */
export function positive(amount: number, what: string): void {
  if (!Number.isInteger(amount) || amount <= 0) refuse(`${what} must be more than zero`)
}

/** a business date chosen by the user: a past or today date, never the future (Tijarty rule) */
export function notFuture(ctx: Ctx, date: string, what = 'The date'): void {
  const d = new Date(date.length === 10 ? `${date}T00:00:00` : date)
  if (Number.isNaN(d.getTime())) refuse(`${what} is not a valid date`)
  // a date-only value counts as the whole day; an instant may not be ahead of the clock by more than a minute
  const limit = date.length === 10 ? endOfLocalDay(ctx.now()) : ctx.now().getTime() + 60_000
  if (d.getTime() > limit) refuse(`${what} cannot be in the future`)
}

function endOfLocalDay(d: Date): number {
  const e = new Date(d)
  e.setHours(23, 59, 59, 999)
  return e.getTime()
}
