import { and, asc, eq, gt, inArray, isNull } from 'drizzle-orm'
import { weightedCost } from '../../shared/costing'
import { lineAmount, round, splitGross } from '../../shared/money'
import type { AccountTx, CurrencyCode, Product, Purchase, PurchaseLine, PurchasePayMethod, PurchaseReturn } from '../../shared/types'
import * as t from '../db/schema'
import { postDocumentEntry, txOut } from './accounts'
import { moveStock, productById } from './catalog'
import { audit, currentShiftId, inTx, iso, newId, nextSeq, notFound, notFuture, once, organizationOf, pad, refuse, type Ctx, type Tx } from './context'

/**
 * Purchases (docs/BACKEND_PLAN.md §3.5-3.6). Receiving a supplier invoice adds
 * stock, and only its unpaid part becomes one debt on the supplier's account,
 * linked by number; what was paid on the spot never touches the balance.
 * A product's cost follows its own rule (owner, 2026-11-04): weighted average
 * when «متوسط التكلفة» is on, unchanged when it is off.
 */

type PurchaseRow = typeof t.purchases.$inferSelect
type LineRow = typeof t.purchaseLines.$inferSelect

const lineOut = (l: LineRow | typeof t.purchaseReturnLines.$inferSelect): PurchaseLine => ({
  productId: l.productId,
  unitId: l.unitId,
  name: { ar: l.nameAr, en: l.nameEn },
  unitName: { ar: l.unitNameAr, en: l.unitNameEn },
  saleType: l.saleType,
  qty: l.qty,
  cost: l.cost,
  taxRate: l.taxRate,
  net: l.net,
  tax: l.tax,
  gross: l.gross,
  stockQty: l.stockQty
})

function purchasesOut(tx: Tx, rows: PurchaseRow[]): Purchase[] {
  if (!rows.length) return []
  const ids = rows.map((r) => r.id)
  const lines = tx.select().from(t.purchaseLines).where(inArray(t.purchaseLines.purchaseId, ids)).orderBy(asc(t.purchaseLines.position)).all()
  const pays = tx.select().from(t.purchasePayments).where(inArray(t.purchasePayments.purchaseId, ids)).all()
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    supplierAccountId: r.supplierAccountId,
    supplierRef: r.supplierRef ?? undefined,
    date: r.date,
    enteredAt: r.enteredAt,
    currency: r.currency as CurrencyCode,
    lines: lines.filter((l) => l.purchaseId === r.id).map(lineOut),
    net: r.net,
    tax: r.tax,
    total: r.total,
    paid: pays.filter((p) => p.purchaseId === r.id).map((p) => ({ method: p.method, amount: p.amount })),
    credit: r.credit,
    status: r.status,
    userId: r.userId,
    note: r.note ?? undefined,
    cancelReason: r.cancelReason ?? undefined,
    cancelledAt: r.cancelledAt ?? undefined
  }))
}

function returnsOut(tx: Tx, rows: (typeof t.purchaseReturns.$inferSelect)[]): PurchaseReturn[] {
  if (!rows.length) return []
  const lines = tx.select().from(t.purchaseReturnLines).where(inArray(t.purchaseReturnLines.returnId, rows.map((r) => r.id))).orderBy(asc(t.purchaseReturnLines.position)).all()
  const numbers = new Map(tx.select({ id: t.purchases.id, number: t.purchases.number }).from(t.purchases).all().map((p) => [p.id, p.number]))
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    supplierAccountId: r.supplierAccountId,
    purchaseId: r.purchaseId ?? undefined,
    purchaseNumber: r.purchaseId ? numbers.get(r.purchaseId) : undefined,
    date: r.date,
    enteredAt: r.enteredAt,
    currency: r.currency as CurrencyCode,
    lines: lines.filter((l) => l.returnId === r.id).map(lineOut),
    net: r.net,
    tax: r.tax,
    total: r.total,
    reason: r.reason,
    userId: r.userId
  }))
}

export function getPurchases(ctx: Ctx): { purchases: Purchase[]; purchaseReturns: PurchaseReturn[] } {
  const db = ctx.db
  return {
    purchases: purchasesOut(db, db.select().from(t.purchases).orderBy(asc(t.purchases.enteredAt)).all()),
    purchaseReturns: returnsOut(db, db.select().from(t.purchaseReturns).orderBy(asc(t.purchaseReturns.enteredAt)).all())
  }
}

