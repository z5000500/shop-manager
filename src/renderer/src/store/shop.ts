import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import { organization as demoOrg } from '@/data/demo'
import type { Bilingual, Organization } from '@/data/types'
import { hasDatabase } from '@/lib/bridge'

export type Align = 'right' | 'center' | 'left'
export type TextSize = 'sm' | 'md' | 'lg'

/* ------------------------------ receipt ------------------------------ */

/** Receipt sections, in the order the owner arranges them in Settings → Invoice design. */
export type BlockId = 'logo' | 'name' | 'nameEn' | 'address' | 'phones' | 'vat' | 'title' | 'meta' | 'items' | 'totals' | 'payments' | 'qr' | 'footer'
/** a section of the owner's own words (delivery number, return policy…), added in Settings → Invoice design */
export type TextBlockId = `text-${string}`
export interface ReceiptBlock {
  id: BlockId | TextBlockId
  visible: boolean
  align: Align
  size: TextSize
  /** the words of a text section, printed in the receipt's language (Arabic when the English is empty) */
  text?: Bilingual
}
export const isTextBlock = (b: ReceiptBlock): b is ReceiptBlock & { id: TextBlockId; text: Bilingual } => b.id.startsWith('text-')
/** sections with a fixed table layout: they can move and hide, not re-align */
export const FIXED_BLOCKS: string[] = ['meta', 'items', 'totals', 'payments']

export const DEFAULT_BLOCKS: ReceiptBlock[] = [
  { id: 'logo', visible: true, align: 'center', size: 'md' },
  { id: 'name', visible: true, align: 'center', size: 'md' },
  { id: 'nameEn', visible: true, align: 'center', size: 'md' },
  { id: 'address', visible: true, align: 'center', size: 'md' },
  { id: 'phones', visible: true, align: 'center', size: 'md' },
  { id: 'vat', visible: true, align: 'center', size: 'md' },
  { id: 'title', visible: true, align: 'center', size: 'md' },
  { id: 'meta', visible: true, align: 'center', size: 'md' },
  { id: 'items', visible: true, align: 'center', size: 'md' },
  { id: 'totals', visible: true, align: 'center', size: 'md' },
  { id: 'payments', visible: true, align: 'center', size: 'md' },
  { id: 'qr', visible: true, align: 'center', size: 'md' },
  { id: 'footer', visible: true, align: 'center', size: 'md' }
]

export interface ReceiptOptions {
  width: 80 | 58
  /** English product names under the Arabic ones */
  showEnglish: boolean
  showUnitNet: boolean
  showCashier: boolean
  showCustomer: boolean
  footer: Bilingual
  blocks: ReceiptBlock[]
}

/* ------------------------------- labels ------------------------------ */

export type LabelSize = '38x25' | '50x25' | '50x30' | '58x40'
export const LABEL_MM: Record<LabelSize, [number, number]> = { '38x25': [38, 25], '50x25': [50, 25], '50x30': [50, 30], '58x40': [58, 40] }

/** Everything on a label sits where the owner drags it, in millimetres from the top-left corner. */
export type LabelEl = 'shop' | 'name' | 'unit' | 'price' | 'barcode' | TextBlockId
export const FIXED_LABEL_ELS: LabelEl[] = ['shop', 'name', 'unit', 'price', 'barcode']
export const isTextEl = (el: LabelEl): el is TextBlockId => el.startsWith('text-')
export interface LabelElement {
  visible: boolean
  x: number
  y: number
  w: number
  h: number
  /** font size in pt (not used by the barcode) */
  size: number
  align: Align
  bold: boolean
  /** the words of a text part the owner added (e.g. «السعر شامل الضريبة») */
  text?: string
}
export interface LabelOptions {
  size: LabelSize
  showDigits: boolean
  elements: Record<LabelEl, LabelElement>
}

const BASE: Record<LabelEl, LabelElement> = {
  shop: { visible: true, x: 2, y: 1, w: 46, h: 3, size: 5.5, align: 'center', bold: false },
  name: { visible: true, x: 2, y: 4, w: 46, h: 6.2, size: 8, align: 'center', bold: true },
  unit: { visible: true, x: 2, y: 10.6, w: 21, h: 3.8, size: 6.5, align: 'right', bold: false },
  price: { visible: true, x: 25, y: 10.2, w: 23, h: 4.6, size: 9, align: 'left', bold: true },
  barcode: { visible: true, x: 4, y: 15.4, w: 42, h: 13.2, size: 6, align: 'center', bold: false }
}

const r1 = (v: number) => Math.round(v * 2) / 2

/** a sensible starting layout for any label size, scaled from the 50 × 30 design */
export function defaultLabelLayout(size: LabelSize): Record<LabelEl, LabelElement> {
  const [w, h] = LABEL_MM[size]
  const sx = w / 50
  const sy = h / 30
  const sf = Math.min(sx, sy)
  return Object.fromEntries(
    (Object.keys(BASE) as LabelEl[]).map((k) => {
      const e = BASE[k]
      return [k, { ...e, x: r1(e.x * sx), y: r1(e.y * sy), w: r1(e.w * sx), h: r1(e.h * sy), size: Math.round(e.size * sf * 2) / 2 }]
    })
  ) as Record<LabelEl, LabelElement>
}

