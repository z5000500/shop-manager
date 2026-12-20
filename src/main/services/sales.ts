import { and, asc, desc, eq, gte, inArray, isNull, like, lt } from 'drizzle-orm'
import type { SaleDoc, SalesQuery } from '../../shared/api'
import { computeTotals, saleStatus } from '../../shared/invoice'
import { round } from '../../shared/money'
import type { AccountTx, CreditNote, CreditNoteKind, CreditNoteLine, Invoice, InvoiceLine, InvoicePayment, PaymentMethod } from '../../shared/types'
import * as t from '../db/schema'
import { postDocumentEntry, txOut } from './accounts'
import { baseCost, moveStock } from './catalog'
import { audit, businessDate, currentShiftId, inTx, iso, newId, nextSeq, notFound, once, pad, refuse, type Ctx, type Tx } from './context'

/**
 * Selling and reversing (docs/BACKEND_PLAN.md §3.1-3.3). An issued invoice is
 * never altered: a return, a cancellation and the first half of an edit are
 * credit notes that point at it; an edit is a credit note for the whole
 * original + a new invoice that replaces it. Every sale belongs to the open
 * shift, and a sale on credit is one debt on the customer's account.
 */

/* ------------------------------ reading ------------------------------ */

type InvoiceRow = typeof t.invoices.$inferSelect
type LineRow = typeof t.invoiceLines.$inferSelect

const lineOut = (l: LineRow): InvoiceLine => ({
  productId: l.productId,
  unitId: l.unitId ?? undefined,
  name: { ar: l.nameAr, en: l.nameEn },
  unitName: { ar: l.unitNameAr, en: l.unitNameEn },
  saleType: l.saleType,
  symbol: l.symbolAr === null && l.symbolEn === null ? undefined : { ar: l.symbolAr ?? '', en: l.symbolEn ?? '' },
  qty: l.qty,
  unitPrice: l.unitPrice,
  taxRate: l.taxRate,
  net: l.net,
  tax: l.tax,
  gross: l.gross,
  discount: l.discount,
  note: l.note ?? undefined
})

/** long id lists are asked for in parts: SQLite takes a limited number of values in one question */
function inParts<T>(ids: string[], ask: (part: string[]) => T[]): T[] {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += 5000) out.push(...ask(ids.slice(i, i + 5000)))
  return out
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const r of rows) {
    const k = key(r)
    const list = out.get(k)
    if (list) list.push(r)
    else out.set(k, [r])
  }
  return out
}

function invoicesOut(tx: Tx, rows: InvoiceRow[]): Invoice[] {
  if (!rows.length) return []
  const ids = rows.map((r) => r.id)
  const lines = groupBy(
    inParts(ids, (part) => tx.select().from(t.invoiceLines).where(inArray(t.invoiceLines.invoiceId, part)).orderBy(asc(t.invoiceLines.invoiceId), asc(t.invoiceLines.position)).all()),
    (l) => l.invoiceId
  )
  const pays = groupBy(
    inParts(ids, (part) => tx.select().from(t.invoicePayments).where(inArray(t.invoicePayments.invoiceId, part)).all()),
    (p) => p.invoiceId
  )
  // only the invoices these ones replace or were replaced by are looked up, never the whole history
  const linked = [...new Set(rows.flatMap((r) => [r.replacesId, r.replacedById]).filter((x): x is string => !!x))]
  const numbers = new Map(rows.map((r) => [r.id, r.number]))
  for (const r of inParts(linked.filter((id) => !numbers.has(id)), (part) => tx.select({ id: t.invoices.id, number: t.invoices.number }).from(t.invoices).where(inArray(t.invoices.id, part)).all())) numbers.set(r.id, r.number)
  const link = (id: string | null) => (id ? { id, number: numbers.get(id) ?? '' } : undefined)
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    issuedAt: r.issuedAt,
    cashierId: r.cashierId,
    customerAccountId: r.customerAccountId ?? undefined,
    lines: (lines.get(r.id) ?? []).map(lineOut),
    net: r.net,
    tax: r.tax,
    discount: r.discount,
    total: r.total,
    payments: (pays.get(r.id) ?? []).map((p) => ({ method: p.method, amount: p.amount })),
    tendered: r.tendered ?? undefined,
    change: r.change ?? undefined,
    status: r.status,
    replaces: link(r.replacesId),
    replacedBy: link(r.replacedById),
    reason: r.reason ?? undefined,
    reprints: r.reprints || undefined
  }))
}

