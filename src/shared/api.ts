import type { PayIn, ShiftFigures } from './closing'
import type { ZatcaDocRow, ZatcaDocStatus, ZatcaEnv, ZatcaState } from './zatca'
import type { Account, AccountTx, Bilingual, Category, Contact, CreditNote, Employee, Expense, Invoice, Organization, PaymentMethod, PayrollEntry, Product, ProductUnit, Purchase, PurchasePayMethod, PurchaseReturn, Reminder, Role, Shift, StockMove, StockMoveKind, UnitDef, User, Voucher, VoucherKind, VoucherLine } from './types'

/**
 * The contract between the screens and the database. The screens never touch
 * the database: they ask the main process to run one named operation, the
 * main process checks the input, runs the whole operation in one transaction
 * and answers with a Result. Nothing else crosses the bridge.
 */

export type DbStatus =
  | { status: 'ready'; version: number; created: boolean }
  | { status: 'error'; code: 'key-missing' | 'key-unreadable' | 'wrong-key' | 'newer' | 'failed'; message: string }

export interface AppInfo {
  db: DbStatus
  appVersion: string
  /** where this shop's data, key and backups live */
  dataDir: string
}

/** the shop card as the screens use it: identity, VAT, end of day, logo (the receipt's last line lives in the receipt design) */
export type ShopCard = Omit<Organization, 'receiptFooter'> & { logo?: string }

/** part of the shop card; null clears the registration number or the logo */
export type ShopCardPatch = Partial<Omit<ShopCard, 'crNumber' | 'logo'>> & { crNumber?: string | null; logo?: string | null }

/** settings kept as one value each; the screens own their shapes (receipt and label designs, policies) */
export const SETTING_KEYS = ['receipt', 'label', 'belowMinPolicy', 'avgCostDefault', 'dateMode', 'autoStart', 'printers', 'zatca'] as const
export type SettingKey = (typeof SETTING_KEYS)[number]

/** what the product editor sends: new products and new units have no id yet */
/** a product as the form sends it; `expiresOn: null` takes the expiry date off, left out keeps it */
export type ProductDraft = Omit<Product, 'id' | 'units' | 'createdAt' | 'updatedAt' | 'expiresOn'> & { id?: string; expiresOn?: string | null; units: (Omit<ProductUnit, 'id'> & { id?: string })[] }

/** the whole catalogue, as the screens hold it */
export interface CatalogData {
  products: Product[]
  categories: Category[]
  unitDefs: UnitDef[]
}

/** Tijarty inside the shop: contacts, their accounts, entries and reminders */
export interface AccountsData {
  contacts: Contact[]
  accounts: Account[]
  /** deleted accounts stay so old documents can still name them */
  deletedAccounts: Account[]
  accountCategories: Category[]
  transactions: AccountTx[]
  reminders: Reminder[]
}

/** a sale as the till sends it: the database prices it again from the products and works out the totals */
export interface SaleDraft {
  lines: { productId: string; unitId: string; qty: number; unitPrice: number; note?: string; approvedBelowMin?: boolean }[]
  discount: number
  customerAccountId?: string
  payments: { method: PaymentMethod; amount: number }[]
  tendered?: number
  /** the manager's approval for a price under the lowest, when the person selling may not decide it alone */
  approvalToken?: string
}

/** who can sign in, who is working now, and whether the shop was set up */
export interface SessionInfo {
  shop: { name: Bilingual; logo?: string }
  /** secret: what this person types to come in */
  users: { id: string; name: string; role: Role; secret: 'password' | 'pin' | 'none' }[]
  /** false while the shop has one owner and no password: the app opens straight away */
  signInNeeded: boolean
  user: { id: string; name: string; role: Role } | null
  /** false for a brand-new shop: the first-run steps come first */
  setupDone: boolean
}

/** what the first-run steps of a new shop collect */
export interface SetupInput {
  name: Bilingual
  vatNumber: string
  crNumber?: string
  phones: string[]
  address: Bilingual
  taxRate: number
  closingTime: string
  logo?: string
  ownerName: string
  /** left out: the shop opens without signing in until the owner sets one in Settings */
  password?: string
}

/** a user as the owner manages it; passwords and PINs are never sent back */
export interface UserAccount {
  id: string
  name: string
  role: Role
  active: boolean
  hasPassword: boolean
  hasPin: boolean
}