/* -------------------------------- store ------------------------------ */

interface ShopState {
  org: Organization & { logo?: string }
  receipt: ReceiptOptions
  label: LabelOptions
  setOrg: (patch: Partial<Organization & { logo?: string }>) => void
  setReceipt: (patch: Partial<ReceiptOptions>) => void
  setBlock: (id: ReceiptBlock['id'], patch: Partial<ReceiptBlock>) => void
  moveBlock: (from: number, to: number) => void
  /** a new text section, placed above the closing line; gives back its id */
  addTextBlock: () => TextBlockId
  removeBlock: (id: TextBlockId) => void
  setLabel: (patch: Partial<LabelOptions>) => void
  setLabelElement: (el: LabelEl, patch: Partial<LabelElement>) => void
  /** a new text part near the bottom of the label; gives back its id */
  addLabelText: () => TextBlockId
  removeLabelElement: (el: TextBlockId) => void
}

const newTextId = (): TextBlockId => `text-${Date.now().toString(36)}`

export const defaultReceipt = (): ReceiptOptions => ({ width: 80, showEnglish: true, showUnitNet: true, showCashier: true, showCustomer: true, footer: demoOrg.receiptFooter, blocks: DEFAULT_BLOCKS })
export const defaultLabel = (size: LabelSize = '50x30'): LabelOptions => ({ size, showDigits: true, elements: defaultLabelLayout(size) })

/** in the desktop app the shop's own database holds all of this (store/connect.ts); nothing is kept twice */
const nowhere: StateStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }

/**
 * Shop identity and print layouts. In the desktop app they are loaded from and
 * saved to the shop's database; the browser preview keeps them in this
 * browser so the demo survives a reload.
 */
export const useShop = create<ShopState>()(
  persist(
    (set) => ({
      org: demoOrg,
      receipt: defaultReceipt(),
      label: defaultLabel(),
      setOrg: (patch) => set((s) => ({ org: { ...s.org, ...patch } })),
      setReceipt: (patch) => set((s) => ({ receipt: { ...s.receipt, ...patch } })),
      setBlock: (id, patch) => set((s) => ({ receipt: { ...s.receipt, blocks: s.receipt.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) } })),
      moveBlock: (from, to) =>
        set((s) => {
          const blocks = [...s.receipt.blocks]
          const [b] = blocks.splice(from, 1)
          blocks.splice(Math.max(0, Math.min(blocks.length, to)), 0, b)
          return { receipt: { ...s.receipt, blocks } }
        }),
      addTextBlock: () => {
        const id = newTextId()
        set((s) => {
          const blocks = [...s.receipt.blocks]
          const at = blocks.findIndex((b) => b.id === 'footer')
          blocks.splice(at < 0 ? blocks.length : at, 0, { id, visible: true, align: 'center', size: 'md', text: { ar: '', en: '' } })
          return { receipt: { ...s.receipt, blocks } }
        })
        return id
      },
      removeBlock: (id) => set((s) => ({ receipt: { ...s.receipt, blocks: s.receipt.blocks.filter((b) => b.id !== id) } })),
      setLabel: (patch) => set((s) => ({ label: { ...s.label, ...patch } })),
      setLabelElement: (el, patch) => set((s) => ({ label: { ...s.label, elements: { ...s.label.elements, [el]: { ...s.label.elements[el], ...patch } } } })),
      addLabelText: () => {
        const id = newTextId()
        set((s) => {
          const [w, h] = LABEL_MM[s.label.size]
          const el: LabelElement = { visible: true, x: 2, y: Math.max(0, h - 5), w: w - 4, h: 3.5, size: 5.5, align: 'center', bold: false, text: '' }
          return { label: { ...s.label, elements: { ...s.label.elements, [id]: el } } }
        })
        return id
      },
      removeLabelElement: (el) =>
        set((s) => {
          const elements = { ...s.label.elements }
          delete elements[el]
          return { label: { ...s.label, elements } }
        })
    }),
    {
      name: 'shop-manager.shop',
      storage: createJSONStorage(() => (hasDatabase ? nowhere : localStorage)),
      version: 2,
      // earlier versions had fixed on/off switches; keep the shop's identity and start the new layouts fresh
      migrate: (persisted, version) => {
        const p = persisted as Partial<ShopState> & { receipt?: Partial<ReceiptOptions>; label?: { size?: LabelSize } }
        if (version < 2) {
          return {
            ...p,
            receipt: { ...defaultReceipt(), width: p.receipt?.width ?? 80, footer: p.receipt?.footer ?? demoOrg.receiptFooter },
            label: defaultLabel(p.label?.size ?? '50x30')
          } as ShopState
        }
        return p as ShopState
      }
    }
  )
)
