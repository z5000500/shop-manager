import { createContext, useContext } from 'react'
import { createStore, useStore } from 'zustand'
import { round, type BasisPoints, type Halalas, type Milli } from '@/lib/money'
import { computeTotals as sharedTotals } from '../../../../shared/invoice'
import type { Bilingual, Invoice, InvoiceLine, PaymentMethod, Product, ProductUnit, SaleType } from '@/data/types'
import { useDb, nextInvoiceNumber } from '@/store/db'
import { useTabs } from '@/store/tabs'

export interface CartLine {
  key: string
  productId: string
  unitId: string
  name: Bilingual
  unitName: Bilingual
  saleType: SaleType
  qty: Milli
  unitPrice: Halalas // incl. VAT
  listPrice: Halalas
  minPrice: Halalas
  taxRate: BasisPoints
  barcode?: string
  plu?: string
  approvedBelowMin?: boolean
  /** symbol printed beside measured quantities (كجم، لتر) */
  symbol?: Bilingual
  /** printed under the item on the receipt, only when written */
  note?: string
}

export type Method = PaymentMethod | 'split'

export interface HeldSale {
  id: string
  heldAt: string
  lines: CartLine[]
  customerAccountId: string | null
  discount: Halalas
}

export interface Totals {
  lines: { key: string; gross: Halalas; discount: Halalas; net: Halalas; tax: Halalas }[]
  gross: Halalas // before discount, incl. VAT
  discount: Halalas
  net: Halalas
  tax: Halalas
  total: Halalas
  count: number
}

/**
 * Prices are VAT-inclusive (shelf prices). Per line: gross = qty × price,
 * the invoice discount is allocated across lines by value, then each line's
 * discounted gross is split into net + VAT. Totals are sums of lines, so the
 * customer always pays exactly the shelf prices minus the discount.
 */
export function computeTotals(lines: CartLine[], discount: Halalas): Totals {
  // the same calculation the database runs when it saves the sale
  const t = sharedTotals(lines, discount)
  return { ...t, lines: t.lines.map((l, i) => ({ key: lines[i].key, ...l })), count: lines.length }
}

let keySeq = 0
const newKey = () => `l${Date.now().toString(36)}${(keySeq++).toString(36)}`

interface CartState {
  lines: CartLine[]
  selected: string | null
  customerAccountId: string | null
  discount: Halalas
  method: Method
  tendered: string
  split: Record<PaymentMethod, string>
  reference: string
  held: HeldSale[]
  /** the manager's latest approval for a price under the lowest; it goes with the sale and is used once */
  approvalToken?: string
  setApprovalToken: (token: string | undefined) => void
  /** line whose note editor is open (F4 opens it for the selected line) */
  noteKey: string | null
  openNote: (key: string | null) => void
  setNote: (key: string, note: string) => void
  /** line whose unit list is open (F3 opens it for the selected line) */
  unitKey: string | null
  openUnits: (key: string | null) => void
  /** another unit of the same product on a line: its own price, the quantity given (the till asks the weight for a weighed unit) */
  setUnit: (key: string, unit: ProductUnit, qty: Milli) => void
  add: (product: Product, unit: ProductUnit, qty?: Milli) => CartLine
  setQty: (key: string, qty: Milli) => void
  setPrice: (key: string, price: Halalas, approved?: boolean) => void
  remove: (key: string) => void
  select: (key: string | null) => void
  clear: () => void
  setCustomer: (id: string | null) => void
  setDiscount: (d: Halalas) => void
  setMethod: (m: Method) => void
  /** F5–F8 or a payment button: picks the method; pressed twice quickly on cash, it fills the exact amount received */
  pressMethod: (m: PaymentMethod) => void
  /** F10 or the split button: turns split payment on or off; pressed twice quickly, it splits the total 50/50 between cash and card */
  pressSplit: () => void
  setTendered: (v: string) => void
  setSplit: (m: PaymentMethod, v: string) => void
  setReference: (v: string) => void
  hold: () => void
  resume: (id: string) => void
  dropHeld: (id: string) => void
  /** the invoice exactly as it will be saved, shown for review before «إكمال وطباعة»; nothing is saved */
  draft: (payments: { method: PaymentMethod; amount: Halalas }[], tendered?: Halalas) => Invoice
  /** saves the sale (in the shop's database in the desktop app) and starts a fresh one; throws when it is refused */
  complete: (payments: { method: PaymentMethod; amount: Halalas }[], tendered?: Halalas) => Promise<Invoice>
}

const emptySplit = (): Record<PaymentMethod, string> => ({ cash: '', mada: '', transfer: '', credit: '' })