/**
 * What purchases and returns to the supplier changed besides themselves, for
 * the screens: the entries on the supplier's account, and their products as
 * they are now (stock, cost, a unit's content typed on the purchase).
 */
export function purchaseEffects(tx: Tx, refs: { purchaseIds: string[]; returnIds: string[] }): { entries: AccountTx[]; products: Product[] } {
  const entries = [
    ...(refs.purchaseIds.length ? tx.select().from(t.accountTx).where(and(eq(t.accountTx.refType, 'purchase'), inArray(t.accountTx.refId, refs.purchaseIds))).all() : []),
    ...(refs.returnIds.length ? tx.select().from(t.accountTx).where(and(eq(t.accountTx.refType, 'purchase-return'), inArray(t.accountTx.refId, refs.returnIds))).all() : [])
  ]
    .filter((x) => !x.deletedAt)
    .map(txOut)
  const productIds = new Set<string>()
  if (refs.purchaseIds.length) for (const l of tx.select({ productId: t.purchaseLines.productId }).from(t.purchaseLines).where(inArray(t.purchaseLines.purchaseId, refs.purchaseIds)).all()) productIds.add(l.productId)
  if (refs.returnIds.length) for (const l of tx.select({ productId: t.purchaseReturnLines.productId }).from(t.purchaseReturnLines).where(inArray(t.purchaseReturnLines.returnId, refs.returnIds)).all()) productIds.add(l.productId)
  const products = [...productIds].map((id) => productById(tx, id)).filter((p): p is Product => !!p)
  return { entries, products }
}

/* ------------------------------- lines ------------------------------- */

export interface PurchaseLineInput {
  productId: string
  unitId: string
  qty: number
  /** per unit, incl. VAT */
  cost: number
  /** the line total typed from the supplier's invoice; kept exactly when it is within rounding of qty × cost */
  gross?: number
  /** content of a unit whose content was not known yet, in base units (12 for a carton of 12); kept on the product */
  factor?: number
}

/**
 * A typed line total is kept as it is on the supplier's invoice. The unit cost
 * is that total divided by the quantity, rounded to the halala, so qty × cost
 * may miss the total by up to half a halala per unit.
 */
function typedGross(l: PurchaseLineInput, name: string): number {
  const computed = lineAmount(l.cost, l.qty)
  if (l.gross === undefined) return computed
  if (!Number.isInteger(l.gross) || l.gross <= 0) refuse(`The total of ${name} must be more than zero`)
  const tolerance = Math.max(1, Math.ceil(l.qty / 2000))
  if (Math.abs(l.gross - computed) > tolerance) refuse(`The total of ${name} does not match its quantity and cost`)
  return l.gross
}

function supplierAccount(tx: Tx, id: string) {
  const a = tx.select().from(t.accounts).where(eq(t.accounts.id, id)).get() ?? notFound('The supplier account')
  if (a.deletedAt) refuse('The supplier account was deleted')
  if (a.type !== 'creditor') refuse('Purchases go on a creditor (supplier) account')
  return a
}

/** prices the lines the way the purchase screen does: gross = qty × cost, then net + VAT per line */
function priceLines(tx: Tx, ctx: Ctx, lines: PurchaseLineInput[]) {
  if (!lines.length) refuse('The purchase has no items')
  return lines.map((l) => {
    const product = tx.select().from(t.products).where(eq(t.products.id, l.productId)).get() ?? notFound('A product on the purchase')
    let unit = tx
      .select()
      .from(t.productUnits)
      .where(and(eq(t.productUnits.id, l.unitId), eq(t.productUnits.productId, product.id), isNull(t.productUnits.removedAt)))
      .get()
    if (!unit) refuse(`The unit of ${product.nameAr} is not on the product any more`)
    if (!Number.isInteger(l.qty) || l.qty <= 0) refuse(`The quantity of ${product.nameAr} must be more than zero`)
    if (!Number.isInteger(l.cost) || l.cost <= 0) refuse(`The cost of ${product.nameAr} must be more than zero`)
    if (unit!.factor === null && l.factor) {
      if (!(l.factor > 0)) refuse('The content of a unit must be more than zero')
      // the content typed here is kept on the product for next time
      tx.update(t.productUnits)
        .set({ factor: Math.round(l.factor * 1000) })
        .where(eq(t.productUnits.id, unit!.id))
        .run()
      audit(tx, ctx, 'unit.content', unit!.id, { after: l.factor })
      unit = { ...unit!, factor: Math.round(l.factor * 1000) }
    }
    const gross = typedGross(l, product.nameAr)
    const { net, tax } = splitGross(gross, product.taxRate)
    const stockQty = product.stock === null || unit!.factor === null ? null : round((l.qty * unit!.factor) / 1000)
    return { l, product, unit: unit!, gross, net, tax, stockQty }
  })
}