export const invoiceById = (tx: Tx, id: string): Invoice => invoicesOut(tx, [tx.select().from(t.invoices).where(eq(t.invoices.id, id)).get() ?? notFound('The invoice')])[0]

type NoteRow = typeof t.creditNotes.$inferSelect

function notesOut(tx: Tx, rows: NoteRow[]): CreditNote[] {
  if (!rows.length) return []
  const ids = rows.map((r) => r.id)
  const lines = groupBy(
    inParts(ids, (part) => tx.select().from(t.creditNoteLines).where(inArray(t.creditNoteLines.creditNoteId, part)).all()),
    (l) => l.creditNoteId
  )
  const refunds = groupBy(
    inParts(ids, (part) => tx.select().from(t.creditNoteRefunds).where(inArray(t.creditNoteRefunds.creditNoteId, part)).all()),
    (x) => x.creditNoteId
  )
  const numbers = new Map(inParts([...new Set(rows.map((r) => r.invoiceId))], (part) => tx.select({ id: t.invoices.id, number: t.invoices.number }).from(t.invoices).where(inArray(t.invoices.id, part)).all()).map((r) => [r.id, r.number]))
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    kind: r.kind,
    invoiceId: r.invoiceId,
    invoiceNumber: numbers.get(r.invoiceId) ?? '',
    at: r.at,
    userId: r.userId,
    reason: r.reason,
    lines: (lines.get(r.id) ?? []).map((l) => ({ index: l.lineIndex, qty: l.qty, gross: l.gross, net: l.net, tax: l.tax, restock: l.restock })),
    net: r.net,
    tax: r.tax,
    total: r.total,
    refund: (refunds.get(r.id) ?? []).map((x) => ({ method: x.method, amount: x.amount }))
  }))
}

export const creditNoteById = (tx: Tx, id: string): CreditNote => notesOut(tx, [tx.select().from(t.creditNotes).where(eq(t.creditNotes.id, id)).get() ?? notFound('The credit note')])[0]

/** the number the next invoice will take (the counter is not moved) */
export function nextInvoiceNumber(tx: Tx): string {
  const row = tx.select({ next: t.sequences.next }).from(t.sequences).where(eq(t.sequences.name, 'invoice')).get()
  return pad(row?.next ?? 1, 6)
}

/**
 * Sales for the screens. With no question, everything (tests, small shops).
 * With a period or a number, only those invoices; and so that nothing on
 * screen is half there, every invoice comes with all its credit notes, and
 * every credit note of the period comes with its invoice even when that
 * invoice is older.
 */
