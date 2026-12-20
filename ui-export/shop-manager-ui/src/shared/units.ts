import type { UnitDef } from './types'

/** Units every shop starts with; the owner adds more from the product editor. */
export const BUILTIN_UNITS: UnitDef[] = [
  { id: 'piece', name: { ar: 'حبة', en: 'Piece' }, saleType: 'piece', builtIn: true },
  { id: 'carton', name: { ar: 'كرتون', en: 'Carton' }, saleType: 'piece', builtIn: true },
  { id: 'box', name: { ar: 'علبة', en: 'Box' }, saleType: 'piece', builtIn: true },
  { id: 'bottle', name: { ar: 'عبوة', en: 'Bottle' }, saleType: 'piece', builtIn: true },
  { id: 'bag', name: { ar: 'كيس', en: 'Bag' }, saleType: 'piece', builtIn: true },
  { id: 'pack', name: { ar: 'ربطة', en: 'Bundle' }, saleType: 'piece', builtIn: true },
  { id: 'tray', name: { ar: 'طبق', en: 'Tray' }, saleType: 'piece', builtIn: true },
  { id: 'kg', name: { ar: 'كيلو', en: 'Kilogram' }, saleType: 'weight', symbol: { ar: 'كجم', en: 'kg' }, builtIn: true },
  { id: 'g', name: { ar: 'جرام', en: 'Gram' }, saleType: 'weight', symbol: { ar: 'جم', en: 'g' }, builtIn: true },
  { id: 'l', name: { ar: 'لتر', en: 'Litre' }, saleType: 'weight', symbol: { ar: 'لتر', en: 'L' }, builtIn: true }
]