type Priced = ReturnType<typeof priceLines>[number]

const lineRow = (p: Priced, position: number) => ({
  id: newId(),
  position,
  productId: p.product.id,
  unitId: p.unit.id,
  nameAr: p.product.nameAr,
  nameEn: p.product.nameEn,
  unitNameAr: p.unit.nameAr,
  unitNameEn: p.unit.nameEn,
  saleType: p.unit.saleType,
  qty: p.l.qty,
  cost: p.l.cost,
  taxRate: p.product.taxRate,
  net: p.net,
  tax: p.tax,
  gross: p.gross,
  stockQty: p.stockQty
})

/* ------------------------------- costing ------------------------------- */

/**
 * Weighted average (owner's decision 2): new cost of one base unit =
 * (stock × current cost + this line's value) ÷ (stock + quantity received).
 * With no stock to weigh (none left, or not tracked) the purchase price is the
 * new cost. Every unit whose content is known follows the base unit. A product
 * with «متوسط التكلفة» off keeps the cost typed on it.
 */
function applyCost(tx: Tx, ctx: Ctx, p: Priced, purchaseId: string, stockBefore: number | null): void {
  if (!p.product.avgCost) return
  const base = p.stockQty ?? (p.unit.position === 0 ? p.l.qty : null)
  if (!base) return
  const units = tx
    .select()
    .from(t.productUnits)
    .where(and(eq(t.productUnits.productId, p.product.id), isNull(t.productUnits.removedAt)))
    .all()
  const baseUnit = units.find((u) => u.position === 0)
  if (!baseUnit) return
  const next = weightedCost(stockBefore, baseUnit.cost, p.gross, base)
  const now = iso(ctx.now())
  for (const u of units) {
    if (u.factor === null) continue
    const cost = u.position === 0 ? next : round((next * u.factor) / 1000)
    if (cost === u.cost) continue
    tx.update(t.productUnits).set({ cost }).where(eq(t.productUnits.id, u.id)).run()
    tx.insert(t.priceChanges).values({ id: newId(), productId: p.product.id, unitId: u.id, field: 'cost', oldValue: u.cost, newValue: cost, source: 'purchase', sourceId: purchaseId, at: now, userId: ctx.userId }).run()
  }
}

/**
 * Cancelling a purchase takes its value back out of the cost (plan §3.5.6).
 * When nothing changed the cost since the purchase, it goes back exactly to
 * what it was before; otherwise the purchase is taken out of the average:
 * (stock × cost − this line's value) ÷ (stock − its quantity). A product with
 * «متوسط التكلفة» off was never moved, so nothing changes for it.
 */
function revertCost(tx: Tx, ctx: Ctx, l: LineRow, purchaseId: string): void {
  const product = tx.select().from(t.products).where(eq(t.products.id, l.productId)).get()
  if (!product || !product.avgCost) return
  const units = tx
    .select()
    .from(t.productUnits)
    .where(and(eq(t.productUnits.productId, product.id), isNull(t.productUnits.removedAt)))
    .all()
  const baseUnit = units.find((u) => u.position === 0)
  if (!baseUnit) return
  const base = l.stockQty ?? (baseUnit.id === l.unitId ? l.qty : null)
  if (!base) return
  const made = tx
    .select()
    .from(t.priceChanges)
    .where(and(eq(t.priceChanges.sourceId, purchaseId), eq(t.priceChanges.source, 'purchase'), eq(t.priceChanges.unitId, baseUnit.id), eq(t.priceChanges.field, 'cost')))
    .all()
    .reverse()
  const undone = made.find((c) => c.newValue === baseUnit.cost && c.oldValue !== null)
  const held = product.stock !== null && product.stock > 0 ? product.stock : 0
  const rest = held - base
  let next: number | null = null
  if (undone) next = undone.oldValue
  else if (rest > 0) next = round((held * baseUnit.cost - l.gross * 1000) / rest)
  else next = made.at(-1)?.oldValue ?? null
  // a cost can never go to zero or below by a cancellation
  if (next === null || next <= 0 || next === baseUnit.cost) return
  const now = iso(ctx.now())
  for (const u of units) {
    if (u.factor === null) continue
    const cost = u.position === 0 ? next : round((next * u.factor) / 1000)
    if (cost === u.cost) continue
    tx.update(t.productUnits).set({ cost }).where(eq(t.productUnits.id, u.id)).run()
    tx.insert(t.priceChanges).values({ id: newId(), productId: product.id, unitId: u.id, field: 'cost', oldValue: u.cost, newValue: cost, source: 'purchase-cancel', sourceId: purchaseId, at: now, userId: ctx.userId }).run()
  }
}

