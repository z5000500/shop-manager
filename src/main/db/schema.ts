/**
 * The shop's database, one encrypted SQLite file on this computer
 * (docs/BACKEND_PLAN.md §5). Rules every table follows:
 *  - money is integer halalas, quantities integer milli-units, tax rates basis points;
 *  - ids are UUIDs (time-ordered), so more devices or the Tijarty phone app can join later;
 *  - instants are ISO-8601 UTC text, business days are "YYYY-MM-DD";
 *  - nothing financial is ever deleted: documents are reversed by other documents,
 *    accounts and transactions are only marked deleted, and the audit log is append-only
 *    (enforced by triggers in the protect migration).
 * Changing this file needs a new migration: `npm run db:generate`.
 */
import { sql } from 'drizzle-orm'
import { blob, check, index, integer, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core'

const bool = (name: string) => integer(name, { mode: 'boolean' })
const id = () => text('id').primaryKey()
const at = (name = 'created_at') => text(name).notNull()

export const PAY_METHODS = ['cash', 'mada', 'transfer'] as const
export const SALE_METHODS = ['cash', 'mada', 'transfer', 'credit'] as const
export const ROLES = ['owner', 'cashier', 'inventory'] as const
export const SALE_TYPES = ['piece', 'weight'] as const
export const CONTACT_KINDS = ['individual', 'company', 'supplier', 'customer', 'rep', 'organization'] as const
export const INVOICE_STATUSES = ['paid', 'partial', 'credit', 'returned', 'partially-returned', 'cancelled', 'replaced'] as const
/** «unit»: the base unit changed and the quantity on hand was converted (services/catalog.ts rebaseProduct) */
export const STOCK_KINDS = ['opening', 'sale', 'return', 'replace', 'purchase', 'purchase-cancel', 'purchase-return', 'count', 'damaged', 'expired', 'other', 'unit'] as const
export const TX_REFS = ['invoice', 'purchase', 'purchase-return', 'salary', 'expense', 'credit-note', 'voucher'] as const
export const VOUCHER_KINDS = ['payment', 'receipt'] as const
export const PAYROLL_KINDS = ['accrual', 'bonus', 'payment', 'advance', 'deduction'] as const

/* ------------------------------ system ------------------------------ */

/** facts about this database: when it was created, this device's id */
export const meta = sqliteTable('meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull()
})

/** gapless numbers, reserved inside the same transaction that saves the document */
export const sequences = sqliteTable('sequences', {
  name: text('name').primaryKey(),
  next: integer('next').notNull()
})

/** one row per finished operation key: pressing «إتمام البيع» twice never saves two invoices */
export const operations = sqliteTable('operations', {
  key: text('key').primaryKey(),
  kind: text('kind').notNull(),
  resultId: text('result_id'),
  at: at('at')
})

/** append-only: every sensitive change, who, when, before and after */
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: id(),
    at: at('at'),
    userId: text('user_id'),
    action: text('action').notNull(),
    target: text('target'),
    detail: text('detail'),
    before: text('before'),
    after: text('after')
  },
  (t) => [index('audit_at').on(t.at), index('audit_target').on(t.target)]
)

/** notifications are worked out from the data; only their read / snoozed state is kept */
export const noticeState = sqliteTable('notice_state', {
  key: text('key').primaryKey(),
  state: text('state', { enum: ['read', 'snoozed', 'dismissed'] }).notNull(),
  until: text('until'),
  updatedAt: at('updated_at')
})

export const backups = sqliteTable('backups', {
  id: id(),
  at: at('at'),
  kind: text('kind', { enum: ['daily', 'manual', 'before-delete', 'before-upgrade', 'before-restore'] }).notNull(),
  path: text('path').notNull(),
  size: integer('size').notNull(),
  schemaVersion: integer('schema_version').notNull(),
  ok: bool('ok').notNull()
})

/* ------------------------- shop and settings ------------------------- */