export function getSales(ctx: Ctx, q: SalesQuery = {}): { invoices: Invoice[]; creditNotes: CreditNote[]; nextNumber: string } {
  const db = ctx.db
  const number = q.number?.trim()
  let invoiceRows: InvoiceRow[]
  let noteRows: NoteRow[]
  if (number) {
    invoiceRows = db
      .select()
      .from(t.invoices)
      .where(q.exact ? eq(t.invoices.number, number) : like(t.invoices.number, `%${number.replace(/[%_]/g, '')}%`))
      .orderBy(desc(t.invoices.counter))
      .limit(100)
      .all()
      .reverse()
    noteRows = []
  } else {
    const when = and(q.since ? gte(t.invoices.issuedAt, q.since) : undefined, q.before ? lt(t.invoices.issuedAt, q.before) : undefined)
    invoiceRows = db.select().from(t.invoices).where(when).orderBy(asc(t.invoices.counter)).all()
    noteRows = db
      .select()
      .from(t.creditNotes)
      .where(and(q.since ? gte(t.creditNotes.at, q.since) : undefined, q.before ? lt(t.creditNotes.at, q.before) : undefined))
      .orderBy(asc(t.creditNotes.counter))
      .all()
    // a credit note of the period for an older invoice brings that invoice with it
    const have = new Set(invoiceRows.map((r) => r.id))
    const missing = [...new Set(noteRows.map((n) => n.invoiceId).filter((id) => !have.has(id)))]
    if (missing.length) {
      invoiceRows = [...inParts(missing, (part) => db.select().from(t.invoices).where(inArray(t.invoices.id, part)).all()), ...invoiceRows].sort((a, b) => a.counter - b.counter)
    }
  }
  // every invoice on screen has all its credit notes, so what is left to give back is always right
  const haveNotes = new Set(noteRows.map((n) => n.id))
  const whole = q.since || q.before || number
  if (whole) {
    const more = inParts(invoiceRows.map((r) => r.id), (part) => db.select().from(t.creditNotes).where(inArray(t.creditNotes.invoiceId, part)).all()).filter((n) => !haveNotes.has(n.id))
    if (more.length) noteRows = [...noteRows, ...more].sort((a, b) => a.counter - b.counter)
  }
  return { invoices: invoicesOut(db, invoiceRows), creditNotes: notesOut(db, noteRows), nextNumber: nextInvoiceNumber(db) }
}

/** when the first and the last invoice were issued: the invoices page opens on that whole span */
export function salesSpan(ctx: Ctx): { first: string | null; last: string | null } {
  const first = ctx.db.select({ at: t.invoices.issuedAt }).from(t.invoices).orderBy(asc(t.invoices.counter)).limit(1).get()
  const last = ctx.db.select({ at: t.invoices.issuedAt }).from(t.invoices).orderBy(desc(t.invoices.counter)).limit(1).get()
  return { first: first?.at ?? null, last: last?.at ?? null }
}

/** every sale on these customer accounts, without lines: what a statement and the customer's page list */
export function accountSales(ctx: Ctx, input: { accountIds: string[] }): SaleDoc[] {
  if (!input.accountIds.length) return []
  const db = ctx.db
  const rows = db.select().from(t.invoices).where(inArray(t.invoices.customerAccountId, input.accountIds)).orderBy(asc(t.invoices.counter)).all()
  const pays = groupBy(
    inParts(rows.map((r) => r.id), (part) => db.select().from(t.invoicePayments).where(inArray(t.invoicePayments.invoiceId, part)).all()),
    (p) => p.invoiceId
  )
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    issuedAt: r.issuedAt,
    customerAccountId: r.customerAccountId!,
    total: r.total,
    status: r.status,
    paidBy: (pays.get(r.id) ?? []).filter((p) => p.method !== 'credit').map((p) => p.method)
  }))
}

/**
 * What a sale, return, cancellation or edit changed besides its own document,
 * so the screens can show it at once: the entries it put on a customer's
 * account, and the stock of the products on the invoices involved.
 */
export function saleEffects(tx: Tx, refs: { invoiceIds: string[]; noteIds: string[] }): { entries: AccountTx[]; stock: { productId: string; stock: number | null }[] } {
  const notes = refs.noteIds.length ? tx.select({ invoiceId: t.creditNotes.invoiceId }).from(t.creditNotes).where(inArray(t.creditNotes.id, refs.noteIds)).all() : []
  const invoiceIds = [...new Set([...refs.invoiceIds, ...notes.map((n) => n.invoiceId)])]
  const entries = [
    ...(refs.invoiceIds.length ? tx.select().from(t.accountTx).where(and(eq(t.accountTx.refType, 'invoice'), inArray(t.accountTx.refId, refs.invoiceIds))).all() : []),
    ...(refs.noteIds.length ? tx.select().from(t.accountTx).where(and(eq(t.accountTx.refType, 'credit-note'), inArray(t.accountTx.refId, refs.noteIds))).all() : [])
  ].map(txOut)
  const productIds = invoiceIds.length ? [...new Set(tx.select({ productId: t.invoiceLines.productId }).from(t.invoiceLines).where(inArray(t.invoiceLines.invoiceId, invoiceIds)).all().map((l) => l.productId))] : []
  const stock = productIds.length ? tx.select({ productId: t.products.id, stock: t.products.stock }).from(t.products).where(inArray(t.products.id, productIds)).all() : []
  return { entries, stock }
}