/* ------------------------------ purchases ------------------------------ */

export interface PurchaseInput {
  supplierAccountId: string
  supplierRef?: string
  /** the supplier invoice's date (today or earlier) */
  date: string
  lines: PurchaseLineInput[]
  paid: { method: PurchasePayMethod; amount: number }[]
  note?: string
  opKey?: string
}

export function addPurchase(ctx: Ctx, input: PurchaseInput): Purchase {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'purchase.add', () => {
      const supplier = supplierAccount(tx, input.supplierAccountId)
      notFuture(ctx, input.date)
      const priced = priceLines(tx, ctx, input.lines)
      const total = priced.reduce((a, p) => a + p.gross, 0)
      const net = priced.reduce((a, p) => a + p.net, 0)
      const paid = input.paid.filter((p) => p.amount !== 0)
      for (const p of paid) if (!Number.isInteger(p.amount) || p.amount < 0) refuse('Amounts paid must be more than zero')
      const paidNow = paid.reduce((a, p) => a + p.amount, 0)
      if (paidNow > total) refuse('More was paid than the purchase total')
      const credit = total - paidNow

      const now = ctx.now()
      const shiftId = currentShiftId(tx)
      if (paid.some((p) => p.method === 'cash') && !shiftId) refuse('Open a shift first: cash paid from the drawer belongs to a shift')
      const id = newId()
      const number = `P-${pad(nextSeq(tx, 'purchase'), 4)}`
      tx.insert(t.purchases)
        .values({ id, number, supplierAccountId: supplier.id, supplierRef: input.supplierRef?.trim() || null, date: input.date, enteredAt: iso(now), currency: supplier.currency, net, tax: total - net, total, credit, status: 'received', userId: ctx.userId, shiftId, note: input.note?.trim() || null })
        .run()
      const sameCurrency = supplier.currency === organizationOf(tx).currency
      priced.forEach((p, position) => {
        tx.insert(t.purchaseLines)
          .values({ ...lineRow(p, position), purchaseId: id })
          .run()
        const before = tx.select({ stock: t.products.stock }).from(t.products).where(eq(t.products.id, p.product.id)).get()!.stock
        // each product follows its own «متوسط التكلفة» choice; costs in another currency are never mixed in
        if (sameCurrency) applyCost(tx, ctx, p, id, before)
        if (p.stockQty) moveStock(tx, ctx, { productId: p.product.id, qty: p.stockQty, kind: 'purchase', refType: 'purchase', refId: id, unitCost: sameCurrency ? round((p.gross * 1000) / p.stockQty) : null, shiftId })
      })
      for (const p of paid) tx.insert(t.purchasePayments).values({ id: newId(), purchaseId: id, method: p.method, amount: p.amount }).run()
      if (credit) postDocumentEntry(tx, ctx, { accountId: supplier.id, kind: 'debt', amount: credit, date: input.date, refType: 'purchase', refId: id, refNumber: number })
      audit(tx, ctx, 'purchase.add', number, { detail: `${total} ${supplier.currency}` })
      return id
    })
    return purchasesOut(tx, [tx.select().from(t.purchases).where(eq(t.purchases.id, id)).get()!])[0]
  })
}

