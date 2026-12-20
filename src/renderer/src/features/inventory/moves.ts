import { useEffect, useMemo, useState } from 'react'
import type { StockHistoryRow, StockUnitRef } from '../../../../shared/api'
import type { CreditNote, Invoice, Product, Purchase, PurchaseReturn, StockMove, StockMoveKind } from '@/data/types'
import { call } from '@/lib/bridge'
import { baseQty } from '@/store/catalog'
import { useDb } from '@/store/db'
import { live } from '@/store/live'

export interface Move {
  id: string
  at: string
  /** «unit»: the base unit changed here (the stock was converted) */
  kind: 'opening' | 'sale' | 'return' | 'purchase' | 'purchaseCancel' | 'supplierReturn' | 'unit' | StockMoveKind
  /** signed, base units; null when the unit's content is unknown */
  qty: number | null
  ref?: string
  link?: string
  note?: string
  /** stock right after this movement */
  after: number | null
  /** the base unit this line's quantities are in, when it is not today's (a line before a base-unit change) */
  unit?: StockUnitRef
  /** a «unit» line: the base unit before and after the change */
  change?: { from: StockUnitRef; to: StockUnitRef }
}

/**
 * A base-unit change (owner, 2026-11-27) leaves the lines before it in the old
 * unit, as they were recorded: walking from the newest line back, each change
 * line names both units and every older line carries the unit it is in.
 */
function withUnits(rows: (Move & { from?: StockUnitRef })[], current: StockUnitRef): Move[] {
  let unit = current
  let older = false
  return rows.map(({ from, ...r }) => {
    if (r.kind === 'unit' && from) {
      const row: Move = { ...r, change: { from, to: unit }, unit: older ? unit : undefined }
      unit = from
      older = true
      return row
    }
    return older ? { ...r, unit } : r
  })
}

/**
 * Every movement of one product, newest first: sales, sellable returns,
 * purchases (and their cancellation), and manual adjustments. Stock after
 * each line is worked back from today's quantity, so it always reconciles.
 */
export function movesFor(
  productId: string,
  data: { invoices: Invoice[]; creditNotes: CreditNote[]; purchases: Purchase[]; purchaseReturns: PurchaseReturn[]; stockMoves: StockMove[] },
  current: number | null
): Move[] {
  const out: Omit<Move, 'after'>[] = []
  for (const inv of data.invoices)
    inv.lines.forEach((l, i) => {
      if (l.productId !== productId) return
      const q = baseQty(productId, { id: l.unitId, name: l.unitName }, l.qty)
      out.push({ id: `s-${inv.id}-${i}`, at: inv.issuedAt, kind: 'sale', qty: q === null ? null : -q, ref: inv.number, link: `/invoices?no=${inv.number}` })
    })
  for (const n of data.creditNotes) {
    const inv = data.invoices.find((x) => x.id === n.invoiceId)
    if (!inv) continue
    for (const l of n.lines) {
      const line = inv.lines[l.index]
      if (line.productId !== productId || l.restock !== 'sellable') continue
      const q = baseQty(productId, { id: line.unitId, name: line.unitName }, l.qty)
      out.push({ id: `r-${n.id}-${l.index}`, at: n.at, kind: 'return', qty: q, ref: n.number, link: `/invoices?no=${inv.number}` })
    }
  }
  for (const p of data.purchases)
    p.lines.forEach((l, i) => {
      if (l.productId !== productId || !l.stockQty) return
      out.push({ id: `p-${p.id}-${i}`, at: p.date, kind: 'purchase', qty: l.stockQty, ref: p.number, link: `/purchases?no=${p.number}` })
      if (p.status === 'cancelled') {
        const at = p.cancelledAt ?? p.enteredAt
        out.push({ id: `pc-${p.id}-${i}`, at, kind: 'purchaseCancel', qty: -l.stockQty, ref: p.number, link: `/purchases?no=${p.number}` })
      }
    })
  for (const r of data.purchaseReturns)
    r.lines.forEach((l, i) => {
      if (l.productId !== productId || !l.stockQty) return
      out.push({ id: `pr-${r.id}-${i}`, at: r.date, kind: 'supplierReturn', qty: -l.stockQty, ref: r.number, link: `/purchases?no=${r.number}` })
    })
  for (const m of data.stockMoves) if (m.productId === productId) out.push({ id: m.id, at: m.at, kind: m.kind, qty: m.qty, note: m.reason })

  out.sort((a, b) => b.at.localeCompare(a.at))
  let after: number | null = current
  return out.map((mv) => {
    const row: Move = { ...mv, after }
    if (after !== null && mv.qty !== null) after -= mv.qty
    return row
  })
}