/** the credit note that reversed an edited invoice */
export function replacementNote(tx: Tx, originalId: string): CreditNote {
  const n = tx
    .select()
    .from(t.creditNotes)
    .where(and(eq(t.creditNotes.invoiceId, originalId), eq(t.creditNotes.kind, 'replace')))
    .get()
  return n ? creditNoteById(tx, n.id) : notFound('The credit note of the edit')
}

/* ------------------------------- selling ------------------------------- */

export interface SaleLineInput {
  productId: string
  unitId: string
  qty: number
  /** incl. VAT; the cashier may change it, never below the lowest price without approval */
  unitPrice: number
  note?: string
  approvedBelowMin?: boolean
}

export interface SaleInput {
  lines: SaleLineInput[]
  discount: number
  customerAccountId?: string
  payments: InvoicePayment[]
  /** cash handed over by the customer, when paying cash */
  tendered?: number
  opKey?: string
}

/** base (stock) units for a quantity of a unit; null when the unit's content is not known */
const baseUnits = (qty: number, factor: number | null): number | null => (factor === null ? null : round((qty * factor) / 1000))

function shiftForMoney(tx: Tx): string {
  return currentShiftId(tx) ?? refuse('Open a shift first: every sale and refund belongs to a shift')
}

function customerAccount(tx: Tx, id: string) {
  const a = tx.select().from(t.accounts).where(eq(t.accounts.id, id)).get() ?? notFound('The customer account')
  if (a.deletedAt) refuse('The customer account was deleted')
  if (a.type !== 'debtor') refuse('Sales on credit go on a debtor (customer) account')
  return a
}

function checkPayments(tx: Tx, payments: InvoicePayment[], total: number, customerAccountId: string | undefined, tendered: number | undefined): void {
  const methods = new Set<PaymentMethod>()
  for (const p of payments) {
    if (methods.has(p.method)) refuse('Each way of paying appears once')
    methods.add(p.method)
    if (!Number.isInteger(p.amount) || p.amount <= 0) refuse('Payment amounts must be more than zero')
  }
  const paid = payments.reduce((s, p) => s + p.amount, 0)
  if (paid !== total) refuse(`The payments (${paid}) must equal the invoice total (${total})`)
  if (methods.has('credit')) {
    if (!customerAccountId) refuse('Choose the customer for a sale on credit')
    const org = tx.select({ currency: t.organization.currency }).from(t.organization).get()!
    if (customerAccount(tx, customerAccountId!).currency !== org.currency) refuse('A sale on credit needs an account in the shop’s currency')
  } else if (customerAccountId) customerAccount(tx, customerAccountId)
  const cash = payments.find((p) => p.method === 'cash')?.amount ?? 0
  if (tendered !== undefined && (!Number.isInteger(tendered) || tendered < cash)) refuse('The cash handed over is less than the cash part')
}