/** cancelling takes the stock back out, the purchase's value out of the cost, and the unpaid part off the supplier's balance, with the reason */
export function cancelPurchase(ctx: Ctx, input: { id: string; reason: string; opKey?: string }): Purchase {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'purchase.cancel', () => {
      const p = tx.select().from(t.purchases).where(eq(t.purchases.id, input.id)).get() ?? notFound('The purchase')
      if (p.status === 'cancelled') refuse('This purchase is already cancelled')
      const reason = input.reason.trim()
      if (!reason) refuse('Write the reason for cancelling')
      if (tx.select({ id: t.purchaseReturns.id }).from(t.purchaseReturns).where(eq(t.purchaseReturns.purchaseId, p.id)).get()) refuse('Goods from this purchase were already returned; it cannot be cancelled')
      const now = iso(ctx.now())
      const sameCurrency = p.currency === organizationOf(tx).currency
      // last line first, so each one undoes exactly what it did
      const lines = tx.select().from(t.purchaseLines).where(eq(t.purchaseLines.purchaseId, p.id)).orderBy(asc(t.purchaseLines.position)).all().reverse()
      // its stock was counted in a base unit a product no longer has (rebaseProduct): a return still works, a cancel would take the wrong amount
      for (const l of lines) {
        if (!l.stockQty) continue
        const changed = tx
          .select({ id: t.stockMoves.id })
          .from(t.stockMoves)
          .where(and(eq(t.stockMoves.productId, l.productId), eq(t.stockMoves.kind, 'unit'), gt(t.stockMoves.at, p.enteredAt)))
          .get()
        if (changed) refuse(`The base unit of ${l.nameAr} changed after this purchase, so it cannot be cancelled; return the goods instead`)
      }
      for (const l of lines) {
        if (sameCurrency) revertCost(tx, ctx, l, p.id)
        if (l.stockQty) moveStock(tx, ctx, { productId: l.productId, qty: -l.stockQty, kind: 'purchase-cancel', refType: 'purchase', refId: p.id, reason, shiftId: currentShiftId(tx) })
      }
      if (p.credit > 0) postDocumentEntry(tx, ctx, { accountId: p.supplierAccountId, kind: 'payment', amount: p.credit, date: now, refType: 'purchase', refId: p.id, refNumber: p.number, note: reason })
      tx.update(t.purchases).set({ status: 'cancelled', cancelReason: reason, cancelledAt: now, cancelledBy: ctx.userId }).where(eq(t.purchases.id, p.id)).run()
      audit(tx, ctx, 'purchase.cancel', p.number, { detail: reason })
      return p.id
    })
    return purchasesOut(tx, [tx.select().from(t.purchases).where(eq(t.purchases.id, id)).get()!])[0]
  })
}

/** goods sent back: stock goes down and the whole value comes off the supplier's balance */
export function addPurchaseReturn(ctx: Ctx, input: { supplierAccountId: string; purchaseId?: string; date: string; lines: PurchaseLineInput[]; reason: string; opKey?: string }): PurchaseReturn {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'purchase.return', () => {
      const supplier = supplierAccount(tx, input.supplierAccountId)
      notFuture(ctx, input.date)
      const reason = input.reason.trim()
      if (!reason) refuse('Write the reason for the return')
      if (input.purchaseId) {
        const from = tx.select().from(t.purchases).where(eq(t.purchases.id, input.purchaseId)).get() ?? notFound('The purchase')
        if (from.supplierAccountId !== supplier.id) refuse('That purchase is from another supplier')
        if (from.status === 'cancelled') refuse('That purchase was cancelled')
      }
      const priced = priceLines(tx, ctx, input.lines)
      const total = priced.reduce((a, p) => a + p.gross, 0)
      const net = priced.reduce((a, p) => a + p.net, 0)
      const id = newId()
      const number = `R-${pad(nextSeq(tx, 'purchase_return'), 4)}`
      const shiftId = currentShiftId(tx)
      tx.insert(t.purchaseReturns)
        .values({ id, number, supplierAccountId: supplier.id, purchaseId: input.purchaseId ?? null, date: input.date, enteredAt: iso(ctx.now()), currency: supplier.currency, net, tax: total - net, total, reason, userId: ctx.userId, shiftId })
        .run()
      priced.forEach((p, position) => {
        tx.insert(t.purchaseReturnLines)
          .values({ ...lineRow(p, position), returnId: id })
          .run()
        if (p.stockQty) moveStock(tx, ctx, { productId: p.product.id, qty: -p.stockQty, kind: 'purchase-return', refType: 'purchase-return', refId: id, reason, shiftId })
      })
      postDocumentEntry(tx, ctx, { accountId: supplier.id, kind: 'payment', amount: total, date: input.date, refType: 'purchase-return', refId: id, refNumber: number, note: reason })
      audit(tx, ctx, 'purchase.return', number, { detail: reason })
      return id
    })
    return returnsOut(tx, [tx.select().from(t.purchaseReturns).where(eq(t.purchaseReturns.id, id)).get()!])[0]
  })
}
