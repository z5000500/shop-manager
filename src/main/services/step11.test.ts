import { describe, expect, it } from 'vitest'
import { getCatalog } from './catalog'
import { importProducts, parseProductSheet, readNumber } from './importProducts'
import { testShop } from './testing'
import { readXlsx, xlsx } from './xlsx'

/** phase 9: products brought in from an Excel or CSV sheet */

const HEAD = ['الاسم', 'الاسم بالإنجليزية', 'الصنف', 'التقسيم', 'الوحدة', 'الباركود', 'سعر البيع', 'أقل سعر', 'التكلفة', 'الكمية', 'حد إعادة الطلب', 'الرمز المختصر', 'نسبة الضريبة']

describe('numbers as people type them', () => {
  it('reads commas, Arabic digits and decimal marks', () => {
    expect(readNumber('6.50')).toBe(6.5)
    expect(readNumber('1,234.50')).toBe(1234.5)
    expect(readNumber('12,5')).toBe(12.5)
    expect(readNumber('1,234')).toBe(1234)
    expect(readNumber('١٢٫٥')).toBe(12.5)
    expect(readNumber('15%')).toBe(15)
    expect(readNumber('abc')).toBeNull()
    expect(readNumber('')).toBeNull()
  })
})

describe('reading a product sheet', () => {
  it('finds the heading row under a title, and fills what is left empty', () => {
    const { rows, problems, columns } = parseProductSheet(
      [['نموذج استيراد المنتجات'], [], HEAD, ['حليب طازج', 'Fresh milk', 'ألبان', 'حليب', 'حبة', '6281000000011', '6.50', '6', '5.20', '24', '6', '', '15'], ['طماطم', '', '', '', 'كيلو', '', '4.5', '', '', '12.5', '', '101', ''], ['', '', '', '', '', '', '', '', '', '', '', '', '']],
      1500
    )
    expect(problems).toEqual([])
    expect(columns).toHaveLength(13)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ row: 4, nameAr: 'حليب طازج', nameEn: 'Fresh milk', category: 'ألبان', sub: 'حليب', unit: 'حبة', barcode: '6281000000011', price: 650, minPrice: 600, cost: 520, stock: 24_000, reorderAt: 6_000, taxRate: 1500 })
    // the lowest price follows the sale price, the cost is zero, the VAT is the shop's
    expect(rows[1]).toMatchObject({ row: 5, nameAr: 'طماطم', price: 450, minPrice: 450, cost: 0, stock: 12_500, reorderAt: null, plu: '101', taxRate: 1500 })
  })

  it('says which row and column is wrong', () => {
    const { problems } = parseProductSheet(
      [
        ['Name', 'Barcode', 'Price', 'Min price', 'Qty'],
        ['Milk', '111', '6.5', '7', '2'],
        ['', '222', '3', '', ''],
        ['Bread', '111', 'x', '', '-1'],
        ['Water', '', '', '', '']
      ],
      1500
    )
    expect(problems).toEqual([
      { row: 2, column: 'minPrice', kind: 'bad' },
      { row: 3, column: 'name', kind: 'missing' },
      { row: 4, column: 'price', kind: 'bad' },
      { row: 4, column: 'stock', kind: 'bad' },
      { row: 4, column: 'barcode', kind: 'duplicate' },
      { row: 5, column: 'price', kind: 'missing' }
    ])
    expect(parseProductSheet([['a', 'b'], ['1', '2']], 1500).problems).toEqual([{ row: 1, column: 'name', kind: 'missing' }])
  })

  it('reads the sample file the app itself writes', () => {
    const file = xlsx({ title: 'نموذج', rtl: true, columns: HEAD.map((label) => ({ label })), rows: [['حليب', 'Milk', 'ألبان', '', 'حبة', '', 6.5, 6, 5.2, 24, 6, '', 15]] })
    const { rows, problems } = parseProductSheet(readXlsx(file), 1500)
    expect(problems).toEqual([])
    expect(rows).toMatchObject([{ nameAr: 'حليب', price: 650, cost: 520, stock: 24_000 }])
  })
})

describe('saving the sheet', () => {
  const sheet = () =>
    parseProductSheet(
      [HEAD, ['حليب طازج', 'Fresh milk', 'ألبان', 'حليب', 'حبة', '6281000000011', '6.50', '6', '5.20', '24', '6', '', '15'], ['لبن', '', 'ألبان', 'حليب', 'حبة', '', '2', '', '1.5', '', '', '', ''], ['طماطم', '', '', '', 'كيلو', '', '4.5', '', '3', '12.5', '', '101', ''], ['بهارات', '', 'عطارة', '', 'برطمان', '', '9', '', '', '3', '', '', '0']],
      1500
    ).rows

  it('makes the products with their categories and units, each with a barcode and an opening quantity', () => {
    const s = testShop()
    expect(importProducts(s.ctx, { rows: sheet(), general: 'عام', piece: 'حبة', avgCost: true })).toEqual({ added: 4 })
    const cat = getCatalog(s.ctx)
    const name = (id: string) => cat.categories.find((c) => c.id === id)!
    expect(cat.categories.map((c) => c.name.ar).sort()).toEqual(['ألبان', 'حليب', 'عام', 'عطارة'].sort())
    const milk = cat.products.find((p) => p.name.ar === 'حليب طازج')!
    expect(name(milk.categoryId)).toMatchObject({ name: { ar: 'حليب' } })
    expect(name(name(milk.categoryId).parentId!).name.ar).toBe('ألبان')
    expect(milk).toMatchObject({ stock: 24_000, reorderAt: 6_000, taxRate: 1500 })
    expect(milk.units[0]).toMatchObject({ barcode: '6281000000011', price: 650, minPrice: 600, cost: 520, defId: 'piece' })
    // no barcode in the sheet: an internal one
    expect(cat.products.find((p) => p.name.ar === 'لبن')!.units[0].barcode).toMatch(/^20\d{11}$/)
    const tomato = cat.products.find((p) => p.name.ar === 'طماطم')!
    expect(name(tomato.categoryId).name.ar).toBe('عام')
    expect(tomato).toMatchObject({ plu: '101', stock: 12_500 })
    expect(tomato.units[0]).toMatchObject({ saleType: 'weight', defId: 'kg' })
    // a unit the shop did not have is added, counted in pieces
    expect(cat.unitDefs.some((d) => d.name.ar === 'برطمان' && d.saleType === 'piece')).toBe(true)
    expect(cat.products.find((p) => p.name.ar === 'بهارات')).toMatchObject({ taxRate: 0, stock: 3_000 })
  })

  it('saves nothing when one row is refused, and says which', () => {
    const s = testShop()
    const rows = sheet()
    rows[2] = { ...rows[2], barcode: '6281000000011' }
    expect(() => importProducts(s.ctx, { rows, general: 'عام', piece: 'حبة', avgCost: true })).toThrow(/^Row 4: The barcode 6281000000011 already belongs to another product$/)
    const cat = getCatalog(s.ctx)
    expect(cat.products).toEqual([])
    expect(cat.categories).toEqual([])
    // half a piece is not a quantity
    const half = sheet()
    half[0] = { ...half[0], stock: 1500 }
    expect(() => importProducts(s.ctx, { rows: half, general: 'عام', piece: 'حبة', avgCost: true })).toThrow(/^Row 2: A product counted in pieces/)
  })
})