/** writes one invoice with its lines, payments, stock movements and credit debt; returns its id */
function writeInvoice(tx: Tx, ctx: Ctx, input: SaleInput, extra: { replacesId?: string; reason?: string } = {}): string {
  if (!input.lines.length) refuse('The invoice has no items')
  const policy = (tx.select().from(t.settings).where(eq(t.settings.key, 'belowMinPolicy')).get()?.value as string | undefined) ?? 'approval'
  const priced = input.lines.map((l) => {
    const product = tx.select().from(t.products).where(eq(t.products.id, l.productId)).get() ?? notFound('A product on the invoice')
    const unit = tx
      .select()
      .from(t.productUnits)
      .where(and(eq(t.productUnits.id, l.unitId), eq(t.productUnits.productId, product.id), isNull(t.productUnits.removedAt)))
      .get()
    if (!unit) refuse(`The unit of ${product.nameAr} is not on the product any more`)
    if (!product.active) refuse(`${product.nameAr} is not available for sale`)
    if (!Number.isInteger(l.qty) || l.qty <= 0) refuse(`The quantity of ${product.nameAr} must be more than zero`)
    if (unit!.saleType === 'piece' && l.qty % 1000 !== 0) refuse(`${product.nameAr} is sold in whole pieces`)
    if (!Number.isInteger(l.unitPrice) || l.unitPrice < 0) refuse(`The price of ${product.nameAr} is not valid`)
    if (l.unitPrice < unit!.minPrice) {
      if (policy === 'block') refuse(`${product.nameAr} cannot be sold below its lowest price`)
      if (!l.approvedBelowMin) refuse(`Selling ${product.nameAr} below its lowest price needs the manager’s approval`)
    }
    return { l, product, unit: unit! }
  })
  const totals = computeTotals(
    priced.map(({ l, product }) => ({ unitPrice: l.unitPrice, qty: l.qty, taxRate: product.taxRate })),
    input.discount
  )
  if (input.discount < 0 || input.discount > totals.gross) refuse('The discount cannot be more than the invoice')
  const payments = input.payments.filter((p) => p.amount !== 0)
  checkPayments(tx, payments, totals.total, input.customerAccountId, input.tendered)

  const now = ctx.now()
  const shiftId = shiftForMoney(tx)
  const id = newId()
  const number = pad(nextSeq(tx, 'invoice'), 6)
  const credit = payments.find((p) => p.method === 'credit')?.amount ?? 0
  const cash = payments.find((p) => p.method === 'cash')?.amount ?? 0
  tx.insert(t.invoices)
    .values({
      id,
      number,
      uuid: newId(),
      counter: nextSeq(tx, 'zatca_counter'),
      issuedAt: iso(now),
      businessDate: businessDate(tx, now),
      shiftId,
      cashierId: ctx.userId,
      customerAccountId: input.customerAccountId ?? null,
      net: totals.net,
      tax: totals.tax,
      discount: totals.discount,
      total: totals.total,
      tendered: input.tendered ?? null,
      change: input.tendered === undefined ? null : input.tendered - cash,
      status: saleStatus(credit, totals.total),
      replacesId: extra.replacesId ?? null,
      reason: extra.reason ?? null
    })
    .run()
  priced.forEach(({ l, product, unit }, position) => {
    const lt = totals.lines[position]
    tx.insert(t.invoiceLines)
      .values({
        id: newId(),
        invoiceId: id,
        position,
        productId: product.id,
        unitId: unit.id,
        // names, VAT and cost as they are at this moment; later changes never touch this invoice
        nameAr: product.nameAr,
        nameEn: product.nameEn,
        unitNameAr: unit.nameAr,
        unitNameEn: unit.nameEn,
        saleType: unit.saleType,
        symbolAr: unit.symbolAr,
        symbolEn: unit.symbolEn,
        qty: l.qty,
        unitPrice: l.unitPrice,
        taxRate: product.taxRate,
        net: lt.net,
        tax: lt.tax,
        gross: lt.gross,
        discount: lt.discount,
        note: l.note?.trim() || null,
        unitCost: unit.cost
      })
      .run()
    const base = baseUnits(l.qty, unit.factor)
    if (base) moveStock(tx, ctx, { productId: product.id, qty: -base, kind: extra.replacesId ? 'replace' : 'sale', refType: 'invoice', refId: id, unitCost: baseCost(tx, product.id), shiftId })
  })
  for (const p of payments) tx.insert(t.invoicePayments).values({ id: newId(), invoiceId: id, method: p.method, amount: p.amount }).run()
  if (credit) postDocumentEntry(tx, ctx, { accountId: input.customerAccountId!, kind: 'debt', amount: credit, date: iso(now), refType: 'invoice', refId: id, refNumber: number })
  ctx.stamp?.(tx, 'invoice', id)
  return id
}

