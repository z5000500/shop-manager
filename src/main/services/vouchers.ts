import { and, asc, eq, inArray } from 'drizzle-orm'
import type { AccountTx, CurrencyCode, Voucher, VoucherKind } from '../../shared/types'
import * as t from '../db/schema'
import { postDocumentEntry, txOut } from './accounts'
import { audit, inTx, iso, newId, nextSeq, notFound, notFuture, once, pad, refuse, shiftForDated, type Ctx, type Tx } from './context'

/**
 * Vouchers (owner, 2026-11-16). A payment voucher («سند صرف») pays several
 * suppliers in one go, e.g. 1500 split as 1300 to one company, 100 to another
 * and 100 to a rep; a receipt voucher («سند قبض») takes money from several
 * customers. Every line becomes one payment entry on its account, linked by
 * the voucher's number, so each balance drops by exactly what that account
 * received. The voucher is fully paid by definition, in cash, by card or by
 * transfer in any mix; what was paid in cash today comes out of (or goes
 * into) the open shift's drawer and shows in its closing.
 */

type PayMethod = (typeof t.PAY_METHODS)[number]
type VoucherRow = typeof t.vouchers.$inferSelect

export interface VoucherInput {
  kind: VoucherKind
  /** the voucher's date (today or earlier) */
  date: string
  lines: { accountId: string; amount: number; note?: string }[]
  /** how the total was paid; must add up to the sum of the lines */
  paid: { method: PayMethod; amount: number }[]
  note?: string
  opKey?: string
}

function vouchersOut(tx: Tx, rows: VoucherRow[]): Voucher[] {
  if (!rows.length) return []
  const ids = rows.map((r) => r.id)
  const lines = tx.select().from(t.voucherLines).where(inArray(t.voucherLines.voucherId, ids)).orderBy(asc(t.voucherLines.position)).all()
  const pays = tx.select().from(t.voucherPayments).where(inArray(t.voucherPayments.voucherId, ids)).all()
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    kind: r.kind,
    date: r.date,
    enteredAt: r.enteredAt,
    currency: r.currency as CurrencyCode,
    total: r.total,
    lines: lines.filter((l) => l.voucherId === r.id).map((l) => ({ accountId: l.accountId, amount: l.amount, note: l.note ?? undefined })),
    paid: pays.filter((p) => p.voucherId === r.id).map((p) => ({ method: p.method, amount: p.amount })),
    status: r.status,
    userId: r.userId,
    note: r.note ?? undefined,
    cancelReason: r.cancelReason ?? undefined,
    cancelledAt: r.cancelledAt ?? undefined
  }))
}

export function getVouchers(ctx: Ctx): Voucher[] {
  return vouchersOut(ctx.db, ctx.db.select().from(t.vouchers).orderBy(asc(t.vouchers.enteredAt)).all())
}

/** the entries these vouchers put on accounts (and the reversing ones of a cancellation), for the screens */
export function voucherEntries(tx: Tx, ids: string[]): AccountTx[] {
  if (!ids.length) return []
  return tx
    .select()
    .from(t.accountTx)
    .where(and(eq(t.accountTx.refType, 'voucher'), inArray(t.accountTx.refId, ids)))
    .orderBy(asc(t.accountTx.enteredAt))
    .all()
    .filter((x) => !x.deletedAt)
    .map(txOut)
}

const kindLabel = (kind: VoucherKind) => (kind === 'payment' ? 'A payment voucher' : 'A receipt voucher')

/**
 * The money paid is spread over the lines in order: the first lines take the
 * cash, the rest the card and the transfer. Each line then has one entry per
 * way of paying, so the closing counts exactly the cash that moved.
 */
function spread(lines: { accountId: string; amount: number; note?: string }[], paid: { method: PayMethod; amount: number }[]): { accountId: string; amount: number; method: PayMethod; note?: string }[] {
  const out: { accountId: string; amount: number; method: PayMethod; note?: string }[] = []
  const pool = paid.map((p) => ({ ...p }))
  for (const l of lines) {
    let left = l.amount
    while (left > 0) {
      const p = pool.find((x) => x.amount > 0) ?? refuse('What was paid must add up to the voucher total')
      const take = Math.min(left, p.amount)
      out.push({ accountId: l.accountId, amount: take, method: p.method, note: l.note })
      p.amount -= take
      left -= take
    }
  }
  return out
}

