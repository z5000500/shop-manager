import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { adjustOf, closingDifference, PAY_IN, type PayIn, type ShiftFigures } from '../../shared/closing'
import type { ClosingAdjust, ClosingCorrection, PaymentMethod, Shift } from '../../shared/types'
import * as t from '../db/schema'
import { audit, businessDate, inTx, iso, newId, notFound, once, refuse, type Ctx, type Tx } from './context'

/**
 * Shifts and the daily closing (docs/BACKEND_PLAN.md §3.10). Every movement
 * of money keeps the shift that was open when it was entered, so a closing
 * sums its own shift's records and nothing else. A shift ends when it is
 * closed or when the next one opens. A closed day is never rewritten: later
 * changes are documented corrections.
 */

const zero = (): Record<PaymentMethod, number> => ({ cash: 0, mada: 0, transfer: 0, credit: 0 })

/** sums of one shift, the same shape the closing page reads */
export function shiftFigures(tx: Tx, shiftId: string, now: Date): ShiftFigures {
  const s = tx.select().from(t.shifts).where(eq(t.shifts.id, shiftId)).get() ?? notFound('The shift')
  const byMethod = (rows: { method: PaymentMethod; amount: number | null }[]) => {
    const out = zero()
    for (const r of rows) out[r.method] += r.amount ?? 0
    return out
  }

  // sales: every invoice of the shift; an edit made in this shift takes back the invoice it replaced,
  // so the day counts only the difference even when the original was sold on an earlier day
  const sold = byMethod(
    tx
      .select({ method: t.invoicePayments.method, amount: sql<number>`sum(${t.invoicePayments.amount})` })
      .from(t.invoicePayments)
      .innerJoin(t.invoices, eq(t.invoices.id, t.invoicePayments.invoiceId))
      .where(eq(t.invoices.shiftId, shiftId))
      .groupBy(t.invoicePayments.method)
      .all()
  )
  const notesOf = (kinds: ('return' | 'cancel' | 'replace')[]) =>
    byMethod(
      tx
        .select({ method: t.creditNoteRefunds.method, amount: sql<number>`sum(${t.creditNoteRefunds.amount})` })
        .from(t.creditNoteRefunds)
        .innerJoin(t.creditNotes, eq(t.creditNotes.id, t.creditNoteRefunds.creditNoteId))
        .where(and(eq(t.creditNotes.shiftId, shiftId), inArray(t.creditNotes.kind, kinds)))
        .groupBy(t.creditNoteRefunds.method)
        .all()
    )
  const replaced = notesOf(['replace'])
  const sales = zero()
  for (const m of Object.keys(sales) as PaymentMethod[]) sales[m] = sold[m] - replaced[m]
  const refunds = notesOf(['return', 'cancel'])

  const count = (q: { n: number } | undefined) => q?.n ?? 0
  const invoices =
    count(tx.select({ n: sql<number>`count(*)` }).from(t.invoices).where(eq(t.invoices.shiftId, shiftId)).get()) -
    count(
      tx
        .select({ n: sql<number>`count(*)` })
        .from(t.creditNotes)
        .where(and(eq(t.creditNotes.shiftId, shiftId), eq(t.creditNotes.kind, 'replace')))
        .get()
    )

  // payments typed on accounts, and vouchers: from customers they are collections, to suppliers in cash they left the
  // drawer; a voucher cancelled in this shift brings the money back the other way (its reversing entries are debts)
  const typed = tx
    .select({ type: t.accounts.type, kind: t.accountTx.kind, method: t.accountTx.method, amount: sql<number>`sum(${t.accountTx.amount})` })
    .from(t.accountTx)
    .innerJoin(t.accounts, eq(t.accounts.id, t.accountTx.accountId))
    .where(and(eq(t.accountTx.shiftId, shiftId), or(isNull(t.accountTx.refType), eq(t.accountTx.refType, 'voucher')), isNull(t.accountTx.deletedAt)))
    .groupBy(t.accounts.type, t.accountTx.kind, t.accountTx.method)
    .all()
  const collections: Record<PayIn, number> = { cash: 0, mada: 0, transfer: 0 }
  let supplierPaidCash = 0
  for (const r of typed) {
    // a typed debt carries no way of paying: no money moved
    if (!r.method) continue
    const amount = r.kind === 'payment' ? r.amount : -r.amount
    if (r.type === 'debtor') collections[r.method] += amount
    else if (r.method === 'cash') supplierPaidCash += amount
  }

  const sum = (q: { v: number | null } | undefined) => q?.v ?? 0
  const purchasesPaidCash = sum(
    tx
      .select({ v: sql<number>`sum(${t.purchasePayments.amount})` })
      .from(t.purchasePayments)
      .innerJoin(t.purchases, eq(t.purchases.id, t.purchasePayments.purchaseId))
      .where(and(eq(t.purchases.shiftId, shiftId), eq(t.purchases.status, 'received'), eq(t.purchasePayments.method, 'cash')))
      .get()
  )
  const expenseRows = tx
    .select({ method: t.expenses.method, v: sql<number>`sum(${t.expenses.amount})` })
    .from(t.expenses)
    .where(eq(t.expenses.shiftId, shiftId))
    .groupBy(t.expenses.method)
    .all()
  const expensesCash = expenseRows.filter((r) => r.method === 'cash').reduce((a, r) => a + (r.v ?? 0), 0)
  const expensesOther = expenseRows.filter((r) => r.method !== 'cash').reduce((a, r) => a + (r.v ?? 0), 0)
  const payrollCash = sum(
    tx
      .select({ v: sql<number>`sum(${t.payrollEntries.amount})` })
      .from(t.payrollEntries)
      .where(and(eq(t.payrollEntries.shiftId, shiftId), eq(t.payrollEntries.method, 'cash'), inArray(t.payrollEntries.kind, ['payment', 'advance'])))
      .get()
  )

  const expected = s.openingFloat + sales.cash - refunds.cash + collections.cash - supplierPaidCash - purchasesPaidCash - expensesCash - payrollCash
  return {
    from: s.openedAt,
    to: s.endedAt ?? s.closedAt ?? iso(now),
    openingFloat: s.openingFloat,
    invoices,
    sales,
    salesTotal: sales.cash + sales.mada + sales.transfer,
    refunds,
    collections,
    supplierPaidCash,
    purchasesPaidCash,
    expensesCash,
    expensesOther,
    payrollCash,
    expected
  }
}