/** a copy of the shop's data the app knows of */
export interface BackupRow {
  id: string
  at: string
  /** daily: the automatic copy · manual: a password file · before-…: taken by the app before a risky change */
  kind: 'daily' | 'manual' | 'before-delete' | 'before-upgrade' | 'before-restore'
  path: string
  size: number
  ok: boolean
  /** the file is still where it was written */
  exists: boolean
}

/** what a password backup says about itself before the password is asked for */
export interface BackupFileInfo {
  file: string
  createdAt: string
  shop: string
  size: number
  /** made by a newer version of the app: it cannot be restored until the app is updated */
  newer: boolean
}

/** the columns a product sheet may carry */
export type ImportColumn = 'name' | 'nameEn' | 'category' | 'sub' | 'unit' | 'barcode' | 'price' | 'minPrice' | 'cost' | 'stock' | 'reorderAt' | 'plu' | 'vat'

/** one product as read from a row of the sheet; money in halalas, quantities in thousandths */
export interface ProductImportRow {
  /** the row's number in the sheet, for messages */
  row: number
  nameAr: string
  nameEn: string
  category: string
  sub: string
  unit: string
  barcode: string
  price: number
  minPrice: number
  cost: number
  stock: number | null
  reorderAt: number | null
  plu: string
  taxRate: number
}

export interface ImportProblem {
  row: number
  column: ImportColumn
  kind: 'missing' | 'bad' | 'duplicate'
}

export interface ProductImportPreview {
  file: string
  rows: ProductImportRow[]
  problems: ImportProblem[]
}

/** which printer takes receipts and which takes labels; '' = ask each time through the Windows print window */
export interface PrinterChoice {
  receipt: string
  label: string
}

/** the page in the window is printed: a receipt on the printer's own paper, or labels at their size in millimetres */
export interface PrintRequest {
  kind: 'receipt' | 'label'
  copies?: number
  widthMm?: number
  heightMm?: number
}

/** a table a screen shows, to be saved as a PDF or an Excel file */
export interface ExportRequest {
  format: 'pdf' | 'xlsx'
  /** suggested file name, without the extension */
  fileName: string
  title: string
  subtitle?: string
  shop?: string
  rtl: boolean
  /** money: a number shown with two decimals */
  columns: { label: string; money?: boolean }[]
  rows: (string | number | null)[][]
  footer?: (string | number | null)[]
  /** where to save without asking (checks only) */
  file?: string
}

export interface AuditRow {
  id: string
  at: string
  /** the name of who did it; empty for the app itself */
  user: string
  action: string
  target?: string
  detail?: string
}

/** what a sale or reversal changed besides its document: entries on the customer's account, and stock */
export interface SaleResult {
  entries: AccountTx[]
  stock: { productId: string; stock: number | null }[]
}

/** a line of a purchase or of a return to the supplier as typed: the database prices it again */
export interface PurchaseLineDraft {
  productId: string
  unitId: string
  qty: number
  /** per unit, with VAT */
  cost: number
  /** the line total as typed from the supplier's invoice, when it was typed; within rounding of qty × cost, and kept exactly */
  gross?: number
  /** what a unit holds in base units, typed when the product did not know it yet (12 for a carton of 12) */
  factor?: number
}

export interface PurchaseDraft {
  supplierAccountId: string
  supplierRef?: string
  date: string
  lines: PurchaseLineDraft[]
  paid: { method: PurchasePayMethod; amount: number }[]
  note?: string
}

export interface VoucherDraft {
  kind: VoucherKind
  /** the voucher's date (today or earlier) */
  date: string
  lines: VoucherLine[]
  /** how the total was paid; must add up to the sum of the lines */
  paid: { method: PurchasePayMethod; amount: number }[]
  note?: string
}

export interface PurchaseReturnDraft {
  supplierAccountId: string
  purchaseId?: string
  date: string
  lines: PurchaseLineDraft[]
  reason: string
}

/** what a purchase, its cancellation or a return changed besides the document: entries on the supplier's account, and the products (stock, cost, unit content) */
export interface PurchaseResult {
  entries: AccountTx[]
  products: Product[]
}

/** an employee as typed; on a change, empty text clears a detail and null unlinks the sign-in account */
export type EmployeeDraft = Omit<Employee, 'id' | 'frequency' | 'status' | 'userId'> & { status?: Employee['status']; userId?: string | null }

