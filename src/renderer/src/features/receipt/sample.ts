import type { Invoice, InvoiceLine } from '@/data/types'
import { splitGross } from '@/lib/money'

/**
 * An invoice that was never issued, for looking at the receipt design before
 * the shop has sold anything (Settings → «تصميم الفاتورة»). It is built on
 * screen only and is never saved.
 */
export function sampleInvoice(taxRate: number, cashierId: string): Invoice {
  const line = (ar: string, en: string, unitAr: string, unitEn: string, saleType: 'piece' | 'weight', qty: number, unitPrice: number): InvoiceLine => {
    const gross = Math.round((unitPrice * qty) / 1000)
    const { net, tax } = splitGross(gross, taxRate)
    return { productId: 'sample', name: { ar, en }, unitName: { ar: unitAr, en: unitEn }, saleType, qty, unitPrice, taxRate, net, tax, gross, discount: 0 }
  }
  const lines = [line('حليب طازج 1 لتر', 'Fresh milk 1 L', 'حبة', 'Piece', 'piece', 2000, 650), line('خبز أبيض', 'White bread', 'ربطة', 'Bundle', 'piece', 1000, 200), line('طماطم', 'Tomato', 'كيلو', 'Kilogram', 'weight', 750, 450)]
  const total = lines.reduce((a, l) => a + l.gross, 0)
  const net = lines.reduce((a, l) => a + l.net, 0)
  return {
    id: 'sample',
    number: '000001',
    issuedAt: new Date().toISOString(),
    cashierId,
    lines,
    net,
    tax: total - net,
    discount: 0,
    total,
    payments: [{ method: 'cash', amount: total }],
    tendered: 2000,
    change: Math.max(2000 - total, 0),
    status: 'paid'
  }
}