export const getShiftFigures = (ctx: Ctx, input: { shiftId: string }): ShiftFigures => shiftFigures(ctx.db, input.shiftId, ctx.now())

/* ------------------------------ reading ------------------------------ */

type ClosingRow = typeof t.shiftClosings.$inferSelect

const adjustOfRow = (c: ClosingRow): ClosingAdjust | undefined =>
  c.adjusted ? { expenses: c.adjExpenses, suppliers: c.adjSuppliers, payroll: c.adjPayroll, refunds: c.adjRefunds, collections: c.adjCollections } : undefined

export const getShifts = (ctx: Ctx): Shift[] => listShifts(ctx.db)

function listShifts(db: Tx): Shift[] {
  const closings = new Map(db.select().from(t.shiftClosings).all().map((c) => [c.shiftId, c]))
  const fixes = db.select().from(t.closingCorrections).orderBy(asc(t.closingCorrections.at)).all()
  return db
    .select()
    .from(t.shifts)
    .orderBy(asc(t.shifts.openedAt))
    .all()
    .map((s) => {
      const c = closings.get(s.id)
      return {
        id: s.id,
        userId: s.userId,
        openedAt: s.openedAt,
        openingFloat: s.openingFloat,
        closedAt: s.closedAt ?? undefined,
        endedAt: s.endedAt ?? undefined,
        businessDate: s.businessDate,
        closing: c && {
          expected: c.salesTotal,
          counted: c.entered,
          adjust: adjustOfRow(c),
          difference: c.difference,
          note: c.note ?? undefined,
          closedBy: c.closedBy,
          methods: {
            cash: { expected: c.cashSales, counted: c.cashEntered },
            mada: { expected: c.madaSales, counted: c.madaEntered },
            transfer: { expected: c.transferSales, counted: c.transferEntered }
          },
          corrections: fixes
            .filter((f) => f.shiftId === s.id)
            .map(
              (f): ClosingCorrection => ({ id: f.id, at: f.at, by: f.by, reason: f.reason, counted: { cash: f.cash, mada: f.mada, transfer: f.transfer }, total: f.total, difference: f.difference })
            )
        }
      }
    })
}

/* ------------------------------ opening ------------------------------ */

/** opens a new shift; any shift still taking money ends now and waits for its closing */
export function openShift(ctx: Ctx, input: { openingFloat: number; opKey?: string }): Shift {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'shift.open', () => {
      if (!Number.isInteger(input.openingFloat) || input.openingFloat < 0) refuse('The opening float must be zero or more')
      const now = ctx.now()
      tx.update(t.shifts)
        .set({ endedAt: iso(now) })
        .where(sql`${t.shifts.closedAt} is null and ${t.shifts.endedAt} is null`)
        .run()
      const id = newId()
      tx.insert(t.shifts).values({ id, userId: ctx.userId, openedAt: iso(now), openingFloat: input.openingFloat, businessDate: businessDate(tx, now) }).run()
      audit(tx, ctx, 'shift.open', id, { detail: String(input.openingFloat) })
      return id
    })
    return listShifts(tx).find((s) => s.id === id)!
  })
}