export function sell(ctx: Ctx, input: SaleInput): Invoice {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'invoice.sell', () => {
      const id = writeInvoice(tx, ctx, input)
      audit(tx, ctx, 'invoice.sell', id)
      return id
    })
    return invoiceById(tx, id)
  })
}

/** a reprint changes nothing but the count (and the log) */
export function reprint(ctx: Ctx, input: { invoiceId: string }): Invoice {
  return inTx(ctx, (tx) => {
    const inv = tx.select().from(t.invoices).where(eq(t.invoices.id, input.invoiceId)).get() ?? notFound('The invoice')
    tx.update(t.invoices)
      .set({ reprints: inv.reprints + 1 })
      .where(eq(t.invoices.id, inv.id))
      .run()
    audit(tx, ctx, 'invoice.reprint', inv.number)
    return invoiceById(tx, inv.id)
  })
}

/* ----------------------------- credit notes ----------------------------- */

export type ReturnPick = { index: number; qty: number; restock: CreditNoteLine['restock'] }

/** what was already given back per invoice line, and per way of paying */
function creditedSoFar(tx: Tx, invoiceId: string) {
  const notes = tx.select().from(t.creditNotes).where(eq(t.creditNotes.invoiceId, invoiceId)).all()
  const ids = notes.map((n) => n.id)
  const lines = ids.length ? tx.select().from(t.creditNoteLines).where(inArray(t.creditNoteLines.creditNoteId, ids)).all() : []
  const refunds = ids.length ? tx.select().from(t.creditNoteRefunds).where(inArray(t.creditNoteRefunds.creditNoteId, ids)).all() : []
  const per = new Map<number, { qty: number; gross: number; net: number }>()
  for (const l of lines) {
    const x = per.get(l.lineIndex) ?? { qty: 0, gross: 0, net: 0 }
    per.set(l.lineIndex, { qty: x.qty + l.qty, gross: x.gross + l.gross, net: x.net + l.net })
  }
  const byMethod = new Map<PaymentMethod, number>()
  for (const r of refunds) byMethod.set(r.method, (byMethod.get(r.method) ?? 0) + r.amount)
  return { notes, per, byMethod }
}

/**
 * The lines of a credit note: what the customer paid for the quantity given
 * back (after its share of the discount). Giving back the last of a line
 * credits exactly what is left of it, so a fully returned invoice credits its
 * total to the halala.
 */
function noteLines(lines: LineRow[], picks: ReturnPick[], per: Map<number, { qty: number; gross: number; net: number }>): CreditNoteLine[] {
  const out: CreditNoteLine[] = []
  for (const p of picks) {
    if (p.qty === 0) continue
    const l = lines.find((x) => x.position === p.index) ?? notFound('The invoice line')
    const done = per.get(p.index) ?? { qty: 0, gross: 0, net: 0 }
    const left = l.qty - done.qty
    if (!Number.isInteger(p.qty) || p.qty < 0 || p.qty > left) refuse(`Only ${left / 1000} of ${l.nameAr} is left to give back`)
    if (l.saleType === 'piece' && p.qty % 1000 !== 0) refuse(`${l.nameAr} is given back in whole pieces`)
    const paid = l.gross - l.discount
    const gross = p.qty === left ? paid - done.gross : round((paid * p.qty) / l.qty)
    const net = p.qty === left ? l.net - done.net : round((l.net * p.qty) / l.qty)
    out.push({ index: p.index, qty: p.qty, gross, net, tax: gross - net, restock: p.restock })
  }
  if (!out.length) refuse('Choose what is given back')
  return out
}

