/**
 * DEMO DATA — for the front-end review only. Nothing here is real business
 * data; every screen that shows it carries the "demo data" badge.
 * Balances are derived from transactions, never stored, exactly as the
 * back-end will do it.
 */
import { lineAmount, splitGross, type Halalas, type Milli } from '@/lib/money'
import type {
  Account,
  AccountTx,
  Category,
  Contact,
  Invoice,
  InvoiceLine,
  Organization,
  PaymentMethod,
  Product,
  ProductUnit,
  Reminder,
  Shift,
  User
} from './types'

/* ---------- helpers ---------- */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = rng(20261103)

function ean13(body12: string): string {
  const sum = body12
    .split('')
    .reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0)
  return body12 + String((10 - (sum % 10)) % 10)
}
let barcodeSeq = 100200300
const nextBarcode = (): string => ean13('628' + String(barcodeSeq++).padStart(9, '0'))

const sar = (v: number): Halalas => Math.round(v * 100)
const kg = (v: number): Milli => Math.round(v * 1000)
const pcs = (v: number): Milli => v * 1000

const DAY = 86_400_000
const now = new Date()
const iso = (d: Date): string => d.toISOString()
const daysAgo = (n: number, h = 10, m = 0): Date => {
  const d = new Date(now.getTime() - n * DAY)
  d.setHours(h, m, 0, 0)
  return d
}

/* ---------- organisation ---------- */
export const organization: Organization = {
  name: { ar: 'تموينات الريّان', en: 'Al Rayyan Grocery' },
  vatNumber: '300123456700003',
  crNumber: '1010123456',
  phones: ['0112345678', '0551234567'],
  address: { ar: 'الرياض، حي النخيل، شارع الأمير سعود', en: 'Al Nakheel, Prince Saud St, Riyadh' },
  defaultCurrency: 'SAR',
  taxRate: 1500,
  pricesIncludeTax: true,
  closingTime: '02:00',
  receiptFooter: { ar: 'شكرًا لتسوقكم معنا', en: 'Thank you for shopping with us' }
}

/* ---------- catalogue ---------- */
export const categories: Category[] = [
  { id: 'veg', name: { ar: 'خضار وفواكه', en: 'Fruit & vegetables' } },
  { id: 'dairy', name: { ar: 'ألبان وبيض', en: 'Dairy & eggs' } },
  { id: 'bakery', name: { ar: 'مخبوزات', en: 'Bakery' } },
  { id: 'drinks', name: { ar: 'مشروبات', en: 'Drinks' } },
  { id: 'pantry', name: { ar: 'مواد غذائية', en: 'Pantry' } },
  { id: 'dates', name: { ar: 'تمور ومكسرات', en: 'Dates & nuts' } },
  { id: 'snacks', name: { ar: 'حلويات وسناكات', en: 'Snacks & sweets' } },
  { id: 'frozen', name: { ar: 'لحوم ومجمدات', en: 'Meat & frozen' } },
  { id: 'cleaning', name: { ar: 'منظفات', en: 'Cleaning' } }
]

const U = {
  piece: { ar: 'حبة', en: 'Piece' },
  carton: { ar: 'كرتون', en: 'Carton' },
  kg: { ar: 'كيلو', en: 'kg' },
  pack: { ar: 'ربطة', en: 'Bundle' },
  bag: { ar: 'كيس', en: 'Bag' },
  box: { ar: 'علبة', en: 'Box' },
  tray: { ar: 'طبق', en: 'Tray' },
  bottle: { ar: 'عبوة', en: 'Bottle' }
}

let unitSeq = 1
function unit(
  name: { ar: string; en: string },
  price: number,
  opts: { factor?: number | null; weight?: boolean; min?: number; cost?: number; barcode?: boolean } = {}
): ProductUnit {
  return {
    id: `u${unitSeq++}`,
    name,
    saleType: opts.weight ? 'weight' : 'piece',
    factor: opts.factor === undefined ? 1 : opts.factor,
    barcode: opts.barcode === false || opts.weight ? undefined : nextBarcode(),
    price: sar(price),
    minPrice: sar(opts.min ?? Math.floor(price * 0.92 * 100) / 100),
    cost: sar(opts.cost ?? Math.round((price / 1.15) * 0.78 * 100) / 100)
  }
}