/** the shop itself: always one row, id 1 */
export const organization = sqliteTable(
  'organization',
  {
    id: integer('id').primaryKey(),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    vatNumber: text('vat_number').notNull(),
    crNumber: text('cr_number'),
    phones: text('phones', { mode: 'json' }).$type<string[]>().notNull(),
    addressAr: text('address_ar').notNull(),
    addressEn: text('address_en').notNull(),
    currency: text('currency').notNull(),
    taxRate: integer('tax_rate').notNull(),
    pricesIncludeTax: bool('prices_include_tax').notNull(),
    /** "HH:MM": sales after midnight count for the previous day until this time */
    closingTime: text('closing_time').notNull(),
    /** small image as a data URL (under 200 KB) */
    logo: text('logo'),
    updatedAt: at('updated_at'),
    updatedBy: text('updated_by')
  },
  (t) => [check('organization_single_row', sql`${t.id} = 1`)]
)

/** receipt design, label design, policies: one JSON value per key */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
  updatedAt: at('updated_at'),
  updatedBy: text('updated_by')
})

export const users = sqliteTable(
  'users',
  {
    id: id(),
    name: text('name').notNull(),
    username: text('username'),
    role: text('role', { enum: ROLES }).notNull(),
    /** one-way hashes; set from the owner's section in Settings (phase 6) */
    passwordHash: text('password_hash'),
    pinHash: text('pin_hash'),
    active: bool('active').notNull(),
    createdAt: at(),
    createdBy: text('created_by'),
    updatedAt: text('updated_at')
  },
  (t) => [uniqueIndex('users_username').on(t.username)]
)

/* ------------------------ products and stock ------------------------ */

/** made by each shop: a main category, or a sub-category when parent_id is set */
export const categories = sqliteTable(
  'categories',
  {
    id: id(),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    parentId: text('parent_id').references((): AnySQLiteColumn => categories.id),
    createdAt: at(),
    createdBy: text('created_by')
  },
  (t) => [index('categories_parent').on(t.parentId)]
)