/* ------------------------------ closing ------------------------------ */

export type Entered = Record<PayIn, number | null>

/**
 * Closes a shift (owner, 2026-11-04): what the cashier typed (drawer cash
 * without the opening float, card total, transfer total) plus the money that
 * moved for other things, against total sales. The adjustment lines apply once
 * anything was typed. A difference needs its reason.
 */
export function closeShift(ctx: Ctx, input: { shiftId: string; entered: Entered; note?: string; opKey?: string }): Shift {
  return inTx(ctx, (tx) => {
    once(tx, ctx, input.opKey, 'shift.close', () => {
      const s = tx.select().from(t.shifts).where(eq(t.shifts.id, input.shiftId)).get() ?? notFound('The shift')
      if (s.closedAt) refuse('This shift is already closed; correct it instead')
      for (const k of PAY_IN) {
        const v = input.entered[k]
        if (v !== null && (!Number.isInteger(v) || v < 0)) refuse('Amounts entered must be zero or more')
      }
      const now = ctx.now()
      const fig = shiftFigures(tx, s.id, now)
      const anything = PAY_IN.some((k) => input.entered[k] !== null)
      const typed = Object.fromEntries(PAY_IN.map((k) => [k, input.entered[k] ?? 0])) as Record<PayIn, number>
      const entered = typed.cash + typed.mada + typed.transfer
      const adj = adjustOf(fig)
      const difference = closingDifference(entered, anything ? adj : undefined, fig.salesTotal)
      const note = input.note?.trim() || null
      if (difference !== 0 && !note) refuse('Write the reason for the difference')
      tx.insert(t.shiftClosings)
        .values({
          shiftId: s.id,
          salesTotal: fig.salesTotal,
          entered,
          adjusted: anything,
          adjExpenses: adj.expenses,
          adjSuppliers: adj.suppliers,
          adjPayroll: adj.payroll,
          adjRefunds: adj.refunds,
          adjCollections: adj.collections,
          difference,
          note,
          cashSales: fig.sales.cash,
          madaSales: fig.sales.mada,
          transferSales: fig.sales.transfer,
          cashEntered: typed.cash,
          madaEntered: typed.mada,
          transferEntered: typed.transfer,
          closedAt: iso(now),
          closedBy: ctx.userId
        })
        .run()
      tx.update(t.shifts)
        .set({ closedAt: iso(now), closedBy: ctx.userId, endedAt: s.endedAt ?? iso(now) })
        .where(eq(t.shifts.id, s.id))
        .run()
      audit(tx, ctx, 'shift.close', s.id, { detail: String(difference) })
      return s.id
    })
    return listShifts(tx).find((x) => x.id === input.shiftId)!
  })
}

/** a documented correction of a closed day: new amounts and a reason; the original closing stays as it was */
export function correctClosing(ctx: Ctx, input: { shiftId: string; counted: Record<PayIn, number>; reason: string; opKey?: string }): Shift {
  return inTx(ctx, (tx) => {
    once(tx, ctx, input.opKey, 'shift.correct', () => {
      const c = tx.select().from(t.shiftClosings).where(eq(t.shiftClosings.shiftId, input.shiftId)).get() ?? refuse('Only a closed shift can be corrected')
      const reason = input.reason.trim()
      if (!reason) refuse('Write the reason for the correction')
      for (const k of PAY_IN) if (!Number.isInteger(input.counted[k]) || input.counted[k] < 0) refuse('Amounts must be zero or more')
      const last = tx.select().from(t.closingCorrections).where(eq(t.closingCorrections.shiftId, c.shiftId)).orderBy(asc(t.closingCorrections.at)).all().at(-1)
      const current = last ? { cash: last.cash, mada: last.mada, transfer: last.transfer } : { cash: c.cashEntered, mada: c.madaEntered, transfer: c.transferEntered }
      if (PAY_IN.every((k) => current[k] === input.counted[k])) refuse('No amount was changed')
      const total = input.counted.cash + input.counted.mada + input.counted.transfer
      const id = newId()
      tx.insert(t.closingCorrections)
        .values({ id, shiftId: c.shiftId, at: iso(ctx.now()), by: ctx.userId, reason, ...input.counted, total, difference: closingDifference(total, adjustOfRow(c), c.salesTotal) })
        .run()
      audit(tx, ctx, 'shift.correct', c.shiftId, { detail: reason, before: current, after: input.counted })
      return id
    })
    return listShifts(tx).find((x) => x.id === input.shiftId)!
  })
}