let productSeq = 1
function product(
  ar: string,
  en: string,
  categoryId: string,
  units: ProductUnit[],
  extra: Partial<Pick<Product, 'plu' | 'stock' | 'reorderAt' | 'quick'>> = {}
): Product {
  return {
    id: `p${productSeq++}`,
    name: { ar, en },
    categoryId,
    taxRate: 1500,
    units,
    stock: extra.stock === undefined ? null : extra.stock,
    reorderAt: extra.reorderAt,
    plu: extra.plu,
    quick: extra.quick,
    active: true
  }
}

export const products: Product[] = [
  // loose produce, sold by weight, keyed by PLU
  product('طماطم', 'Tomatoes', 'veg', [unit(U.kg, 4.95, { weight: true })], { plu: '101', quick: true, stock: kg(38.4), reorderAt: kg(20) }),
  product('خيار', 'Cucumbers', 'veg', [unit(U.kg, 5.5, { weight: true })], { plu: '102', quick: true, stock: kg(21.7), reorderAt: kg(15) }),
  product('بطاطس', 'Potatoes', 'veg', [unit(U.kg, 3.95, { weight: true })], { plu: '103', quick: true, stock: kg(64), reorderAt: kg(25) }),
  product('بصل أحمر', 'Red onions', 'veg', [unit(U.kg, 3.25, { weight: true })], { plu: '104', quick: true, stock: kg(12.2), reorderAt: kg(20) }),
  product('موز', 'Bananas', 'veg', [unit(U.kg, 6.95, { weight: true })], { plu: '105', quick: true, stock: kg(18.9), reorderAt: kg(12) }),
  product('ليمون', 'Lemons', 'veg', [unit(U.kg, 8.5, { weight: true })], { plu: '106', quick: true, stock: kg(7.3), reorderAt: kg(8) }),
  product('تفاح أحمر', 'Red apples', 'veg', [unit(U.kg, 9.95, { weight: true })], { plu: '108', quick: true, stock: kg(26.5), reorderAt: kg(10) }),
  product('تمر سكري', 'Sukkari dates', 'dates', [unit(U.kg, 32, { weight: true, min: 29 })], { plu: '107', quick: true, stock: kg(44), reorderAt: kg(10) }),
  product('مكسرات مشكلة', 'Mixed nuts', 'dates', [unit(U.kg, 79, { weight: true, min: 72 })], { plu: '301', stock: kg(9.6), reorderAt: kg(5) }),
  product('لوز محمص', 'Roasted almonds', 'dates', [unit(U.kg, 95, { weight: true, min: 88 })], { plu: '302', stock: kg(3.1), reorderAt: kg(4) }),
  product('سمك سيباس', 'Sea bass', 'frozen', [unit(U.kg, 39.95, { weight: true, min: 36 })], { plu: '401', stock: kg(11.4), reorderAt: kg(6) }),
  // bakery
  product('خبز صامولي', 'Samoli bread', 'bakery', [unit(U.pack, 3, { min: 3 })], { plu: '201', quick: true, stock: pcs(46), reorderAt: pcs(20) }),
  product('خبز تميس', 'Tamees bread', 'bakery', [unit(U.piece, 1, { min: 1 })], { plu: '202', quick: true, stock: pcs(60), reorderAt: pcs(30) }),
  product('كرواسون بالجبن', 'Cheese croissant', 'bakery', [unit(U.piece, 2.5)], { stock: pcs(24), reorderAt: pcs(10) }),
  // dairy
  product('حليب طازج كامل الدسم 2 لتر', 'Fresh full-fat milk 2 L', 'dairy', [unit(U.piece, 11.5, { min: 11 })], { stock: pcs(32), reorderAt: pcs(18) }),
  product('لبن 1 لتر', 'Laban 1 L', 'dairy', [unit(U.piece, 6.5)], { stock: pcs(41), reorderAt: pcs(20) }),
  product('زبادي كامل الدسم 6 × 170 جم', 'Full-fat yoghurt 6 × 170 g', 'dairy', [unit(U.box, 8.5)], { stock: pcs(14), reorderAt: pcs(12) }),
  product('جبنة شيدر شرائح 200 جم', 'Cheddar slices 200 g', 'dairy', [unit(U.piece, 9.95)], { stock: pcs(19), reorderAt: pcs(8) }),
  product('بيض أبيض', 'White eggs', 'dairy', [unit(U.tray, 21.95, { min: 20.5 })], { stock: pcs(9), reorderAt: pcs(10) }),
  // drinks (piece + carton)
  product('مياه شرب 330 مل', 'Drinking water 330 ml', 'drinks', [unit(U.bottle, 0.6, { min: 0.5 }), unit({ ar: 'كرتون (40 عبوة)', en: 'Carton (40)' }, 18.95, { factor: 40, min: 17.5 })], { stock: pcs(1240), reorderAt: pcs(400) }),
  product('مشروب غازي 330 مل', 'Soft drink 330 ml', 'drinks', [unit(U.piece, 2.5), unit({ ar: 'كرتون (24 علبة)', en: 'Carton (24)' }, 55, { factor: 24, min: 52 })], { stock: pcs(312), reorderAt: pcs(96) }),
  product('عصير برتقال 1 لتر', 'Orange juice 1 L', 'drinks', [unit(U.piece, 7.95)], { stock: pcs(22), reorderAt: pcs(12) }),
  product('شاي أحمر 100 كيس', 'Black tea 100 bags', 'drinks', [unit(U.box, 15.75)], { stock: pcs(27), reorderAt: pcs(10) }),
  product('قهوة عربية 250 جم', 'Arabic coffee 250 g', 'drinks', [unit(U.bag, 28, { min: 26 })], { stock: pcs(16), reorderAt: pcs(8) }),
  // pantry
  product('رز بسمتي 5 كجم', 'Basmati rice 5 kg', 'pantry', [unit(U.bag, 52, { min: 49 })], { stock: pcs(18), reorderAt: pcs(10) }),
  product('سكر أبيض 2 كجم', 'White sugar 2 kg', 'pantry', [unit(U.bag, 8.95)], { stock: pcs(35), reorderAt: pcs(12) }),
  product('زيت دوار الشمس 1.5 لتر', 'Sunflower oil 1.5 L', 'pantry', [unit(U.bottle, 15.95)], { stock: pcs(21), reorderAt: pcs(10) }),
  product('معكرونة 400 جم', 'Pasta 400 g', 'pantry', [unit(U.bag, 3.5)], { stock: pcs(58), reorderAt: pcs(20) }),
  product('معجون طماطم 135 جم', 'Tomato paste 135 g', 'pantry', [unit(U.piece, 1.25, { min: 1.1 }), unit({ ar: 'كرتون (48 حبة)', en: 'Carton (48)' }, 55, { factor: 48, min: 52 })], { stock: pcs(96), reorderAt: pcs(48) }),
  product('تونة قطع 185 جم', 'Chunk tuna 185 g', 'pantry', [unit(U.piece, 6.95)], { stock: pcs(4), reorderAt: pcs(12) }),
  // snacks
  product('شيبس بالملح 23 جم', 'Salted chips 23 g', 'snacks', [unit(U.piece, 1), unit({ ar: 'كرتون (24 كيس)', en: 'Carton (24)' }, 22, { factor: 24, min: 21 })], { stock: pcs(140), reorderAt: pcs(48) }),
  product('بسكويت بالشوكولاتة', 'Chocolate biscuits', 'snacks', [unit(U.piece, 2.5)], { stock: pcs(66), reorderAt: pcs(24) }),
  // frozen & meat
  product('دجاج كامل مجمد 1000 جم', 'Frozen whole chicken 1 kg', 'frozen', [unit(U.piece, 15.95, { min: 15 })], { stock: pcs(23), reorderAt: pcs(10) }),
  // cleaning
  product('سائل غسيل صحون 1 لتر', 'Dish soap 1 L', 'cleaning', [unit(U.bottle, 9.5)], { stock: pcs(17), reorderAt: pcs(8) }),
  product('مناديل 200 × 5', 'Tissues 200 × 5', 'cleaning', [unit(U.pack, 14.95)], { stock: pcs(12), reorderAt: pcs(6) }),
  product('صابون يدين 500 مل', 'Hand soap 500 ml', 'cleaning', [unit(U.bottle, 8.75)], { stock: pcs(2), reorderAt: pcs(6) })
]

