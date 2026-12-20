import type { BasisPoints, Halalas, Milli } from './money'

export type Lang = 'ar' | 'en'
export type Bilingual = { ar: string; en: string }
export type CurrencyCode = 'SAR' | 'USD' | 'AED' | 'EGP' | 'KWD' | 'BHD' | 'QAR' | 'OMR' | 'JOD' | 'EUR' | 'INR' | 'PKR'

/* ---------------- Organisation ---------------- */
export interface Organization {
  name: Bilingual
  vatNumber: string
  crNumber?: string
  phones: string[]
  address: Bilingual
  defaultCurrency: CurrencyCode
  taxRate: BasisPoints
  pricesIncludeTax: boolean
  closingTime: string // "02:00" — business day ends after midnight
  receiptFooter: Bilingual
}

/* ---------------- Products ---------------- */
export type SaleType = 'piece' | 'weight'

/**
 * A unit name the shop reuses across products (حبة، كرتون، كيلو، لتر …).
 * The owner can add new ones; each is either counted (sold in whole
 * pieces) or measured by weight/volume (sold in fractions, e.g. 0.750).
 */
export interface UnitDef {
  id: string
  name: Bilingual
  saleType: SaleType
  /** short symbol printed beside measured quantities: كجم، لتر، جم */
  symbol?: Bilingual
  builtIn?: boolean
}

export interface ProductUnit {
  id: string
  name: Bilingual // حبة / كرتون / كيلو
  saleType: SaleType
  /** which shop unit this is (for measured units, where the symbol comes from) */
  defId?: string
  symbol?: Bilingual
  /** base (inventory) units contained in one of this unit; null when unknown */
  factor: number | null
  barcode?: string
  /** selling price incl. VAT, per unit (or per kg for weight units) */
  price: Halalas
  /** lowest price a cashier may sell at, incl. VAT */
  minPrice: Halalas
  /** cost the shop pays per unit, incl. VAT */
  cost: Halalas
}

/** Created by each shop: a main category, or a sub-category when parentId is set. */
export interface Category {
  id: string
  name: Bilingual
  parentId?: string
}

export interface Product {
  id: string
  name: Bilingual
  /** the most specific category chosen: a sub-category, or a main category */
  categoryId: string
  /** short code for loose items typed at the counter */
  plu?: string
  taxRate: BasisPoints
  units: ProductUnit[] // units[0] is the inventory (base) unit
  /** stock in base units, milli; null when stock is not tracked */
  stock: Milli | null
  reorderAt?: Milli
  quick?: boolean
  active: boolean
  /**
   * cost follows purchases as a weighted average (each purchase moves it), or
   * stays exactly as typed when false; absent = true (owner, 2026-11-04)
   */
  avgCost?: boolean
  /** how the owner typed the prices: including VAT (shelf price) or before VAT */
  priceEntry?: 'inclusive' | 'exclusive'
  note?: string
  /** the nearest expiry date on the shelf, 'YYYY-MM-DD'; absent = the product has none (owner, 2026-11-28) */
  expiresOn?: string
  /** warn this many days before the expiry date: 30 (default), 60, 75 or 90 */
  expiryWarnDays?: number
  createdAt?: string
  updatedAt?: string
}

/* ---------------- Contacts & Tijarty accounts ---------------- */
export type ContactKind = 'individual' | 'company' | 'supplier' | 'customer' | 'rep' | 'organization'
export interface Contact {
  id: string
  name: string
  kind: ContactKind
  phone?: string
  email?: string
  vatNumber?: string
  categoryId: string
  note?: string
}

/** creditor = we buy on credit (we owe them); debtor = we sell on credit (they owe us) */
export type AccountType = 'creditor' | 'debtor'
export interface Account {
  id: string
  contactId: string
  type: AccountType
  currency: CurrencyCode
  creditLimit?: Halalas
  openingBalance?: { amount: Halalas; date: string }
  createdAt: string
  /** set when the owner deletes the account; kept for history and the audit log */
  deletedAt?: string
}

export type TxKind = 'debt' | 'payment'
export type PaymentMethod = 'cash' | 'mada' | 'transfer' | 'credit'
export interface AccountTx {
  id: string
  accountId: string
  kind: TxKind
  amount: Halalas
  /** business date chosen by the user (may be in the past, never the future) */
  date: string
  /** real moment of entry, kept separately */
  enteredAt: string
  method?: Exclude<PaymentMethod, 'credit'>
  note?: string
  ref?: { type: 'invoice' | 'purchase' | 'purchase-return' | 'salary' | 'expense' | 'credit-note' | 'voucher'; number: string }
}