/**
 * Which sales to read. A shop makes hundreds of invoices a day, so the screens
 * hold the recent ones and ask for older ones only when they are needed.
 */
export interface SalesQuery {
  /** invoices issued from this moment on */
  since?: string
  /** and before this one */
  before?: string
  /** an invoice number or part of one, whatever its date */
  number?: string
  /** the number must match exactly */
  exact?: boolean
}

/** a sale as a customer's statement lists it: the invoice without its lines */
export interface SaleDoc {
  id: string
  number: string
  issuedAt: string
  customerAccountId: string
  total: number
  status: Invoice['status']
  /** how the part paid on the spot was paid */
  paidBy: PaymentMethod[]
}

/** one line of a product's stock history, as the database recorded it */
export interface StockHistoryRow {
  id: string
  at: string
  /** «unit»: the base unit changed here; the lines before it are in the unit given by `from` */
  kind: 'opening' | 'sale' | 'return' | 'replace' | 'purchase' | 'purchase-cancel' | 'purchase-return' | 'unit' | StockMoveKind
  /** signed, in base units (the base unit of its time) */
  qty: number
  reason?: string
  /** the document that moved the stock */
  ref?: { type: 'invoice' | 'credit-note' | 'purchase' | 'purchase-return'; number: string; invoiceNumber?: string }
  /** a «unit» line: the base unit before the change */
  from?: StockUnitRef
}

/** a unit as a stock line needs it to show a quantity */
export type StockUnitRef = Pick<ProductUnit, 'name' | 'saleType' | 'symbol'>

/** an account's contact details as typed; empty text clears a field */
export type ContactDraft = Omit<Contact, 'id'>

export interface ApiOps {
  'app.info': { input: undefined; output: AppInfo }
  /** tries to open the shop's database again after it failed to open (the start-up screen's «إعادة المحاولة») */
  'app.retry': { input: undefined; output: DbStatus }
  /**
   * Erases the whole shop from this computer (owner only, Settings → «بيانات المحل»):
   * a full copy is kept in the backups folder first, then the app starts as new.
   */
  /** backup: the owner's answer to «هل تريد حفظ نسخة احتياطية قبل الحذف؟» */
  'shop.erase': { input: { confirm: 'erase'; backup: boolean }; output: { backupFile: string | null } }
  /** the first-run steps of a brand-new shop; refused once the shop is set up */
  'setup.finish': { input: SetupInput; output: SessionInfo }
  /** Signing in (phase 6): the owner with a password, cashiers and stock keepers with a PIN */
  'session.get': { input: undefined; output: SessionInfo }
  'session.signIn': { input: { userId: string; secret: string }; output: SessionInfo }
  /** nobody is working until someone signs in again (the lock button, or handing the till to someone else) */
  'session.lock': { input: undefined; output: null }
  /** the manager's password or PIN typed at the till: gives one approval for a price under the lowest */
  'auth.approve': { input: { secret: string }; output: { token: string; by: string } }
  /** owner only: the people who use the app */
  'user.list': { input: undefined; output: UserAccount[] }
  'user.add': { input: { name: string; role: Role; pin?: string; password?: string }; output: UserAccount }
  /** pin / password: a new one, or null to take it away */
  'user.update': { input: { id: string; patch: { name?: string; role?: Role; active?: boolean; pin?: string | null; password?: string | null } }; output: UserAccount }
  /** Backups (phase 7, owner only). The automatic copy is made every 24 hours on this computer, one file replaced each time */
  'backup.list': { input: undefined; output: { rows: BackupRow[]; folder: string } }
  /** makes the automatic copy now */
  'backup.daily': { input: undefined; output: { ok: boolean } }
  /** a password-locked file to carry away; the app asks where to save it. null = the owner closed the window */
  'backup.create': { input: { password: string; file?: string }; output: { file: string; size: number } | null }
  /** the app asks which backup file; null = the owner closed the window */
  'backup.pick': { input: { file?: string } | undefined; output: BackupFileInfo | null }
  /** file + password: a carried backup · localId: a copy kept on this computer. The data there now is kept aside first; then the app starts again */
  'backup.restore': { input: { file?: string; password?: string; localId?: string }; output: null }
  /** Products from an Excel or CSV sheet (phase 9): the app asks which file, reads and checks it. null = the window was closed */
  'products.pickImport': { input: { file?: string } | undefined; output: ProductImportPreview | null }
  /** saves every row as a product (all of them or none); general / piece: the names used when a row has no category or unit */
  'products.import': { input: { rows: ProductImportRow[]; general: string; piece: string; avgCost: boolean }; output: { added: number; catalog: CatalogData } }
  /** Printing (phase 5): the printers Windows knows, and the ones chosen for receipts and labels */
  'printers.list': { input: undefined; output: { printers: { name: string; label: string; isDefault: boolean }[]; choice: PrinterChoice } }
  /** prints the window's page; printed = false with no reason when the print window was closed */
  'print.page': { input: PrintRequest; output: { printed: boolean; reason?: string } }
  /** PDF and Excel export of what a screen shows; the app asks where to save. null = the owner closed the window */
  'export.table': { input: ExportRequest; output: { file: string } | null }
  /** owner only: the log of sensitive operations, newest first */
  'audit.list': { input: { before?: string; limit?: number }; output: AuditRow[] }
  /** Settings: the shop card and the saved settings */
  'shop.get': { input: undefined; output: { card: ShopCard; settings: Partial<Record<SettingKey, unknown>> } }
  /** changes part of the shop card; only what really changed is saved and logged */
  'shop.saveCard': { input: ShopCardPatch; output: ShopCard }
  'settings.save': { input: { key: SettingKey; value: unknown }; output: null }