/** writes a credit note, puts sellable goods back, gives the money back the way chosen, and reduces a credit debt */
function writeNote(tx: Tx, ctx: Ctx, inv: InvoiceRow, kind: CreditNoteKind, reason: string, picks: ReturnPick[], refund: InvoicePayment[]): { id: string; lines: CreditNoteLine[] } {
  if (!reason.trim()) refuse('Write the reason')
  const invLines = tx.select().from(t.invoiceLines).where(eq(t.invoiceLines.invoiceId, inv.id)).all()
  const { per } = creditedSoFar(tx, inv.id)
  const lines = noteLines(invLines, picks, per)
  const total = lines.reduce((s, l) => s + l.gross, 0)
  const net = lines.reduce((s, l) => s + l.net, 0)
  const back = refund.filter((r) => r.amount !== 0)
  for (const r of back) if (!Number.isInteger(r.amount) || r.amount < 0) refuse('Refund amounts must be more than zero')
  if (back.reduce((s, r) => s + r.amount, 0) !== total) refuse(`The money given back must equal the credit note (${total})`)
  const toCredit = back.find((r) => r.method === 'credit')?.amount ?? 0
  if (toCredit && !inv.customerAccountId) refuse('Only an invoice on a customer’s account can be given back to the account')

  const now = ctx.now()
  const shiftId = shiftForMoney(tx)
  const id = newId()
  const number = `CN-${pad(nextSeq(tx, 'credit_note'), 6)}`
  tx.insert(t.creditNotes)
    .values({ id, number, uuid: newId(), counter: nextSeq(tx, 'zatca_counter'), kind, invoiceId: inv.id, at: iso(now), businessDate: businessDate(tx, now), shiftId, userId: ctx.userId, reason: reason.trim(), net, tax: total - net, total })
    .run()
  for (const l of lines) tx.insert(t.creditNoteLines).values({ id: newId(), creditNoteId: id, lineIndex: l.index, qty: l.qty, gross: l.gross, net: l.net, tax: l.tax, restock: l.restock }).run()
  for (const r of back) tx.insert(t.creditNoteRefunds).values({ id: newId(), creditNoteId: id, method: r.method, amount: r.amount }).run()
  for (const l of lines) {
    if (l.restock !== 'sellable') continue
    const il = invLines.find((x) => x.position === l.index)!
    const unit = il.unitId ? tx.select().from(t.productUnits).where(eq(t.productUnits.id, il.unitId)).get() : undefined
    const base = baseUnits(l.qty, unit ? unit.factor : null)
    if (base) moveStock(tx, ctx, { productId: il.productId, qty: base, kind: kind === 'replace' ? 'replace' : 'return', refType: 'credit-note', refId: id, unitCost: baseCost(tx, il.productId), shiftId })
  }
  if (toCredit) postDocumentEntry(tx, ctx, { accountId: inv.customerAccountId!, kind: 'payment', amount: toCredit, date: iso(now), refType: 'credit-note', refId: id, refNumber: number, note: reason.trim() })
  ctx.stamp?.(tx, 'credit-note', id)
  return { id, lines }
}

const live = (inv: InvoiceRow) => {
  if (inv.status === 'cancelled') refuse('This invoice was cancelled')
  if (inv.status === 'replaced') refuse('This invoice was replaced by an edited one')
  if (inv.status === 'returned') refuse('Everything on this invoice was already given back')
}