export interface Reminder {
  id: string
  accountId: string
  at: string
  note: string
  done?: boolean
}

/* ---------------- Sales ---------------- */
export interface InvoiceLine {
  productId: string
  name: Bilingual
  unitName: Bilingual
  saleType: SaleType
  qty: Milli
  unitPrice: Halalas // incl. VAT
  taxRate: BasisPoints
  net: Halalas
  tax: Halalas
  gross: Halalas
  discount: Halalas
  unitId?: string
  /** symbol for measured quantities (كجم، لتر); kilo when absent */
  symbol?: Bilingual
  /** printed under the item on the receipt, only when written */
  note?: string
}

export interface InvoicePayment {
  method: PaymentMethod
  amount: Halalas
}

export type InvoiceStatus = 'paid' | 'partial' | 'credit' | 'returned' | 'partially-returned' | 'cancelled' | 'replaced'
export interface Invoice {
  id: string
  number: string
  issuedAt: string
  cashierId: string
  customerAccountId?: string
  lines: InvoiceLine[]
  net: Halalas
  tax: Halalas
  discount: Halalas
  total: Halalas
  payments: InvoicePayment[]
  tendered?: Halalas
  change?: Halalas
  status: InvoiceStatus
  /** an edited invoice is issued as a new invoice that replaces the original */
  replaces?: { id: string; number: string }
  replacedBy?: { id: string; number: string }
  /** reason recorded for an edit or a cancellation */
  reason?: string
  /** how many copies were reprinted (reprints never create a movement) */
  reprints?: number
}

/**
 * Every reversal is a credit note (إشعار دائن) that points at its invoice:
 * returns, cancellations, and the reversal half of an edit. The original
 * invoice is never altered or deleted.
 */
export type CreditNoteKind = 'return' | 'cancel' | 'replace'
export interface CreditNoteLine {
  index: number // line index in the original invoice
  qty: Milli
  gross: Halalas
  net: Halalas
  tax: Halalas
  restock: 'sellable' | 'damaged' | 'none'
}
export interface CreditNote {
  id: string
  number: string
  kind: CreditNoteKind
  invoiceId: string
  invoiceNumber: string
  at: string
  userId: string
  reason: string
  lines: CreditNoteLine[]
  net: Halalas
  tax: Halalas
  total: Halalas
  refund: InvoicePayment[]
}

/* ---------------- People & shifts ---------------- */
export type Role = 'owner' | 'cashier' | 'inventory'
export interface User {
  id: string
  name: string
  role: Role
  employeeId?: string
}

/**
 * Money that moved during a shift for things other than sales, taken from the
 * records when the day is closed. What was paid out of the drawer or handed
 * back to customers is added back to what was entered (the receipts stand in
 * for the money); debt payments received are taken off, as they are not sales.
 */
export interface ClosingAdjust {
  /** expenses paid in cash */
  expenses: Halalas
  /** paid to suppliers in cash: cash purchases and payments on their accounts */
  suppliers: Halalas
  /** salaries paid in cash */
  payroll: Halalas
  /** refunds handed back by cash, card or transfer */
  refunds: Halalas
  /** customers' debt payments received by cash, card or transfer */
  collections: Halalas
}

/** a documented change to a closed day, made later by someone allowed to; the original close is never overwritten */
export interface ClosingCorrection {
  id: string
  at: string
  by: string
  reason: string
  /** declared amounts after the correction */
  counted: Record<'cash' | 'mada' | 'transfer', Halalas>
  total: Halalas
  /** total + the closing's adjustments − total sales */
  difference: Halalas
}

export interface Shift {
  id: string
  userId: string
  openedAt: string
  openingFloat: Halalas
  closedAt?: string
  /** set when the next shift opened: no money comes into it any more, and it still waits for its closing */
  endedAt?: string
  businessDate: string
  /** filled when the shift is closed */
  closing?: {
    /** total sales by cash, card and transfer: what the closing is checked against */
    expected: Halalas
    /** total the cashier entered: drawer cash without the opening float, card total, transfer total */
    counted: Halalas
    /** drawer movements that are not sales; applied once amounts were entered */
    adjust?: ClosingAdjust
    /** counted + adjustments − expected: negative is a shortage */
    difference: Halalas
    note?: string
    closedBy: string
    /** sales and declared amounts for each way money came in */
    methods?: Record<'cash' | 'mada' | 'transfer', { expected: Halalas; counted: Halalas }>
    /** corrections made after closing, oldest first; the fields above stay as they were closed */
    corrections?: ClosingCorrection[]
  }
}