  /** Products (phase 4.2): products, categories and units */
  'catalog.get': { input: undefined; output: CatalogData }
  /** a unit without a barcode gets an internal one (prefix 20); the screen is told which */
  'product.save': { input: ProductDraft & { opKey?: string }; output: { product: Product; generated: { unitId: string; barcode: string }[] } }
  /**
   * Another unit becomes the base (stock) unit: `perOld` old units make one new
   * one; stock, reorder level and contents are converted and one «unit» stock
   * line records it (optional only for a product that does not count stock)
   */
  'product.rebase': { input: { productId: string; unitId: string; perOld?: number; opKey?: string }; output: Product }
  /** one product's expiry date ('YYYY-MM-DD', null = none) and how many days before it to warn (owner, 2026-11-28) */
  'product.expiry': { input: { productId: string; expiresOn: string | null; warnDays: number; opKey?: string }; output: Product }
  'category.add': { input: { name: Bilingual; parentId?: string }; output: Category }
  'category.rename': { input: { id: string; name: Bilingual }; output: null }
  /** only an empty category (no products, no sub-categories) */
  'category.delete': { input: { id: string }; output: null }
  'unit.add': { input: Omit<UnitDef, 'id' | 'builtIn'>; output: UnitDef }
  /** Inventory (phase 4.5): counts, damage, expiry and other changes, each with its reason; a stock count saves all its differences together */
  'stock.adjust': {
    input: { items: { productId: string; qty: number; kind: StockMoveKind; reason: string }[]; opKey?: string }
    output: { moves: StockMove[]; stock: { productId: string; stock: number | null }[] }
  }