/** a return of some or all items; the money goes back the way the cashier chose */
export function returnItems(ctx: Ctx, input: { invoiceId: string; picks: ReturnPick[]; refund: InvoicePayment[]; reason: string; opKey?: string }): CreditNote {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'invoice.return', () => {
      const inv = tx.select().from(t.invoices).where(eq(t.invoices.id, input.invoiceId)).get() ?? notFound('The invoice')
      live(inv)
      const note = writeNote(tx, ctx, inv, 'return', input.reason, input.picks, input.refund)
      const lines = tx.select().from(t.invoiceLines).where(eq(t.invoiceLines.invoiceId, inv.id)).all()
      const { per } = creditedSoFar(tx, inv.id)
      const all = lines.every((l) => (per.get(l.position)?.qty ?? 0) >= l.qty)
      tx.update(t.invoices)
        .set({ status: all ? 'returned' : 'partially-returned' })
        .where(eq(t.invoices.id, inv.id))
        .run()
      audit(tx, ctx, 'invoice.return', inv.number, { detail: input.reason.trim() })
      return note.id
    })
    return creditNoteById(tx, id)
  })
}

/** what is left of each payment goes back the way it came */
function remainingPayments(tx: Tx, inv: InvoiceRow): InvoicePayment[] {
  const { byMethod } = creditedSoFar(tx, inv.id)
  return tx
    .select()
    .from(t.invoicePayments)
    .where(eq(t.invoicePayments.invoiceId, inv.id))
    .all()
    .map((p) => ({ method: p.method, amount: p.amount - (byMethod.get(p.method) ?? 0) }))
    .filter((p) => p.amount > 0)
}

const everythingLeft = (tx: Tx, inv: InvoiceRow): ReturnPick[] => {
  const { per } = creditedSoFar(tx, inv.id)
  return tx
    .select()
    .from(t.invoiceLines)
    .where(eq(t.invoiceLines.invoiceId, inv.id))
    .all()
    .map((l) => ({ index: l.position, qty: l.qty - (per.get(l.position)?.qty ?? 0), restock: 'sellable' as const }))
    .filter((p) => p.qty > 0)
}

/** cancels the rest of an invoice: everything left comes back to stock and every payment is reversed */
export function cancelInvoice(ctx: Ctx, input: { invoiceId: string; reason: string; opKey?: string }): CreditNote {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'invoice.cancel', () => {
      const inv = tx.select().from(t.invoices).where(eq(t.invoices.id, input.invoiceId)).get() ?? notFound('The invoice')
      live(inv)
      const note = writeNote(tx, ctx, inv, 'cancel', input.reason, everythingLeft(tx, inv), remainingPayments(tx, inv))
      tx.update(t.invoices).set({ status: 'cancelled', reason: input.reason.trim() }).where(eq(t.invoices.id, inv.id)).run()
      audit(tx, ctx, 'invoice.cancel', inv.number, { detail: input.reason.trim() })
      return note.id
    })
    return creditNoteById(tx, id)
  })
}

/**
 * An edited invoice: a credit note reverses the whole original and a new
 * invoice replaces it. Both belong to the shift where the edit was made, so
 * that day counts only the difference and a closed day is never touched.
 */
export function replaceInvoice(ctx: Ctx, input: { originalId: string; draft: SaleInput; reason: string; opKey?: string }): Invoice {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'invoice.replace', () => {
      const orig = tx.select().from(t.invoices).where(eq(t.invoices.id, input.originalId)).get() ?? notFound('The invoice')
      live(orig)
      if (creditedSoFar(tx, orig.id).notes.length) refuse('An invoice with returns cannot be edited; return or cancel instead')
      const note = writeNote(tx, ctx, orig, 'replace', input.reason, everythingLeft(tx, orig), remainingPayments(tx, orig))
      const nextId = writeInvoice(tx, ctx, input.draft, { replacesId: orig.id, reason: input.reason.trim() })
      tx.update(t.invoices).set({ status: 'replaced', replacedById: nextId, reason: input.reason.trim() }).where(eq(t.invoices.id, orig.id)).run()
      const next = tx.select({ number: t.invoices.number }).from(t.invoices).where(eq(t.invoices.id, nextId)).get()!
      audit(tx, ctx, 'invoice.replace', orig.number, { detail: `${next.number} · ${input.reason.trim()} · ${note.id}` })
      return nextId
    })
    return invoiceById(tx, id)
  })
}