export function addVoucher(ctx: Ctx, input: VoucherInput): Voucher {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'voucher.add', () => {
      if (!input.lines.length) refuse('The voucher has no lines')
      notFuture(ctx, input.date)
      const wanted = input.kind === 'payment' ? 'creditor' : 'debtor'
      let currency: string | null = null
      for (const l of input.lines) {
        if (!Number.isInteger(l.amount) || l.amount <= 0) refuse('Every line needs an amount above zero')
        const a = tx.select().from(t.accounts).where(eq(t.accounts.id, l.accountId)).get() ?? notFound('An account on the voucher')
        if (a.deletedAt) refuse('An account on the voucher was deleted')
        if (a.type !== wanted) refuse(input.kind === 'payment' ? 'A payment voucher pays supplier (creditor) accounts only' : 'A receipt voucher takes money from customer (debtor) accounts only')
        if (currency && a.currency !== currency) refuse('All the accounts on one voucher use the same currency')
        currency = a.currency
      }
      const total = input.lines.reduce((s, l) => s + l.amount, 0)
      const paid = input.paid.filter((p) => p.amount !== 0)
      for (const p of paid) if (!Number.isInteger(p.amount) || p.amount < 0) refuse('Amounts paid must be more than zero')
      if (paid.reduce((s, p) => s + p.amount, 0) !== total) refuse('What was paid must add up to the voucher total')
      const parts = spread(input.lines, paid)

      // cash today belongs to the open shift; an older voucher is history and touches no drawer
      const shiftId = shiftForDated(tx, ctx, input.date, paid.some((p) => p.method === 'cash') ? 'cash' : null)
      const id = newId()
      const number = `${input.kind === 'payment' ? 'PV' : 'RV'}-${pad(nextSeq(tx, input.kind === 'payment' ? 'voucher_payment' : 'voucher_receipt'), 4)}`
      tx.insert(t.vouchers)
        .values({ id, number, kind: input.kind, date: input.date, enteredAt: iso(ctx.now()), currency: currency!, total, status: 'posted', userId: ctx.userId, shiftId, note: input.note?.trim() || null })
        .run()
      input.lines.forEach((l, position) => tx.insert(t.voucherLines).values({ id: newId(), voucherId: id, position, accountId: l.accountId, amount: l.amount, note: l.note?.trim() || null }).run())
      for (const p of paid) tx.insert(t.voucherPayments).values({ id: newId(), voucherId: id, method: p.method, amount: p.amount }).run()
      for (const part of parts) postDocumentEntry(tx, ctx, { accountId: part.accountId, kind: 'payment', amount: part.amount, date: input.date, refType: 'voucher', refId: id, refNumber: number, note: part.note?.trim() || undefined, method: part.method, shiftId })
      audit(tx, ctx, 'voucher.add', number, { detail: `${input.kind} ${total} ${currency}` })
      return id
    })
    return vouchersOut(tx, [tx.select().from(t.vouchers).where(eq(t.vouchers.id, id)).get()!])[0]
  })
}

/** the money goes back the other way: one reversing entry per entry the voucher made, with the reason */
export function cancelVoucher(ctx: Ctx, input: { id: string; reason: string; opKey?: string }): Voucher {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'voucher.cancel', () => {
      const v = tx.select().from(t.vouchers).where(eq(t.vouchers.id, input.id)).get() ?? notFound('The voucher')
      if (v.status === 'cancelled') refuse(`${kindLabel(v.kind)} is already cancelled`)
      const reason = input.reason.trim()
      if (!reason) refuse('Write the reason for cancelling')
      const made = tx
        .select()
        .from(t.accountTx)
        .where(and(eq(t.accountTx.refType, 'voucher'), eq(t.accountTx.refId, v.id), eq(t.accountTx.kind, 'payment')))
        .all()
      const now = iso(ctx.now())
      // cash that comes back today goes into the open shift's drawer
      const shiftId = shiftForDated(tx, ctx, now, made.some((e) => e.method === 'cash') ? 'cash' : null)
      for (const e of made) postDocumentEntry(tx, ctx, { accountId: e.accountId, kind: 'debt', amount: e.amount, date: now, refType: 'voucher', refId: v.id, refNumber: v.number, note: reason, method: e.method ?? undefined, shiftId })
      tx.update(t.vouchers).set({ status: 'cancelled', cancelReason: reason, cancelledAt: now, cancelledBy: ctx.userId }).where(eq(t.vouchers.id, v.id)).run()
      audit(tx, ctx, 'voucher.cancel', v.number, { detail: reason })
      return v.id
    })
    return vouchersOut(tx, [tx.select().from(t.vouchers).where(eq(t.vouchers.id, id)).get()!])[0]
  })
}