export const productById = new Map(products.map((p) => [p.id, p]))

/* ---------- people ---------- */
export const users: User[] = [
  { id: 'u1', name: 'عبدالله الريّان', role: 'owner' },
  { id: 'u2', name: 'أحمد سالم', role: 'cashier', employeeId: 'e1' },
  { id: 'u3', name: 'يوسف علي', role: 'inventory', employeeId: 'e2' }
]

// employees and their salaries live in demoPayroll.ts

/* ---------- contacts & accounts (Tijarty) ---------- */
export const accountCategories: Category[] = [
  { id: 'customers', name: { ar: 'عملاء', en: 'Customers' } },
  { id: 'suppliers', name: { ar: 'موردون', en: 'Suppliers' } },
  { id: 'personal', name: { ar: 'شخصي', en: 'Personal' } }
]

export const contacts: Contact[] = [
  { id: 'c1', name: 'أبو فهد', kind: 'individual', phone: '0551234567', categoryId: 'customers' },
  { id: 'c2', name: 'محمد العتيبي', kind: 'individual', phone: '0504448811', categoryId: 'customers' },
  { id: 'c3', name: 'مطعم الديرة', kind: 'company', phone: '0114567890', vatNumber: '310456789000003', categoryId: 'customers' },
  { id: 'c4', name: 'سالم الحربي', kind: 'individual', phone: '0532229090', categoryId: 'customers' },
  { id: 'c5', name: 'أم خالد', kind: 'individual', phone: '0567771234', categoryId: 'customers' },
  { id: 'c6', name: 'شركة الألبان الوطنية', kind: 'supplier', phone: '920001234', email: 'orders@dairy.example', vatNumber: '300987654300003', categoryId: 'suppliers' },
  { id: 'c7', name: 'مخبز الريّان', kind: 'supplier', phone: '0118889900', vatNumber: '310222333400003', categoryId: 'suppliers' },
  { id: 'c8', name: 'مؤسسة التمور الذهبية', kind: 'supplier', phone: '0163334455', vatNumber: '300555666700003', categoryId: 'suppliers' },
  { id: 'c9', name: 'مؤسسة الخليج للتجارة', kind: 'company', phone: '0138765432', vatNumber: '300111222300003', categoryId: 'suppliers' },
  { id: 'c10', name: 'Global Nuts Trading', kind: 'supplier', email: 'sales@globalnuts.example', categoryId: 'suppliers' },
  { id: 'c11', name: 'شركة المياه الصحية', kind: 'supplier', phone: '920004321', vatNumber: '300777888900003', categoryId: 'suppliers' },
  { id: 'c12', name: 'خالد المندوب', kind: 'rep', phone: '0590001122', categoryId: 'personal' }
]