/** two presses of the same payment key or button within this time count as a double press */
const DOUBLE_PRESS_MS = 400
let lastPress: { key: Method; at: number } | null = null
function isDoublePress(key: Method): boolean {
  const now = Date.now()
  const double = lastPress !== null && lastPress.key === key && now - lastPress.at < DOUBLE_PRESS_MS
  // a third quick press starts a new pair instead of repeating the double action
  lastPress = double ? null : { key, at: now }
  return double
}
/** an amount as typed in the money boxes, e.g. 1442 halalas → "14.42" */
const asTyped = (h: Halalas) => (h / 100).toFixed(2)
/** one key per sale on screen: pressing «إتمام البيع» again, or retrying after an error, never saves two invoices */
let saleKey: { lines: CartLine[]; key: string } | null = null
const keyFor = (lines: CartLine[]) => {
  if (saleKey?.lines !== lines) saleKey = { lines, key: `sale-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` }
  return saleKey.key
}

const freshSale = { lines: [] as CartLine[], selected: null, customerAccountId: null, discount: 0, method: 'cash' as Method, tendered: '', split: emptySplit(), reference: '', unitKey: null }

/**
 * One cart per tab: every «نقطة البيع» tab has its own (store/tabs.ts), so two
 * sales can be rung up side by side. The till takes its tab's cart (`cartOf`)
 * and hands it down through CartContext; `useCart` reads it like any store.
 */
export type CartStore = ReturnType<typeof createCart>
export const CartContext = createContext<CartStore | null>(null)
export function useCartStore(): CartStore {
  const store = useContext(CartContext)
  if (!store) throw new Error('useCart is used outside the till screen')
  return store
}
export function useCart<T>(selector: (s: CartState) => T): T {
  return useStore(useCartStore(), selector)
}

