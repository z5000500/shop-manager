import type { CreditNote, Invoice, Purchase, PurchaseReturn, StockMove, StockMoveKind } from '@/data/types'
import type { AuditEntry } from '@/store/db'
import { baseQty } from '@/store/catalog'

export interface Move {
  id: string
  at: string
  kind: 'sale' | 'return' | 'purchase' | 'purchaseCancel' | 'supplierReturn' | StockMoveKind
  /** signed, base units; null when the unit's content is unknown */
  qty: number | null
  ref?: string
  link?: string
  note?: string
  /** stock right after this movement */
  after: number | null
}

/**
 * Every movement of one product, newest first: sales, sellable returns,
 * purchases (and their cancellation), and manual adjustments. Stock after
 * each line is worked back from today's quantity, so it always reconciles.
 */
export function movesFor(
  productId: string,
  data: { invoices: Invoice[]; creditNotes: CreditNote[]; purchases: Purchase[]; purchaseReturns: PurchaseReturn[]; stockMoves: StockMove[]; audit: AuditEntry[] },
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
        const at = data.audit.find((a) => a.action === 'purchase.cancel' && a.target === p.number)?.at ?? p.enteredAt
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