export const accounts: Account[] = [
  { id: 'a1', contactId: 'c1', type: 'debtor', currency: 'SAR', creditLimit: sar(500), createdAt: iso(daysAgo(120)) },
  { id: 'a2', contactId: 'c2', type: 'debtor', currency: 'SAR', creditLimit: sar(1500), openingBalance: { amount: sar(900), date: daysAgo(95).toISOString().slice(0, 10) }, createdAt: iso(daysAgo(95)) },
  { id: 'a3', contactId: 'c3', type: 'debtor', currency: 'SAR', creditLimit: sar(3000), createdAt: iso(daysAgo(200)) },
  { id: 'a4', contactId: 'c4', type: 'debtor', currency: 'SAR', createdAt: iso(daysAgo(60)) },
  { id: 'a5', contactId: 'c5', type: 'debtor', currency: 'SAR', createdAt: iso(daysAgo(40)) },
  { id: 'a6', contactId: 'c6', type: 'creditor', currency: 'SAR', createdAt: iso(daysAgo(300)) },
  { id: 'a7', contactId: 'c7', type: 'creditor', currency: 'SAR', createdAt: iso(daysAgo(300)) },
  { id: 'a8', contactId: 'c8', type: 'creditor', currency: 'SAR', openingBalance: { amount: sar(1500), date: daysAgo(150).toISOString().slice(0, 10) }, createdAt: iso(daysAgo(150)) },
  { id: 'a9', contactId: 'c9', type: 'creditor', currency: 'SAR', createdAt: iso(daysAgo(90)) },
  { id: 'a10', contactId: 'c9', type: 'debtor', currency: 'SAR', creditLimit: sar(2000), createdAt: iso(daysAgo(90)) },
  { id: 'a11', contactId: 'c10', type: 'creditor', currency: 'USD', createdAt: iso(daysAgo(70)) },
  { id: 'a12', contactId: 'c11', type: 'creditor', currency: 'SAR', createdAt: iso(daysAgo(250)) },
  { id: 'a13', contactId: 'c12', type: 'creditor', currency: 'SAR', createdAt: iso(daysAgo(20)) }
]