export interface Employee {
  id: string
  name: string
  phone?: string
  jobTitle?: string
  /** national ID or iqama number */
  idNumber?: string
  salary: Halalas
  frequency: 'monthly'
  /** hiring date */
  startDate: string
  /** date of the first salary; it recurs on the same day every month */
  firstPayDate: string
  status: 'active' | 'suspended' | 'archived'
  /** unpaid leave: no salary is recorded for pay days inside a pause */
  pauses?: { from: string; to?: string; reason?: string }[]
  userId?: string
  note?: string
}

/**
 * The salary ledger: each completed month accrues one salary (owed to the
 * employee, never twice for the same month); payments, advances and
 * deductions bring it down; a bonus adds to it.
 */
export type PayrollKind = 'accrual' | 'bonus' | 'payment' | 'advance' | 'deduction'
export interface PayrollEntry {
  id: string
  employeeId: string
  kind: PayrollKind
  amount: Halalas
  /** salary month "YYYY-MM" for accruals and the payments against them */
  period?: string
  date: string
  enteredAt: string
  method?: 'cash' | 'transfer'
  note?: string
}

/**
 * A shop expense. Paid from the drawer, it lowers the cash expected at
 * closing; on credit, it becomes one debt in a creditor account.
 */
export interface Expense {
  id: string
  number: string
  categoryId: string
  amount: Halalas
  method: PaymentMethod
  /** creditor account charged when the expense is on credit */
  accountId?: string
  date: string
  enteredAt: string
  userId: string
  note?: string
}

/* ---------------- Purchases ---------------- */
export interface PurchaseLine {
  productId: string
  unitId: string
  name: Bilingual
  unitName: Bilingual
  saleType: SaleType
  qty: Milli
  /** cost per unit, incl. VAT */
  cost: Halalas
  taxRate: BasisPoints
  net: Halalas
  tax: Halalas
  gross: Halalas
  /** base (stock) units received; null when the unit's content is unknown */
  stockQty: Milli | null
}

export type PurchasePayMethod = Exclude<PaymentMethod, 'credit'>

/**
 * A supplier invoice received into stock. Only the unpaid part becomes a debt
 * in the supplier's creditor account (one transaction, linked by number);
 * what was paid on the spot never touches the balance.
 */
export interface Purchase {
  id: string
  number: string
  supplierAccountId: string
  /** the supplier's own invoice number */
  supplierRef?: string
  date: string
  enteredAt: string
  currency: CurrencyCode
  lines: PurchaseLine[]
  net: Halalas
  tax: Halalas
  total: Halalas
  paid: { method: PurchasePayMethod; amount: Halalas }[]
  credit: Halalas
  status: 'received' | 'cancelled'
  userId: string
  note?: string
  cancelReason?: string
  /** when it was cancelled: the moment its stock went back out */
  cancelledAt?: string
}

/* ---------------- Vouchers ---------------- */
export type VoucherKind = 'payment' | 'receipt'
export interface VoucherLine {
  accountId: string
  amount: Halalas
  note?: string
}
/**
 * «سند صرف» pays several suppliers (creditor accounts) in one go; «سند قبض»
 * takes money from several customers (debtor accounts). Every line is one
 * payment entry on its account, linked by the voucher's number, and the
 * voucher is fully paid by definition: cash, card or transfer in any mix.
 */
export interface Voucher {
  id: string
  number: string
  kind: VoucherKind
  date: string
  enteredAt: string
  currency: CurrencyCode
  total: Halalas
  lines: VoucherLine[]
  paid: { method: PurchasePayMethod; amount: Halalas }[]
  status: 'posted' | 'cancelled'
  userId: string
  note?: string
  cancelReason?: string
  cancelledAt?: string
}

/* ---------------- Stock adjustments ---------------- */
export type StockMoveKind = 'count' | 'damaged' | 'expired' | 'other'
export interface StockMove {
  id: string
  productId: string
  at: string
  kind: StockMoveKind
  /** signed, in base units */
  qty: Milli
  reason: string
  userId: string
}

/**
 * Goods sent back to a supplier. Stock goes down and the return's value is
 * deducted from the supplier's balance (one transaction, linked by number).
 */
export interface PurchaseReturn {
  id: string
  number: string
  supplierAccountId: string
  purchaseId?: string
  purchaseNumber?: string
  date: string
  enteredAt: string
  currency: CurrencyCode
  lines: PurchaseLine[]
  net: Halalas
  tax: Halalas
  total: Halalas
  reason: string
  userId: string
}