/** unit names the shop reuses (حبة، كرتون، كيلو …), counted or measured */
export const unitDefs = sqliteTable('unit_defs', {
  id: id(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  saleType: text('sale_type', { enum: SALE_TYPES }).notNull(),
  symbolAr: text('symbol_ar'),
  symbolEn: text('symbol_en'),
  builtIn: bool('built_in').notNull(),
  createdAt: at()
})

export const products = sqliteTable(
  'products',
  {
    id: id(),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    /** both names normalised (no harakat, one form of hamza), for search */
    search: text('search').notNull(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id),
    plu: text('plu'),
    taxRate: integer('tax_rate').notNull(),
    /** in base units (milli); null = stock not tracked. A cache of stock_moves, kept in the same transaction */
    stock: integer('stock'),
    reorderAt: integer('reorder_at'),
    quick: bool('quick').notNull(),
    active: bool('active').notNull(),
    /** cost follows purchases as a weighted average; false = stays as typed (owner, 2026-11-04) */
    avgCost: bool('avg_cost').notNull(),
    priceEntry: text('price_entry', { enum: ['inclusive', 'exclusive'] }).notNull(),
    note: text('note'),
    /** the nearest expiry date on the shelf, 'YYYY-MM-DD'; null = none (migration 0004, owner 2026-11-28) */
    expiresOn: text('expires_on'),
    /** warn this many days before the expiry date: 30, 60, 75 or 90 */
    expiryWarnDays: integer('expiry_warn_days').notNull().default(30),
    createdAt: at(),
    createdBy: text('created_by'),
    updatedAt: at('updated_at'),
    updatedBy: text('updated_by')
  },
  (t) => [index('products_category').on(t.categoryId), uniqueIndex('products_plu').on(t.plu)]
)

export const productUnits = sqliteTable(
  'product_units',
  {
    id: id(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    /** 0 = the base (stock) unit */
    position: integer('position').notNull(),
    defId: text('def_id').references(() => unitDefs.id),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    saleType: text('sale_type', { enum: SALE_TYPES }).notNull(),
    symbolAr: text('symbol_ar'),
    symbolEn: text('symbol_en'),
    /** base milli-units in one of this unit (1000 for the base unit); null = not known, never invented */
    factor: integer('factor'),
    barcode: text('barcode'),
    /** incl. VAT, per unit (per kg for weighed units) */
    price: integer('price').notNull(),
    minPrice: integer('min_price').notNull(),
    /** what the shop pays per unit, incl. VAT */
    cost: integer('cost').notNull(),
    /** a unit taken off a product stays for the invoices that used it */
    removedAt: text('removed_at')
  },
  (t) => [
    index('units_product').on(t.productId, t.position),
    uniqueIndex('units_barcode').on(t.barcode).where(sql`${t.barcode} is not null and ${t.removedAt} is null`)
  ]
)

export const priceChanges = sqliteTable(
  'price_changes',
  {
    id: id(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    unitId: text('unit_id')
      .notNull()
      .references(() => productUnits.id),
    field: text('field', { enum: ['price', 'min_price', 'cost'] }).notNull(),
    oldValue: integer('old_value'),
    newValue: integer('new_value').notNull(),
    source: text('source', { enum: ['edit', 'purchase', 'purchase-cancel'] }).notNull(),
    sourceId: text('source_id'),
    at: at('at'),
    userId: text('user_id')
  },
  (t) => [index('price_changes_product').on(t.productId, t.at)]
)

/** every stock change, in base units; the quantity is never edited directly */
export const stockMoves = sqliteTable(
  'stock_moves',
  {
    id: id(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    /** signed, milli base units */
    qty: integer('qty').notNull(),
    kind: text('kind', { enum: STOCK_KINDS }).notNull(),
    refType: text('ref_type'),
    refId: text('ref_id'),
    reason: text('reason'),
    /** cost of one base unit at that moment, incl. VAT */
    unitCost: integer('unit_cost'),
    at: at('at'),
    userId: text('user_id'),
    shiftId: text('shift_id')
  },
  (t) => [index('stock_moves_product').on(t.productId, t.at), index('stock_moves_ref').on(t.refType, t.refId)]
)

/* ------------------- contacts and accounts (Tijarty) ------------------- */

export const accountCategories = sqliteTable('account_categories', {
  id: id(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  builtIn: bool('built_in').notNull(),
  createdAt: at()
})

export const contacts = sqliteTable(
  'contacts',
  {
    id: id(),
    name: text('name').notNull(),
    search: text('search').notNull(),
    kind: text('kind', { enum: CONTACT_KINDS }).notNull(),
    phone: text('phone'),
    email: text('email'),
    vatNumber: text('vat_number'),
    categoryId: text('category_id')
      .notNull()
      .references(() => accountCategories.id),
    note: text('note'),
    createdAt: at(),
    createdBy: text('created_by'),
    updatedAt: text('updated_at')
  },
  (t) => [index('contacts_phone').on(t.phone)]
)

/** creditor = we owe them; debtor = they owe us. One contact may have both, never netted */
export const accounts = sqliteTable(
  'accounts',
  {
    id: id(),
    contactId: text('contact_id')
      .notNull()
      .references(() => contacts.id),
    type: text('type', { enum: ['creditor', 'debtor'] }).notNull(),
    currency: text('currency').notNull(),
    creditLimit: integer('credit_limit'),
    openingAmount: integer('opening_amount'),
    openingDate: text('opening_date'),
    /** opening + debts − payments: a cache of account_tx, kept in the same transaction */
    balance: integer('balance').notNull(),
    createdAt: at(),
    createdBy: text('created_by'),
    deletedAt: text('deleted_at'),
    deletedBy: text('deleted_by')
  },
  (t) => [index('accounts_contact').on(t.contactId)]
)

export const accountTx = sqliteTable(
  'account_tx',
  {
    id: id(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
    kind: text('kind', { enum: ['debt', 'payment'] }).notNull(),
    amount: integer('amount').notNull(),
    /** business date chosen by the user (never in the future) */
    date: text('date').notNull(),
    /** real moment of entry */
    enteredAt: at('entered_at'),
    method: text('method', { enum: PAY_METHODS }),
    note: text('note'),
    refType: text('ref_type', { enum: TX_REFS }),
    refId: text('ref_id'),
    refNumber: text('ref_number'),
    shiftId: text('shift_id'),
    userId: text('user_id'),
    deletedAt: text('deleted_at'),
    deletedBy: text('deleted_by')
  },
  (t) => [index('tx_account').on(t.accountId, t.date), index('tx_ref').on(t.refType, t.refId), index('tx_shift').on(t.shiftId), check('tx_amount_positive', sql`${t.amount} > 0`)]
)

export const reminders = sqliteTable(
  'reminders',
  {
    id: id(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
    at: text('at').notNull(),
    note: text('note').notNull(),
    done: bool('done').notNull(),
    doneAt: text('done_at'),
    createdAt: at(),
    createdBy: text('created_by')
  },
  (t) => [index('reminders_at').on(t.at)]
)

/* ------------------------- shifts and closing ------------------------- */

export const shifts = sqliteTable(
  'shifts',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    openedAt: at('opened_at'),
    openingFloat: integer('opening_float').notNull(),
    businessDate: text('business_date').notNull(),
    /** set when the next shift opens: money moves to the new shift from then on */
    endedAt: text('ended_at'),
    closedAt: text('closed_at'),
    closedBy: text('closed_by')
  },
  (t) => [index('shifts_opened').on(t.openedAt), index('shifts_business_date').on(t.businessDate)]
)

/** the closing as it was done; later changes are closing_corrections, never an edit of this row */
export const shiftClosings = sqliteTable('shift_closings', {
  shiftId: text('shift_id')
    .primaryKey()
    .references(() => shifts.id),
  /** total sales by cash, card and transfer: what the closing is checked against */
  salesTotal: integer('sales_total').notNull(),
  /** drawer cash without the opening float + card total + transfer total, as typed */
  entered: integer('entered').notNull(),
  /** the adjustment lines below were applied (amounts were typed) */
  adjusted: bool('adjusted').notNull(),
  adjExpenses: integer('adj_expenses').notNull(),
  adjSuppliers: integer('adj_suppliers').notNull(),
  adjPayroll: integer('adj_payroll').notNull(),
  adjRefunds: integer('adj_refunds').notNull(),
  adjCollections: integer('adj_collections').notNull(),
  /** entered + adjustments − total sales */
  difference: integer('difference').notNull(),
  note: text('note'),
  cashSales: integer('cash_sales').notNull(),
  madaSales: integer('mada_sales').notNull(),
  transferSales: integer('transfer_sales').notNull(),
  cashEntered: integer('cash_entered').notNull(),
  madaEntered: integer('mada_entered').notNull(),
  transferEntered: integer('transfer_entered').notNull(),
  closedAt: at('closed_at'),
  closedBy: text('closed_by').notNull()
})

export const closingCorrections = sqliteTable(
  'closing_corrections',
  {
    id: id(),
    shiftId: text('shift_id')
      .notNull()
      .references(() => shiftClosings.shiftId),
    at: at('at'),
    by: text('by').notNull(),
    reason: text('reason').notNull(),
    cash: integer('cash').notNull(),
    mada: integer('mada').notNull(),
    transfer: integer('transfer').notNull(),
    total: integer('total').notNull(),
    difference: integer('difference').notNull()
  },
  (t) => [index('corrections_shift').on(t.shiftId, t.at)]
)

/* ------------------------------- sales ------------------------------- */

export const invoices = sqliteTable(
  'invoices',
  {
    id: id(),
    number: text('number').notNull(),
    /** ZATCA: a UUID per document and one unbroken counter over invoices and credit notes */
    uuid: text('uuid').notNull(),
    counter: integer('counter').notNull(),
    issuedAt: at('issued_at'),
    businessDate: text('business_date').notNull(),
    shiftId: text('shift_id').references(() => shifts.id),
    cashierId: text('cashier_id')
      .notNull()
      .references(() => users.id),
    customerAccountId: text('customer_account_id').references(() => accounts.id),
    net: integer('net').notNull(),
    tax: integer('tax').notNull(),
    discount: integer('discount').notNull(),
    total: integer('total').notNull(),
    tendered: integer('tendered'),
    change: integer('change'),
    status: text('status', { enum: INVOICE_STATUSES }).notNull(),
    replacesId: text('replaces_id').references((): AnySQLiteColumn => invoices.id),
    replacedById: text('replaced_by_id'),
    reason: text('reason'),
    reprints: integer('reprints').notNull().default(0),
    /** ZATCA phase 2 (later update): this document's hash and the previous one's */
    hash: text('hash'),
    prevHash: text('prev_hash')
  },
  (t) => [
    uniqueIndex('invoices_number').on(t.number),
    uniqueIndex('invoices_uuid').on(t.uuid),
    uniqueIndex('invoices_counter').on(t.counter),
    index('invoices_issued').on(t.issuedAt),
    index('invoices_business_date').on(t.businessDate),
    index('invoices_shift').on(t.shiftId),
    index('invoices_customer').on(t.customerAccountId)
  ]
)

/** names, prices and VAT exactly as they were at the moment of sale */
export const invoiceLines = sqliteTable(
  'invoice_lines',
  {
    id: id(),
    invoiceId: text('invoice_id')
      .notNull()
      .references(() => invoices.id),
    position: integer('position').notNull(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    unitId: text('unit_id').references(() => productUnits.id),
    nameAr: text('name_ar').notNull(),
    nameEn: text('name_en').notNull(),
    unitNameAr: text('unit_name_ar').notNull(),
    unitNameEn: text('unit_name_en').notNull(),
    saleType: text('sale_type', { enum: SALE_TYPES }).notNull(),
    symbolAr: text('symbol_ar'),
    symbolEn: text('symbol_en'),
    qty: integer('qty').notNull(),
    unitPrice: integer('unit_price').notNull(),
    taxRate: integer('tax_rate').notNull(),
    net: integer('net').notNull(),
    tax: integer('tax').notNull(),
    gross: integer('gross').notNull(),
    discount: integer('discount').notNull(),
    note: text('note'),
    /** cost of one sold unit at that moment, incl. VAT (for profit) */
    unitCost: integer('unit_cost')
  },
  (t) => [uniqueIndex('invoice_lines_pos').on(t.invoiceId, t.position), index('invoice_lines_product').on(t.productId)]
)

export const invoicePayments = sqliteTable(
  'invoice_payments',
  {
    id: id(),
    invoiceId: text('invoice_id')
      .notNull()
      .references(() => invoices.id),
    method: text('method', { enum: SALE_METHODS }).notNull(),
    amount: integer('amount').notNull()
  },
  (t) => [index('invoice_payments_invoice').on(t.invoiceId)]
)

/** returns, cancellations and the reversal half of an edit: the original invoice is never touched */
export const creditNotes = sqliteTable(
  'credit_notes',
  {
    id: id(),
    number: text('number').notNull(),
    uuid: text('uuid').notNull(),
    counter: integer('counter').notNull(),
    kind: text('kind', { enum: ['return', 'cancel', 'replace'] }).notNull(),
    invoiceId: text('invoice_id')
      .notNull()
      .references(() => invoices.id),
    at: at('at'),
    businessDate: text('business_date').notNull(),
    shiftId: text('shift_id').references(() => shifts.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    net: integer('net').notNull(),
    tax: integer('tax').notNull(),
    total: integer('total').notNull(),
    hash: text('hash'),
    prevHash: text('prev_hash')
  },
  (t) => [uniqueIndex('credit_notes_number').on(t.number), uniqueIndex('credit_notes_counter').on(t.counter), index('credit_notes_invoice').on(t.invoiceId), index('credit_notes_shift').on(t.shiftId)]
)

export const creditNoteLines = sqliteTable(
  'credit_note_lines',
  {
    id: id(),
    creditNoteId: text('credit_note_id')
      .notNull()
      .references(() => creditNotes.id),
    /** position of the line in the original invoice */
    lineIndex: integer('line_index').notNull(),
    qty: integer('qty').notNull(),
    gross: integer('gross').notNull(),
    net: integer('net').notNull(),
    tax: integer('tax').notNull(),
    restock: text('restock', { enum: ['sellable', 'damaged', 'none'] }).notNull()
  },
  (t) => [index('credit_note_lines_note').on(t.creditNoteId)]
)

export const creditNoteRefunds = sqliteTable(
  'credit_note_refunds',
  {
    id: id(),
    creditNoteId: text('credit_note_id')
      .notNull()
      .references(() => creditNotes.id),
    method: text('method', { enum: SALE_METHODS }).notNull(),
    amount: integer('amount').notNull()
  },
  (t) => [index('credit_note_refunds_note').on(t.creditNoteId)]
)

/* ----------------------------- purchases ----------------------------- */

const lineColumns = () => ({
  position: integer('position').notNull(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  unitId: text('unit_id')
    .notNull()
    .references(() => productUnits.id),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  unitNameAr: text('unit_name_ar').notNull(),
  unitNameEn: text('unit_name_en').notNull(),
  saleType: text('sale_type', { enum: SALE_TYPES }).notNull(),
  qty: integer('qty').notNull(),
  /** per unit, incl. VAT */
  cost: integer('cost').notNull(),
  taxRate: integer('tax_rate').notNull(),
  net: integer('net').notNull(),
  tax: integer('tax').notNull(),
  gross: integer('gross').notNull(),
  /** base (stock) units moved; null when the unit's content is unknown */
  stockQty: integer('stock_qty')
})

/** a supplier invoice received into stock; only its unpaid part becomes a debt on the supplier's account */
export const purchases = sqliteTable(
  'purchases',
  {
    id: id(),
    number: text('number').notNull(),
    supplierAccountId: text('supplier_account_id')
      .notNull()
      .references(() => accounts.id),
    /** the supplier's own invoice number */
    supplierRef: text('supplier_ref'),
    date: text('date').notNull(),
    enteredAt: at('entered_at'),
    currency: text('currency').notNull(),
    net: integer('net').notNull(),
    tax: integer('tax').notNull(),
    total: integer('total').notNull(),
    credit: integer('credit').notNull(),
    status: text('status', { enum: ['received', 'cancelled'] }).notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    shiftId: text('shift_id').references(() => shifts.id),
    note: text('note'),
    cancelReason: text('cancel_reason'),
    cancelledAt: text('cancelled_at'),
    cancelledBy: text('cancelled_by')
  },
  (t) => [uniqueIndex('purchases_number').on(t.number), index('purchases_supplier').on(t.supplierAccountId), index('purchases_date').on(t.date)]
)

export const purchaseLines = sqliteTable(
  'purchase_lines',
  {
    id: id(),
    purchaseId: text('purchase_id')
      .notNull()
      .references(() => purchases.id),
    ...lineColumns()
  },
  (t) => [index('purchase_lines_purchase').on(t.purchaseId), index('purchase_lines_product').on(t.productId)]
)

export const purchasePayments = sqliteTable(
  'purchase_payments',
  {
    id: id(),
    purchaseId: text('purchase_id')
      .notNull()
      .references(() => purchases.id),
    method: text('method', { enum: PAY_METHODS }).notNull(),
    amount: integer('amount').notNull()
  },
  (t) => [index('purchase_payments_purchase').on(t.purchaseId)]
)

/** goods sent back: stock goes down and the whole value comes off the supplier's balance */
export const purchaseReturns = sqliteTable(
  'purchase_returns',
  {
    id: id(),
    number: text('number').notNull(),
    supplierAccountId: text('supplier_account_id')
      .notNull()
      .references(() => accounts.id),
    purchaseId: text('purchase_id').references(() => purchases.id),
    date: text('date').notNull(),
    enteredAt: at('entered_at'),
    currency: text('currency').notNull(),
    net: integer('net').notNull(),
    tax: integer('tax').notNull(),
    total: integer('total').notNull(),
    reason: text('reason').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    shiftId: text('shift_id').references(() => shifts.id)
  },
  (t) => [uniqueIndex('purchase_returns_number').on(t.number), index('purchase_returns_supplier').on(t.supplierAccountId)]
)

export const purchaseReturnLines = sqliteTable(
  'purchase_return_lines',
  {
    id: id(),
    returnId: text('return_id')
      .notNull()
      .references(() => purchaseReturns.id),
    ...lineColumns()
  },
  (t) => [index('purchase_return_lines_return').on(t.returnId)]
)

/* ------------------------ expenses and payroll ------------------------ */

export const expenseCategories = sqliteTable('expense_categories', {
  id: id(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  createdAt: at(),
  createdBy: text('created_by')
})

/** paid from the drawer it shows in the closing; on credit it is one debt on a creditor account */
export const expenses = sqliteTable(
  'expenses',
  {
    id: id(),
    number: text('number').notNull(),
    categoryId: text('category_id')
      .notNull()
      .references(() => expenseCategories.id),
    amount: integer('amount').notNull(),
    method: text('method', { enum: SALE_METHODS }).notNull(),
    accountId: text('account_id').references(() => accounts.id),
    date: text('date').notNull(),
    enteredAt: at('entered_at'),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    shiftId: text('shift_id').references(() => shifts.id),
    note: text('note')
  },
  (t) => [uniqueIndex('expenses_number').on(t.number), index('expenses_date').on(t.date), index('expenses_shift').on(t.shiftId), check('expense_amount_positive', sql`${t.amount} > 0`)]
)

export const employees = sqliteTable('employees', {
  id: id(),
  name: text('name').notNull(),
  phone: text('phone'),
  jobTitle: text('job_title'),
  /** national ID or iqama */
  idNumber: text('id_number'),
  salary: integer('salary').notNull(),
  frequency: text('frequency', { enum: ['monthly'] }).notNull(),
  startDate: text('start_date').notNull(),
  /** first salary day; it recurs on the same day every month */
  firstPayDate: text('first_pay_date').notNull(),
  status: text('status', { enum: ['active', 'suspended', 'archived'] }).notNull(),
  userId: text('user_id').references(() => users.id),
  note: text('note'),
  createdAt: at(),
  createdBy: text('created_by'),
  updatedAt: text('updated_at')
})

/** unpaid leave: no salary is recorded for a pay day inside a pause */
export const employeePauses = sqliteTable(
  'employee_pauses',
  {
    id: id(),
    employeeId: text('employee_id')
      .notNull()
      .references(() => employees.id),
    from: text('from').notNull(),
    to: text('to'),
    reason: text('reason')
  },
  (t) => [index('pauses_employee').on(t.employeeId)]
)

/** salary (owed, recorded once a month), bonus, payment, advance, deduction */
export const payrollEntries = sqliteTable(
  'payroll_entries',
  {
    id: id(),
    employeeId: text('employee_id')
      .notNull()
      .references(() => employees.id),
    kind: text('kind', { enum: PAYROLL_KINDS }).notNull(),
    amount: integer('amount').notNull(),
    /** salary month "YYYY-MM" */
    period: text('period'),
    date: text('date').notNull(),
    enteredAt: at('entered_at'),
    method: text('method', { enum: ['cash', 'transfer'] }),
    note: text('note'),
    userId: text('user_id'),
    shiftId: text('shift_id').references(() => shifts.id)
  },
  (t) => [
    index('payroll_employee').on(t.employeeId, t.date),
    index('payroll_shift').on(t.shiftId),
    // one salary per employee per month, never twice
    uniqueIndex('payroll_one_salary_a_month').on(t.employeeId, t.period).where(sql`${t.kind} = 'accrual'`),
    check('payroll_amount_positive', sql`${t.amount} > 0`)
  ]
)

/* ------------------------------ vouchers ------------------------------ */

/**
 * A payment voucher («سند صرف») pays several suppliers at once; a receipt
 * voucher («سند قبض») takes money from several customers. Each line is one
 * payment entry on its account, linked by the voucher's number; the voucher
 * is fully paid by definition, by cash, card or transfer in any mix.
 */
export const vouchers = sqliteTable(
  'vouchers',
  {
    id: id(),
    number: text('number').notNull(),
    kind: text('kind', { enum: VOUCHER_KINDS }).notNull(),
    date: text('date').notNull(),
    enteredAt: at('entered_at'),
    currency: text('currency').notNull(),
    total: integer('total').notNull(),
    status: text('status', { enum: ['posted', 'cancelled'] }).notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    shiftId: text('shift_id').references(() => shifts.id),
    note: text('note'),
    cancelReason: text('cancel_reason'),
    cancelledAt: text('cancelled_at'),
    cancelledBy: text('cancelled_by')
  },
  (t) => [uniqueIndex('vouchers_number').on(t.number), index('vouchers_date').on(t.date)]
)

export const voucherLines = sqliteTable(
  'voucher_lines',
  {
    id: id(),
    voucherId: text('voucher_id')
      .notNull()
      .references(() => vouchers.id),
    position: integer('position').notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
    amount: integer('amount').notNull(),
    note: text('note')
  },
  (t) => [index('voucher_lines_voucher').on(t.voucherId), index('voucher_lines_account').on(t.accountId)]
)

export const voucherPayments = sqliteTable(
  'voucher_payments',
  {
    id: id(),
    voucherId: text('voucher_id')
      .notNull()
      .references(() => vouchers.id),
    method: text('method', { enum: PAY_METHODS }).notNull(),
    amount: integer('amount').notNull()
  },
  (t) => [index('voucher_payments_voucher').on(t.voucherId)]
)

/* --------------------------- ZATCA (Fatoora) --------------------------- */

export const ZATCA_ENVS = ['sandbox', 'simulation', 'production'] as const
export const ZATCA_STATUSES = ['pending', 'reported', 'warning', 'rejected'] as const

/**
 * This device's registration with ZATCA: always one row, id 1, once the shop
 * is connected. The certificate is public; the private key and the API secret
 * are NOT here: they stay in a file locked by Windows on this computer and
 * are never part of a backup (ZATCA forbids exporting the stamping key).
 */
export const zatcaDevice = sqliteTable('zatca_device', {
  id: integer('id').primaryKey(),
  env: text('env', { enum: ZATCA_ENVS }).notNull(),
  /** the device serial sent in the certificate request */
  serial: text('serial').notNull(),
  commonName: text('common_name').notNull(),
  /** the certificate (CSID): base64 of its DER bytes */
  certificate: text('certificate').notNull(),
  /** the same certificate as the API wants it in the Authorization header */
  token: text('token').notNull(),
  requestId: text('request_id'),
  notAfter: text('not_after').notNull(),
  connectedAt: at('connected_at'),
  connectedBy: text('connected_by'),
  /** documents from this counter on are stamped and reported */
  firstCounter: integer('first_counter').notNull(),
  /** the chain: the last stamped document's counter and hash */
  lastIcv: integer('last_icv').notNull(),
  lastHash: text('last_hash').notNull()
})

/**
 * Every stamped tax document: the signed XML exactly as issued (compressed),
 * its hash, its QR code, and what the Fatoora platform answered. The legal
 * archive: rows are never deleted and the document itself never changes.
 */
export const zatcaDocuments = sqliteTable(
  'zatca_documents',
  {
    uuid: text('uuid').primaryKey(),
    kind: text('kind', { enum: ['invoice', 'credit-note'] }).notNull(),
    docId: text('doc_id').notNull(),
    number: text('number').notNull(),
    env: text('env', { enum: ZATCA_ENVS }).notNull(),
    icv: integer('icv').notNull(),
    hash: text('hash').notNull(),
    pih: text('pih').notNull(),
    qr: text('qr').notNull(),
    /** the signed XML, deflate-compressed */
    xml: blob('xml', { mode: 'buffer' }).notNull(),
    issuedAt: at('issued_at'),
    stampedAt: at('stamped_at'),
    status: text('status', { enum: ZATCA_STATUSES }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    lastTryAt: text('last_try_at'),
    reportedAt: text('reported_at'),
    /** the platform's last answer: JSON with warnings and errors, or why it could not be sent */
    response: text('response')
  },
  (t) => [uniqueIndex('zatca_documents_doc').on(t.docId, t.kind), index('zatca_documents_status').on(t.status, t.icv), index('zatca_documents_issued').on(t.issuedAt)]
)