  /** Accounts and debts, Customers and suppliers (phase 4.3) */
  'accounts.get': { input: undefined; output: AccountsData }
  'contact.add': { input: ContactDraft & { opKey?: string }; output: Contact }
  'contact.update': { input: { id: string; patch: Partial<ContactDraft> }; output: Contact }
  'accountCategory.add': { input: { name: Bilingual }; output: Category }
  /** a new account for an existing contact, or with a new contact made in the same step */
  'account.add': {
    input: { account: { contactId?: string; type: Account['type']; currency: Account['currency']; creditLimit?: number; openingBalance?: { amount: number; date: string } }; newContact?: ContactDraft; opKey?: string }
    output: { account: Account; contact: Contact }
  }
  /** null clears the credit limit or the opening balance */
  'account.update': {
    input: { id: string; patch: { creditLimit?: number | null; openingBalance?: { amount: number; date: string } | null; type?: Account['type']; currency?: Account['currency'] } }
    output: Account
  }
  /** kept for history, hidden from lists; its open reminders are marked done */
  'account.delete': { input: { id: string }; output: null }
  'tx.add': { input: { accountId: string; kind: AccountTx['kind']; amount: number; date: string; method?: AccountTx['method']; note?: string; opKey?: string }; output: AccountTx }
  /** typed entries only; an entry made by a document changes only with its document */
  'tx.update': { input: { id: string; patch: { kind?: AccountTx['kind']; amount?: number; date?: string; method?: AccountTx['method']; note?: string } }; output: AccountTx }
  'tx.delete': { input: { id: string }; output: null }
  'reminder.add': { input: { accountId: string; at: string; note: string }; output: Reminder }
  'reminder.update': { input: { id: string; patch: { at?: string; note?: string; done?: boolean } }; output: Reminder }
  /** Point of sale, invoices and shifts (phase 4.4) */
  /** nextNumber: the number the next invoice will take. An invoice comes with all its credit notes, and a credit note with its invoice */
  'sales.get': { input: SalesQuery | undefined; output: { invoices: Invoice[]; creditNotes: CreditNote[]; nextNumber: string } }
  /** when the first and the last invoice were issued (null for a shop that has not sold yet) */
  'sales.span': { input: undefined; output: { first: string | null; last: string | null } }
  /** every sale on these customer accounts, without lines (statements, the customer's page) */
  'account.sales': { input: { accountIds: string[] }; output: SaleDoc[] }
  /** names for invoices, closings and reports; operations are done as the acting user (the owner until sign-in, phase 6) */
  'users.get': { input: undefined; output: { users: User[]; actingUserId: string } }
  /** one sale from the till; the database works out the totals again and refuses a mismatch */
  'sale.sell': { input: SaleDraft & { opKey?: string }; output: SaleResult & { invoice: Invoice } }
  'sale.reprint': { input: { invoiceId: string }; output: Invoice }
  /** chosen quantities come back (sellable or damaged); the money goes back the way chosen */
  'sale.return': { input: { invoiceId: string; picks: { index: number; qty: number; restock: 'sellable' | 'damaged' | 'none' }[]; refund: { method: PaymentMethod; amount: number }[]; reason: string; opKey?: string }; output: SaleResult & { note: CreditNote; invoice: Invoice } }
  /** everything left comes back and every payment is reversed */
  'sale.cancel': { input: { invoiceId: string; reason: string; opKey?: string }; output: SaleResult & { note: CreditNote; invoice: Invoice } }
  /** an edit: a credit note for the whole original + a new invoice that replaces it */
  'sale.replace': { input: { originalId: string; draft: SaleDraft; reason: string; opKey?: string }; output: SaleResult & { invoice: Invoice; original: Invoice; note: CreditNote } }
  'shifts.get': { input: undefined; output: Shift[] }
  /** the closing's figures as the database counts them (what «إقفال» will save) */
  'shift.figures': { input: { shiftId: string }; output: ShiftFigures }
  /** opening a shift ends the one still taking money; all shifts come back */
  'shift.open': { input: { openingFloat: number; opKey?: string }; output: Shift[] }
  /** null = nothing typed for that way of paying */
  'shift.close': { input: { shiftId: string; entered: Record<PayIn, number | null>; note?: string; opKey?: string }; output: Shift }
  'shift.correct': { input: { shiftId: string; counted: Record<PayIn, number>; reason: string; opKey?: string }; output: Shift }
  /** Purchases (phase 4.5): receiving, cancelling, and returns to the supplier */
  'purchases.get': { input: undefined; output: { purchases: Purchase[]; purchaseReturns: PurchaseReturn[] } }
  /** stock comes in, each product's cost follows its own rule, and only the unpaid part becomes a debt on the supplier */
  'purchase.add': { input: PurchaseDraft & { opKey?: string }; output: PurchaseResult & { purchase: Purchase } }
  /** the stock goes back out and the unpaid part comes off the supplier's balance */
  'purchase.cancel': { input: { id: string; reason: string; opKey?: string }; output: PurchaseResult & { purchase: Purchase } }
  /** goods sent back: stock goes down and the whole value comes off the supplier's balance */
  'purchase.return': { input: PurchaseReturnDraft & { opKey?: string }; output: PurchaseResult & { purchaseReturn: PurchaseReturn } }
  /** Vouchers (1.2): a payment voucher pays several suppliers, a receipt voucher takes money from several customers */
  'vouchers.get': { input: undefined; output: Voucher[] }
  /** one payment entry per line on its account; cash today comes out of (or into) the open shift's drawer */
  'voucher.add': { input: VoucherDraft & { opKey?: string }; output: { voucher: Voucher; entries: AccountTx[] } }
  /** the money goes back the other way: one reversing entry per line, with the reason */
  'voucher.cancel': { input: { id: string; reason: string; opKey?: string }; output: { voucher: Voucher; entries: AccountTx[] } }
  /** Expenses (phase 4.6) */
  'expenses.get': { input: undefined; output: { expenses: Expense[]; expenseCategories: Category[] } }
  /** paid from the drawer today it shows in the open shift's closing; on credit it is one debt on a creditor account */
  'expense.add': { input: { categoryId: string; amount: number; method: PaymentMethod; accountId?: string; date: string; note?: string; opKey?: string }; output: { expense: Expense; entries: AccountTx[] } }
  'expenseCategory.add': { input: { name: Bilingual }; output: Category }
  /** Employees and salaries (phase 4.7) */
  'payroll.get': { input: undefined; output: { employees: Employee[]; payroll: PayrollEntry[] } }
  /** entries: the employee's salary lines (a first salary due today is recorded at once) */
  'employee.add': { input: EmployeeDraft & { opKey?: string }; output: { employee: Employee; entries: PayrollEntry[] } }
  'employee.update': { input: { id: string; patch: Partial<EmployeeDraft> }; output: Employee }
  /** a bonus, a deduction (with its reason) or a salary payment; cash paid today comes out of the open shift's drawer */
  'payroll.add': { input: { employeeId: string; kind: 'bonus' | 'payment' | 'advance' | 'deduction'; amount: number; date: string; method?: 'cash' | 'transfer'; note?: string; opKey?: string }; output: PayrollEntry }
  /** records every salary whose day has come and is not recorded yet; payroll comes back only when something was added */
  'payroll.accrue': { input: undefined; output: { added: number; payroll?: PayrollEntry[] } }
  /** counts, damage and other stock changes made on the Inventory page */
  'stock.moves': { input: undefined; output: StockMove[] }
  /** Notifications are worked out from the data; only which ones were read is kept */
  'notices.get': { input: undefined; output: { read: string[] } }
  'notices.read': { input: { keys: string[] }; output: null }
  /** one product's movements, newest first: sales, returns, purchases, counts */
  'stock.history': { input: { productId: string; limit?: number }; output: StockHistoryRow[] }
  /**
   * The link with ZATCA's Fatoora platform (e-invoicing, integration phase).
   * The shop's tax address and device details are the setting «zatca».
   */
  'zatca.get': { input: undefined; output: ZatcaState }
  /** connects this device with a one-time code from the Fatoora portal: certificate request, compliance checks, production certificate */
  'zatca.connect': { input: { env: ZatcaEnv; otp: string }; output: ZatcaState }
  'zatca.disconnect': { input: { confirm: 'disconnect' }; output: ZatcaState }
  /** sends what waits now; retry puts one rejected document (its uuid) or all of them ('all') back in the queue first */
  'zatca.send': { input: { retry?: string } | undefined; output: ZatcaState }
  'zatca.docs': { input: { status?: ZatcaDocStatus; limit?: number }; output: ZatcaDocRow[] }
  /** the reporting status of invoices and credit notes on screen, by their ids */
  'zatca.statuses': { input: { ids: string[] }; output: Record<string, ZatcaDocStatus> }
  /** the stamped QR code of a document; null when it was issued before the shop connected */
  'zatca.qr': { input: { kind: 'invoice' | 'credit-note'; id: string }; output: { qr: string | null } }
  /** saves a document's signed XML to a file the user chooses; null when they cancelled */
  'zatca.saveXml': { input: { kind: 'invoice' | 'credit-note'; id: string; file?: string }; output: { file: string } | null }
  /** saves the signed XML of every document of a period as one zip file */
  'zatca.exportXml': { input: { from: string; to: string; file?: string }; output: { file: string; count: number } | null }
}

export type OpName = keyof ApiOps
export type OpInput<K extends OpName> = ApiOps[K]['input']
export type OpOutput<K extends OpName> = ApiOps[K]['output']

export type ApiErrorCode = 'unknown-op' | 'bad-input' | 'not-ready' | 'not-allowed' | 'conflict' | 'not-found' | 'failed'
export type Result<T> = { ok: true; value: T } | { ok: false; error: { code: ApiErrorCode; message: string } }

export const CHANNEL = 'shop:call'