/** a movement as the database recorded it, in the words the Inventory page uses */
function fromRow(r: StockHistoryRow): Omit<Move, 'after'> & { from?: StockUnitRef } {
  const base = { id: r.id, at: r.at, qty: r.qty, note: r.reason }
  switch (r.kind) {
    case 'sale':
      return { ...base, kind: 'sale', ref: r.ref?.number, link: r.ref ? `/invoices?no=${r.ref.number}` : undefined, note: undefined }
    case 'return':
      return { ...base, kind: 'return', ref: r.ref?.number, link: r.ref?.invoiceNumber ? `/invoices?no=${r.ref.invoiceNumber}` : undefined, note: undefined }
    // an edited invoice: the original comes back, the new one goes out
    case 'replace':
      return r.qty < 0
        ? { ...base, kind: 'sale', ref: r.ref?.number, link: r.ref ? `/invoices?no=${r.ref.number}` : undefined, note: undefined }
        : { ...base, kind: 'return', ref: r.ref?.number, link: r.ref?.invoiceNumber ? `/invoices?no=${r.ref.invoiceNumber}` : undefined, note: undefined }
    case 'purchase':
      return { ...base, kind: 'purchase', ref: r.ref?.number, link: r.ref ? `/purchases?no=${r.ref.number}` : undefined, note: undefined }
    case 'purchase-cancel':
      return { ...base, kind: 'purchaseCancel', ref: r.ref?.number, link: r.ref ? `/purchases?no=${r.ref.number}` : undefined }
    case 'purchase-return':
      return { ...base, kind: 'supplierReturn', ref: r.ref?.number, link: r.ref ? `/purchases?no=${r.ref.number}` : undefined }
    case 'opening':
      return { ...base, kind: 'opening', note: undefined }
    case 'unit':
      return { ...base, kind: 'unit', from: r.from }
    default:
      return { ...base, kind: r.kind }
  }
}

/**
 * One product's movements, newest first, with the stock after each. The
 * desktop app reads them as the database recorded them (every change of stock
 * is one movement there); the browser preview works them out from the demo
 * documents.
 */
export function useProductMoves(product: Product): Move[] {
  const invoices = useDb((s) => s.invoices)
  const creditNotes = useDb((s) => s.creditNotes)
  const purchases = useDb((s) => s.purchases)
  const purchaseReturns = useDb((s) => s.purchaseReturns)
  const stockMoves = useDb((s) => s.stockMoves)
  const [rows, setRows] = useState<{ productId: string; list: StockHistoryRow[] }>({ productId: '', list: [] })

  // any movement of this product changes its stock, so the stock is what says "read again"; so does a new base unit
  const baseId = product.units[0]?.id
  useEffect(() => {
    if (!live.sales) return
    let alive = true
    call('stock.history', { productId: product.id })
      .then((list) => alive && setRows({ productId: product.id, list }))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [product.id, product.stock, baseId])

  return useMemo(() => {
    // the browser preview works its lines out with today's contents, so they are all in today's unit
    if (!live.sales) return movesFor(product.id, { invoices, creditNotes, purchases, purchaseReturns, stockMoves }, product.stock)
    if (rows.productId !== product.id) return []
    let after: number | null = product.stock
    const list = rows.list.map((r) => {
      const row = { ...fromRow(r), after }
      if (after !== null) after -= r.qty
      return row
    })
    return withUnits(list, product.units[0])
  }, [rows, product.id, product.stock, product.units, invoices, creditNotes, purchases, purchaseReturns, stockMoves])
}