let txSeq = 1
function tx(accountId: string, kind: 'debt' | 'payment', amount: number, ago: number, extra: Partial<AccountTx> = {}): AccountTx {
  const date = daysAgo(ago, 9 + Math.floor(rand() * 10), Math.floor(rand() * 60))
  return {
    id: `t${txSeq++}`,
    accountId,
    kind,
    amount: sar(amount),
    date: date.toISOString(),
    enteredAt: extra.enteredAt ?? date.toISOString(),
    ...extra
  }
}

export const transactions: AccountTx[] = [
  // a1 أبو فهد — regular customer near limit
  tx('a1', 'debt', 186.4, 21, { note: 'مقاضي الأسبوع' }),
  tx('a1', 'payment', 150, 14, { method: 'cash' }),
  tx('a1', 'debt', 224.1, 9),
  tx('a1', 'debt', 80, 3),
  // a2 محمد العتيبي — opening balance from the paper notebook, inactive for weeks
  tx('a2', 'debt', 420.5, 61),
  tx('a2', 'payment', 200, 46, { method: 'transfer', note: 'تحويل بنكي' }),
  // a3 مطعم الديرة — big account at its limit
  tx('a3', 'debt', 1460, 30, { ref: { type: 'invoice', number: '000311' } }),
  tx('a3', 'debt', 1185.75, 16, { ref: { type: 'invoice', number: '000402' } }),
  tx('a3', 'payment', 700, 10, { method: 'mada' }),
  tx('a3', 'debt', 1004.25, 2, { ref: { type: 'invoice', number: '000470' } }),
  // a4 سالم الحربي — paid more than owed (negative balance)
  tx('a4', 'debt', 75, 33),
  tx('a4', 'payment', 100, 31, { method: 'cash', note: 'دفع 100 وترك الباقي' }),
  // a5 أم خالد
  tx('a5', 'debt', 112.75, 5),
  // a6 الألبان — supplier we owe
  tx('a6', 'debt', 3240, 25, { ref: { type: 'purchase', number: 'P-0091' } }),
  tx('a6', 'payment', 3240, 18, { method: 'transfer' }),
  tx('a6', 'debt', 4820, 4, { ref: { type: 'purchase', number: 'P-0104' } }),
  // a7 المخبز
  tx('a7', 'debt', 410, 8, { ref: { type: 'purchase', number: 'P-0101' } }),
  tx('a7', 'debt', 200, 1, { ref: { type: 'purchase', number: 'P-0106' } }),
  // a8 التمور — opening balance + purchases
  tx('a8', 'debt', 1650, 40, { ref: { type: 'purchase', number: 'P-0087' } }),
  tx('a8', 'payment', 1000, 35, { method: 'transfer' }),
  // a9 / a10 مؤسسة الخليج — both supplier and customer, never netted
  tx('a9', 'debt', 1200, 12, { ref: { type: 'purchase', number: 'P-0099' } }),
  tx('a10', 'debt', 450, 7, { ref: { type: 'invoice', number: '000441' } }),
  // a11 Global Nuts (USD)
  tx('a11', 'debt', 1200, 26, { ref: { type: 'purchase', number: 'P-0094' } }),
  // a12 المياه — settled
  tx('a12', 'debt', 980, 50, { ref: { type: 'purchase', number: 'P-0083' } }),
  tx('a12', 'payment', 980, 44, { method: 'transfer' }),
  // a13 المندوب — backdated entry: business date 6 days ago, entered today
  tx('a13', 'debt', 150, 6, { enteredAt: new Date(now.getTime() - 3 * 3_600_000).toISOString(), note: 'عمولة توصيل' })
]

