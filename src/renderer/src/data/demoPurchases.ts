/**
 * DEMO DATA — supplier purchases for the front-end review. Purchases bought on
 * credit match the supplier debts already in demo.ts (same P- numbers), and a
 * few were paid on the spot, so they show in the statement without changing
 * the balance.
 */
import { lineAmount, splitGross, type Halalas } from '@/lib/money'
import { products, transactions } from './demo'
import type { CurrencyCode, Purchase, PurchaseLine, PurchasePayMethod, PurchaseReturn } from './types'

const DAY = 86_400_000
const sar = (v: number): Halalas => Math.round(v * 100)

/** [part of the Arabic product name, unit index, quantity, cost per unit incl. VAT] */
type Item = [string, number, number, number]

function line([frag, ui, q, cost]: Item): PurchaseLine {
  const p = products.find((x) => x.name.ar.includes(frag))!
  const u = p.units[ui]
  const qty = Math.round(q * 1000)
  const gross = lineAmount(sar(cost), qty)
  const { net, tax } = splitGross(gross, p.taxRate)
  const stockQty = ui === 0 ? qty : u.factor ? qty * u.factor : null
  return { productId: p.id, unitId: u.id, name: p.name, unitName: u.name, saleType: u.saleType, qty, cost: sar(cost), taxRate: p.taxRate, net, tax, gross, stockQty }
}

function purchase(number: string, supplierAccountId: string, items: Item[], opts: { ref?: string; daysAgo?: number; paid?: [PurchasePayMethod, number][]; currency?: CurrencyCode } = {}): Purchase {
  const lines = items.map(line)
  const total = lines.reduce((a, l) => a + l.gross, 0)
  const net = lines.reduce((a, l) => a + l.net, 0)
  const paid = (opts.paid ?? []).map(([method, amount]) => ({ method, amount: sar(amount) }))
  const paidSum = paid.reduce((a, p) => a + p.amount, 0)
  // bought on credit: dated like its debt in the ledger
  const tx = transactions.find((t) => t.ref?.type === 'purchase' && t.ref.number === number)
  const at = tx?.date ?? (() => {
    const d = new Date(Date.now() - (opts.daysAgo ?? 1) * DAY)
    d.setHours(11, 20, 0, 0)
    return d.toISOString()
  })()
  return {
    id: `pur-${number}`,
    number,
    supplierAccountId,
    supplierRef: opts.ref,
    date: at,
    enteredAt: at,
    currency: opts.currency ?? 'SAR',
    lines,
    net,
    tax: total - net,
    total,
    paid,
    credit: total - paidSum,
    status: 'received',
    userId: 'u1'
  }
}

export const purchases: Purchase[] = [
  purchase('P-0083', 'a12', [['مياه شرب', 1, 70, 14]], { ref: 'HW-20931' }),
  purchase('P-0087', 'a8', [['تمر سكري', 0, 66, 25]], { ref: 'GD-1184' }),
  purchase('P-0091', 'a6', [['حليب طازج', 0, 180, 9], ['لبن 1', 0, 200, 5.1], ['زبادي', 0, 100, 6]], { ref: 'ND-77410' }),
  purchase('P-0094', 'a11', [['مكسرات مشكلة', 0, 60, 20]], { ref: 'GN-2026-118', currency: 'USD' }),
  purchase('P-0099', 'a9', [['رز بسمتي', 0, 20, 40], ['سكر أبيض', 0, 40, 7], ['معكرونة', 0, 40, 3]], { ref: 'KT-5530' }),
  purchase('P-0100', 'a7', [['كرواسون', 0, 80, 2.25]], { daysAgo: 9, paid: [['cash', 180]] }),
  purchase('P-0101', 'a7', [['خبز صامولي', 0, 120, 2.25], ['خبز تميس', 0, 175, 0.8]]),
  purchase('P-0102', 'a12', [['مياه شرب', 1, 80, 14]], { ref: 'HW-21077', daysAgo: 6, paid: [['transfer', 1120]] }),
  purchase('P-0103', 'a6', [['لبن 1', 0, 100, 5.4]], { ref: 'ND-77902', daysAgo: 5, paid: [['cash', 540]] }),
  purchase('P-0104', 'a6', [['حليب طازج', 0, 300, 9], ['لبن 1', 0, 250, 5.1], ['جبنة شيدر', 0, 100, 7.75], ['بيض أبيض', 0, 4, 17.5]], { ref: 'ND-78015' }),
  purchase('P-0105', 'a8', [['لوز محمص', 0, 10, 75], ['تمر سكري', 0, 6, 25]], { ref: 'GD-1239', daysAgo: 3, paid: [['cash', 500]] }),
  purchase('P-0106', 'a7', [['خبز صامولي', 0, 60, 2.25], ['خبز تميس', 0, 65, 1]])
]

/** DEMO: goods sent back to a supplier; their value comes off the supplier balance */
export const purchaseReturns: PurchaseReturn[] = [
  (() => {
    const lines = [line(['لبن 1', 0, 10, 5.1])]
    const total = lines.reduce((a, l) => a + l.gross, 0)
    const net = lines.reduce((a, l) => a + l.net, 0)
    const d = new Date(Date.now() - 2 * DAY)
    d.setHours(10, 5, 0, 0)
    return {
      id: 'ret-R-0001',
      number: 'R-0001',
      supplierAccountId: 'a6',
      purchaseId: 'pur-P-0104',
      purchaseNumber: 'P-0104',
      date: d.toISOString(),
      enteredAt: d.toISOString(),
      currency: 'SAR' as const,
      lines,
      net,
      tax: total - net,
      total,
      reason: 'قاربت على انتهاء الصلاحية',
      userId: 'u1'
    }
  })()
]