export const createCart = () =>
  createStore<CartState>()((set, get) => ({
  ...freshSale,
  held: [],
  approvalToken: undefined,
  setApprovalToken: (approvalToken) => set({ approvalToken }),
  noteKey: null,
  openNote: (noteKey) => set({ noteKey }),
  setNote: (key, note) => set((s) => ({ lines: s.lines.map((l) => (l.key === key ? { ...l, note: note.trim() || undefined } : l)) })),
  openUnits: (unitKey) => set({ unitKey }),
  setUnit: (key, unit, qty) =>
    set((s) => ({
      lines: s.lines.map((l) =>
        l.key === key
          ? {
              ...l,
              unitId: unit.id,
              unitName: unit.name,
              saleType: unit.saleType,
              qty: Math.max(qty, unit.saleType === 'weight' ? 1 : 1000),
              // the new unit's own shelf price; a price typed for the old unit does not carry over
              unitPrice: unit.price,
              listPrice: unit.price,
              minPrice: unit.minPrice,
              approvedBelowMin: undefined,
              barcode: unit.barcode,
              symbol: unit.symbol
            }
          : l
      ),
      selected: key
    })),

  add: (product, unit, qty = 1000) => {
    const { lines } = get()
    // the same piece item scanned again adds to its line; weighed items are separate lines
    const same = unit.saleType === 'piece' ? lines.find((l) => l.unitId === unit.id && l.unitPrice === unit.price && !l.note) : undefined
    if (same) {
      const next = { ...same, qty: same.qty + qty }
      set({ lines: lines.map((l) => (l.key === same.key ? next : l)), selected: same.key })
      return next
    }
    const line: CartLine = {
      key: newKey(),
      productId: product.id,
      unitId: unit.id,
      name: product.name,
      unitName: unit.name,
      saleType: unit.saleType,
      qty,
      unitPrice: unit.price,
      listPrice: unit.price,
      minPrice: unit.minPrice,
      taxRate: product.taxRate,
      barcode: unit.barcode,
      plu: product.plu,
      symbol: unit.symbol
    }
    set({ lines: [...lines, line], selected: line.key })
    return line
  },

  setQty: (key, qty) => set((s) => ({ lines: s.lines.map((l) => (l.key === key ? { ...l, qty: Math.max(qty, l.saleType === 'weight' ? 1 : 1000) } : l)) })),

  setPrice: (key, price, approved) =>
    set((s) => ({ lines: s.lines.map((l) => (l.key === key ? { ...l, unitPrice: price, approvedBelowMin: price < l.minPrice ? !!approved : undefined } : l)) })),

  remove: (key) =>
    set((s) => {
      const idx = s.lines.findIndex((l) => l.key === key)
      const lines = s.lines.filter((l) => l.key !== key)
      const neighbour = lines[Math.min(idx, lines.length - 1)]
      return { lines, selected: neighbour?.key ?? null }
    }),

  select: (selected) => set({ selected }),
  clear: () => set({ ...freshSale, split: emptySplit() }),
  setCustomer: (customerAccountId) => set({ customerAccountId }),
  setDiscount: (discount) => set({ discount }),
  setMethod: (method) => set({ method }),
  pressMethod: (method) => {
    if (isDoublePress(method) && method === 'cash') {
      // double press on cash: the customer hands over exactly the total
      const s = get()
      const total = computeTotals(s.lines, s.discount).total
      set({ method, tendered: total > 0 ? asTyped(total) : '' })
      return
    }
    // card, transfer and on account always take the whole total, so a double press only selects them
    set({ method })
  },
  pressSplit: () => {
    if (isDoublePress('split')) {
      // double press on split: half in cash, the rest on card (an odd halala goes to the card)
      const s = get()
      const total = computeTotals(s.lines, s.discount).total
      const cash = Math.floor(total / 2)
      set({ method: 'split', split: total > 0 ? { ...emptySplit(), cash: asTyped(cash), mada: asTyped(total - cash) } : emptySplit() })
      return
    }
    set((s) => ({ method: s.method === 'split' ? 'cash' : 'split' }))
  },
  setTendered: (tendered) => set({ tendered }),
  setSplit: (m, v) => set((s) => ({ split: { ...s.split, [m]: v } })),
  setReference: (reference) => set({ reference }),

  hold: () => {
    const s = get()
    if (!s.lines.length) return
    const held: HeldSale = { id: newKey(), heldAt: new Date().toISOString(), lines: s.lines, customerAccountId: s.customerAccountId, discount: s.discount }
    set({ ...freshSale, split: emptySplit(), held: [held, ...s.held] })
  },

  resume: (id) => {
    const s = get()
    const h = s.held.find((x) => x.id === id)
    if (!h) return
    const rest = s.held.filter((x) => x.id !== id)
    // a sale already on screen is held in its place, never lost
    const swapped: HeldSale[] = s.lines.length ? [{ id: newKey(), heldAt: new Date().toISOString(), lines: s.lines, customerAccountId: s.customerAccountId, discount: s.discount }] : []
    set({ ...freshSale, split: emptySplit(), lines: h.lines, customerAccountId: h.customerAccountId, discount: h.discount, selected: h.lines.at(-1)?.key ?? null, held: [...swapped, ...rest] })
  },

  dropHeld: (id) => set((s) => ({ held: s.held.filter((x) => x.id !== id) })),

  draft: (payments, tendered) => {
    const s = get()
    const db = useDb.getState()
    const totals = computeTotals(s.lines, s.discount)
    const lines: InvoiceLine[] = s.lines.map((l, i) => ({
      productId: l.productId,
      name: l.name,
      unitName: l.unitName,
      saleType: l.saleType,
      qty: l.qty,
      unitPrice: l.unitPrice,
      taxRate: l.taxRate,
      net: totals.lines[i].net,
      tax: totals.lines[i].tax,
      gross: totals.lines[i].gross,
      discount: totals.lines[i].discount,
      unitId: l.unitId,
      symbol: l.symbol,
      note: l.note
    }))
    const creditPart = payments.find((p) => p.method === 'credit')?.amount ?? 0
    const cashPart = payments.find((p) => p.method === 'cash')?.amount ?? 0
    return {
      // no id yet: the receipt on screen draws the basic code, the saved invoice gets its own
      id: '',
      number: nextInvoiceNumber(db),
      issuedAt: new Date().toISOString(),
      cashierId: db.actingUserId,
      customerAccountId: s.customerAccountId ?? undefined,
      lines,
      net: totals.net,
      tax: totals.tax,
      discount: totals.discount,
      total: totals.total,
      payments: payments.filter((p) => p.amount > 0),
      tendered,
      change: tendered !== undefined ? Math.max(tendered - cashPart, 0) : undefined,
      status: creditPart === 0 ? 'paid' : creditPart === totals.total ? 'credit' : 'partial'
    }
  },

  complete: async (payments, tendered) => {
    const s = get()
    const db = useDb.getState()
    const invoice: Invoice = { ...get().draft(payments, tendered), id: `inv-live-${Date.now()}` }
    const saved = await db.completeSale(invoice, { approved: s.lines.map((l) => !!l.approvedBelowMin), opKey: keyFor(s.lines), approvalToken: s.approvalToken })
    saleKey = null
    set({ ...freshSale, split: emptySplit(), approvalToken: undefined })
    return saved
  }
  }))

/**
 * Every tab's cart, kept while the tab is open, also when the tab goes to
 * another page and comes back to the till (owner, 2026-11-27: in 1.2.0 leaving
 * the till dropped the sale and the held ones). A closed tab takes its cart
 * with it.
 */
const carts = new Map<string, CartStore>()
export function cartOf(tabId: string): CartStore {
  let cart = carts.get(tabId)
  if (!cart) carts.set(tabId, (cart = createCart()))
  return cart
}
useTabs.subscribe((s) => {
  for (const id of [...carts.keys()]) if (!s.tabs.some((t) => t.id === id)) carts.delete(id)
})

/** price for a typed line total (piece items) */
export const priceForTotal = (total: Halalas, qty: Milli): Halalas => round((total * 1000) / qty)
/** weight for a typed amount (weighed items) */
export const weightForAmount = (amount: Halalas, pricePerKg: Halalas): Milli => round((amount * 1000) / pricePerKg)