export const reminders: Reminder[] = [
  // becomes due a few seconds after the app opens, to show the reminder pop-up
  { id: 'r0', accountId: 'a7', at: new Date(now.getTime() + 25_000).toISOString(), note: 'الاتصال بمخبز الريّان لطلب خبز الغد' },
  { id: 'r4', accountId: 'a5', at: new Date(now.getTime() - 2 * 3_600_000).toISOString(), note: 'المرور على أم خالد لتحصيل المبلغ' },
  { id: 'r1', accountId: 'a1', at: (() => { const d = new Date(now); d.setHours(17, 0, 0, 0); return d.toISOString() })(), note: 'تذكير أبو فهد بالسداد' },
  { id: 'r2', accountId: 'a6', at: daysAgo(-1, 10).toISOString(), note: 'دفعة شركة الألبان' },
  { id: 'r3', accountId: 'a3', at: daysAgo(-3, 12).toISOString(), note: 'مطابقة كشف مطعم الديرة' }
]

/* ---------- shift ---------- */
const shiftOpen = (() => {
  const d = new Date(now)
  // the shop opens at 08:00; before that the shift from yesterday is still the open one
  if (d.getHours() < 8) d.setDate(d.getDate() - 1)
  d.setHours(8, 0, 0, 0)
  return d
})()

export const currentShift: Shift = {
  id: 's-today',
  userId: 'u1',
  openedAt: shiftOpen.toISOString(),
  openingFloat: sar(500),
  businessDate: shiftOpen.toISOString().slice(0, 10)
}

/** the previous business day was left open — the dashboard must warn about it */
export const unclosedShift: Shift = {
  id: 's-prev',
  userId: 'u2',
  openedAt: new Date(shiftOpen.getTime() - DAY).toISOString(),
  openingFloat: sar(500),
  businessDate: new Date(shiftOpen.getTime() - DAY).toISOString().slice(0, 10)
}

/* ---------- invoices ---------- */
const sellable = products.filter((p) => p.active)
function pickLine(): InvoiceLine {
  const p = sellable[Math.floor(rand() * sellable.length)]
  const u = p.units[rand() < 0.15 && p.units.length > 1 ? 1 : 0]
  const qty = u.saleType === 'weight' ? Math.round((0.25 + rand() * 1.8) * 1000) : pcs(1 + Math.floor(rand() * (u.price < 500 ? 4 : 2)))
  const gross = lineAmount(u.price, qty)
  const { net, tax } = splitGross(gross, p.taxRate)
  return { productId: p.id, name: p.name, unitName: u.name, saleType: u.saleType, qty, unitPrice: u.price, taxRate: p.taxRate, net, tax, gross, discount: 0 }
}

let invoiceSeq = 0
function makeInvoice(at: Date, allowCredit: boolean): Invoice {
  const lines = Array.from({ length: 1 + Math.floor(rand() * 5) }, pickLine)
  const net = lines.reduce((a, l) => a + l.net, 0)
  const tax = lines.reduce((a, l) => a + l.tax, 0)
  const total = net + tax
  const r = rand()
  const method: PaymentMethod = r < 0.47 ? 'cash' : r < 0.93 ? 'mada' : r < 0.975 || !allowCredit ? 'transfer' : 'credit'
  invoiceSeq++
  const tendered = method === 'cash' ? Math.ceil(total / 1000) * 1000 : undefined
  return {
    id: `inv${invoiceSeq}`,
    number: String(invoiceSeq).padStart(6, '0'),
    issuedAt: at.toISOString(),
    cashierId: rand() < 0.6 ? 'u2' : 'u1',
    customerAccountId: method === 'credit' ? (['a3', 'a5', 'a10'] as const)[Math.floor(rand() * 3)] : undefined,
    lines,
    net,
    tax,
    discount: 0,
    total,
    payments: [{ method, amount: total }],
    tendered,
    change: tendered !== undefined ? tendered - total : undefined,
    status: method === 'credit' ? 'credit' : 'paid'
  }
}

function buildInvoices(): Invoice[] {
  const list: Invoice[] = []
  for (let day = 13; day >= 0; day--) {
    const start = new Date(shiftOpen.getTime() - day * DAY)
    const end = day === 0 ? now : new Date(start.getTime() + 16 * 3_600_000)
    let t = start.getTime() + 6 * 60_000
    while (t < end.getTime()) {
      list.push(makeInvoice(new Date(t), day <= 2))
      t += (6 + rand() * 16) * 60_000
    }
  }
  return list
}

export const invoices: Invoice[] = buildInvoices()
export const nextInvoiceNumber = (): string => String(invoices.length + 1).padStart(6, '0')
