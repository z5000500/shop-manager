import { create } from 'zustand'
import type { ContactDraft, EmployeeDraft, OpInput, PurchaseLineDraft, PurchaseResult, SaleDraft, SaleResult, VoucherDraft } from '../../../shared/api'
import type { PayIn } from '../../../shared/closing'
import * as demo from '@/data/demo'
import type { Account, AccountTx, Bilingual, Category, ClosingCorrection, Contact, CreditNote, CreditNoteKind, CreditNoteLine, Employee, Expense, Invoice, InvoicePayment, PayrollEntry, Purchase, PurchaseLine, PurchaseReturn, Reminder, Shift, StockMove, User, Voucher } from '@/data/types'
import { round, type Halalas } from '@/lib/money'
import { weightedCost } from '../../../shared/costing'
import { purchases as demoPurchases, purchaseReturns as demoReturns } from '@/data/demoPurchases'
import { expenseCategories as demoExpenseCategories, expenses as demoExpenses } from '@/data/demoExpenses'
import { employees as demoEmployees, payroll as demoPayroll } from '@/data/demoPayroll'
import { demoClosings } from '@/data/demoClosings'
import { adjustNet } from '@/features/closing/calc'
import { accrualsDue, signedAmount } from '@/lib/payroll'
import { call } from '@/lib/bridge'
import { baseQty, useCatalog } from './catalog'
import { live } from './live'

/**
 * Front-end stand-in for the database, holding the same rules the back-end
 * will enforce:
 *  - a sale on account creates exactly one debt in the customer's ledger,
 *    linked to the invoice; balances are always derived from transactions;
 *  - an issued invoice is never altered or deleted: returns, cancellations
 *    and edits are credit notes that point at it (an edit = credit note for
 *    the original + a new invoice that replaces it);
 *  - a purchase creates a debt only for its unpaid part (one transaction,
 *    linked by number); receiving it adds stock, cancelling takes it back;
 *  - every sensitive change leaves an audit entry.
 * Nothing is persisted yet: a reload restores the demo data.
 */
export const ACTOR = demo.currentShift.userId

function creditTx(inv: Invoice): AccountTx | null {
  const credit = inv.payments.find((p) => p.method === 'credit')
  if (!credit || !inv.customerAccountId) return null
  return {
    id: `t-inv-${inv.id}`,
    accountId: inv.customerAccountId,
    kind: 'debt',
    amount: credit.amount,
    date: inv.issuedAt,
    enteredAt: inv.issuedAt,
    ref: { type: 'invoice', number: inv.number }
  }
}

export interface AuditEntry {
  id: string
  at: string
  userId: string
  action:
    | 'invoice.cancel'
    | 'invoice.return'
    | 'invoice.replace'
    | 'invoice.reprint'
    | 'tx.add'
    | 'tx.edit'
    | 'tx.delete'
    | 'account.add'
    | 'account.edit'
    | 'account.delete'
    | 'contact.edit'
    | 'purchase.add'
    | 'purchase.cancel'
    | 'stock.adjust'
    | 'purchase.return'
    | 'expense.add'
    | 'shift.close'
    | 'shift.correct'
    | 'shift.open'
    | 'contact.add'
    | 'employee.add'
    | 'employee.edit'
    | 'payroll.add'
    | 'voucher.add'
    | 'voucher.cancel'
  target: string
  detail?: string
}

let seq = 0
const uid = (p: string) => `${p}-${Date.now().toString(36)}${(seq++).toString(36)}`
const nowIso = () => new Date().toISOString()

interface DbState {
  /** the shop's people, for names on invoices, closings and reports */
  users: User[]
  /** who is working: the owner until sign-in arrives (phase 6) */
  actingUserId: string
  /** the sales on screen: the recent ones, plus older ones asked for (desktop app); everything in the browser preview */
  invoices: Invoice[]
  creditNotes: CreditNote[]
  /** desktop app: the number the next invoice will take, as the database counts it */
  nextInvoiceNo: string | null
  /** desktop app: sales from this moment on are loaded; '' = the whole history is; null = browser preview */
  salesSince: string | null
  /** goes up with every sale, return or edit, so lists read straight from the database know to read again */
  salesVersion: number
  transactions: AccountTx[]
  contacts: Contact[]
  accounts: Account[]
  accountCategories: Category[]
  reminders: Reminder[]
  purchases: Purchase[]
  stockMoves: StockMove[]
  /** deleted accounts stay here so old invoices and the audit log can still name them */
  deletedAccounts: Account[]
  purchaseReturns: PurchaseReturn[]
  expenses: Expense[]
  expenseCategories: Category[]
  shifts: Shift[]
  employees: Employee[]
  payroll: PayrollEntry[]
  audit: AuditEntry[]

  /* sales: saved in the shop's database first when it is connected; they throw when it refuses */
  /** a finished sale from the till; approved = lines sold below their lowest price with the manager's approval */
  completeSale: (inv: Invoice, opts: { approved: boolean[]; opKey: string; approvalToken?: string }) => Promise<Invoice>
  addInvoice: (inv: Invoice) => void
  reprint: (invoiceId: string) => Promise<void>
  cancelInvoice: (invoiceId: string, reason: string) => Promise<CreditNote>
  returnInvoice: (invoiceId: string, picks: ReturnPick[], refund: InvoicePayment[], reason: string) => Promise<CreditNote>
  replaceInvoice: (originalId: string, draft: Omit<Invoice, 'id' | 'number' | 'issuedAt' | 'status'>, reason: string) => Promise<Invoice>
  /** desktop app: brings an older stretch of sales onto the screen; false when nothing older is left */
  /** brings every sale from this moment up to the ones already on screen, so the screens hold one unbroken stretch */
  loadSalesFrom: (since: string) => Promise<void>
  /** when the first and the last invoice were issued (null for a shop that has not sold yet) */
  salesSpan: () => Promise<{ first: string | null; last: string | null }>
  /** desktop app: brings the invoices with this number (or part of it) onto the screen, whatever their date */
  findSales: (number: string, exact?: boolean) => Promise<void>

  /* accounts, contacts and reminders: saved in the shop's database first when it is connected; they throw when it refuses */
  addTx: (tx: Omit<AccountTx, 'id' | 'enteredAt'>) => Promise<void>
  updateTx: (id: string, patch: Partial<AccountTx>) => Promise<void>
  deleteTx: (id: string) => Promise<void>

  addAccount: (account: Omit<Account, 'id' | 'createdAt'>, newContact?: Omit<Contact, 'id'>) => Promise<Account>
  updateAccount: (id: string, patch: Partial<Account>) => Promise<void>
  addAccountCategory: (name: Bilingual) => Promise<Category>

  addReminder: (r: Omit<Reminder, 'id'>) => Promise<void>
  updateReminder: (id: string, patch: Partial<Reminder>) => Promise<void>

  deleteAccount: (id: string) => Promise<void>
  updateContact: (id: string, patch: Partial<Contact>) => Promise<void>
  /* purchases: saved in the shop's database first when it is connected; they throw when it refuses */
  addPurchase: (draft: Omit<Purchase, 'id' | 'number' | 'enteredAt' | 'status' | 'userId' | 'lines'> & { lines: PurchaseLineTyped[] }) => Promise<Purchase>
  cancelPurchase: (id: string, reason: string) => Promise<void>
  /** Inventory: counts, damage and other changes, each with its reason; a stock count saves all its differences together */
  adjustStock: (items: Omit<StockMove, 'id' | 'at' | 'userId'>[]) => Promise<void>
  addPurchaseReturn: (draft: Omit<PurchaseReturn, 'id' | 'number' | 'enteredAt' | 'userId' | 'lines'> & { lines: PurchaseLineTyped[] }) => Promise<PurchaseReturn>
  /* vouchers (1.2): a payment voucher pays several suppliers at once, a receipt voucher takes money from several customers */
  vouchers: Voucher[]
  addVoucher: (draft: VoucherDraft) => Promise<Voucher>
  cancelVoucher: (id: string, reason: string) => Promise<void>
  /* expenses and salaries: saved in the shop's database first when it is connected; they throw when it refuses */
  addExpense: (draft: Omit<Expense, 'id' | 'number' | 'enteredAt' | 'userId'>) => Promise<Expense>
  addExpenseCategory: (name: Bilingual) => Promise<Category>
  /** entered: what was typed for each way of paying, null when left empty; gives back the closed shift */
  closeShift: (id: string, closing: Omit<NonNullable<Shift['closing']>, 'closedBy'>, entered: Record<PayIn, Halalas | null>) => Promise<Shift>
  /** a documented correction of a closed day; the original closing is never overwritten */
  correctClosing: (id: string, counted: ClosingCorrection['counted'], reason: string) => Promise<void>
  openShift: (openingFloat: Halalas) => Promise<Shift>
  addContact: (c: Omit<Contact, 'id'>) => Promise<Contact>
  addEmployee: (e: Omit<Employee, 'id'>) => Promise<Employee>
  updateEmployee: (id: string, patch: Partial<Employee>) => Promise<Employee>
  addPayroll: (e: Omit<PayrollEntry, 'id' | 'enteredAt'>) => Promise<void>
  /** record every salary whose pay day has come and that is not recorded yet */
  ensureAccruals: () => Promise<number>
}

export type ReturnPick = { index: number; qty: number; restock: CreditNoteLine['restock'] }

/** a purchase line as the screen worked it out; factor = the content typed for a unit that had none yet */
export type PurchaseLineTyped = PurchaseLine & { factor?: number }

/** one debt for the unpaid part of a purchase, linked to it by number */
function purchaseTx(p: Purchase): AccountTx | null {
  if (p.credit <= 0) return null
  return { id: `t-pur-${p.id}`, accountId: p.supplierAccountId, kind: 'debt', amount: p.credit, date: p.date, enteredAt: p.enteredAt, ref: { type: 'purchase', number: p.number } }
}

/** browser preview: sales take stock out, sellable returns put it back (base units; unknown contents are skipped) */
function moveStock(lines: { productId: string; unitId?: string; unitName: Bilingual; qty: number }[], sign: 1 | -1) {
  const cat = useCatalog.getState()
  for (const l of lines) {
    const q = baseQty(l.productId, { id: l.unitId, name: l.unitName }, l.qty)
    if (q) cat.adjustStock(l.productId, sign * q)
  }
}

/**
 * A purchase moves a product's cost only when its «متوسط التكلفة» is on:
 * weighted average of what is in stock and what came in (src/shared/costing.ts).
 * Units whose content is known follow the base unit; when it is off nothing changes.
 */
function averageCost(l: PurchaseLine) {
  const cat = useCatalog.getState()
  const product = cat.products.find((x) => x.id === l.productId)
  if (!product || product.avgCost === false) return
  const base = l.stockQty ?? (product.units[0]?.id === l.unitId ? l.qty : null)
  if (!base) return
  const next = weightedCost(product.stock, product.units[0].cost, l.gross, base)
  product.units.forEach((u, k) => {
    if (k > 0 && !u.factor) return
    const cost = k === 0 ? next : round(next * u.factor!)
    if (cost !== u.cost) cat.updateUnit(product.id, u.id, { cost })
  })
}

/** a return to the supplier takes its value off the supplier balance */
function returnTx(r: PurchaseReturn): AccountTx {
  return { id: `t-ret-${r.id}`, accountId: r.supplierAccountId, kind: 'payment', amount: r.total, date: r.date, enteredAt: r.enteredAt, note: r.reason, ref: { type: 'purchase-return', number: r.number } }
}

/** an expense on credit is one debt in the creditor account it was charged to */
function expenseTx(e: Expense): AccountTx | null {
  if (e.method !== 'credit' || !e.accountId) return null
  return { id: `t-exp-${e.id}`, accountId: e.accountId, kind: 'debt', amount: e.amount, date: e.date, enteredAt: e.enteredAt, note: e.note, ref: { type: 'expense', number: e.number } }
}

const restockOf = (inv: Invoice, note: CreditNote) =>
  note.lines.filter((l) => l.restock === 'sellable').map((l) => ({ ...inv.lines[l.index], qty: l.qty }))

const cnNumber = (list: CreditNote[]) => `CN-${String(list.length + 1).padStart(6, '0')}`

/** a credit note gives back money the way it came in; on-account money goes back to the ledger */
function ledgerReversal(inv: Invoice, note: CreditNote): AccountTx | null {
  const credit = note.refund.find((p) => p.method === 'credit')
  if (!credit || !inv.customerAccountId || credit.amount <= 0) return null
  return {
    id: `t-cn-${note.id}`,
    accountId: inv.customerAccountId,
    kind: 'payment',
    amount: credit.amount,
    date: note.at,
    enteredAt: note.at,
    note: note.reason,
    ref: { type: 'credit-note', number: note.number }
  }
}

export const useDb = create<DbState>()((set, get) => ({
  users: demo.users,
  actingUserId: demo.currentShift.userId,
  invoices: demo.invoices,
  creditNotes: [],
  nextInvoiceNo: null,
  salesSince: null,
  salesVersion: 0,
  transactions: [
    ...demo.transactions,
    ...demo.invoices.map(creditTx).filter((t): t is AccountTx => t !== null),
    // purchases whose unpaid part is not in the demo ledger yet
    ...demoPurchases.filter((p) => !demo.transactions.some((t) => t.ref?.number === p.number)).map(purchaseTx).filter((t): t is AccountTx => t !== null),
    ...demoReturns.map(returnTx)
  ],
  contacts: demo.contacts,
  accounts: demo.accounts,
  accountCategories: demo.accountCategories,
  reminders: demo.reminders,
  purchases: demoPurchases,
  vouchers: [],
  stockMoves: [],
  deletedAccounts: [],
  purchaseReturns: demoReturns,
  expenses: demoExpenses,
  expenseCategories: demoExpenseCategories,
  shifts: [demo.unclosedShift, demo.currentShift],
  employees: demoEmployees,
  payroll: [...demoPayroll, ...accrualsDue(demoEmployees, demoPayroll).map((a, i) => ({ ...a, id: `pa${i}`, enteredAt: a.date }))],
  audit: [],

  completeSale: async (inv, opts) => {
    if (!live.sales) {
      get().addInvoice(inv)
      return inv
    }
    const r = await call('sale.sell', { ...saleDraft(inv, opts.approved), tendered: inv.tendered, approvalToken: opts.approvalToken, opKey: opts.opKey })
    applySale(r)
    return r.invoice
  },

  addInvoice: (inv) =>
    set((s) => {
      moveStock(inv.lines, -1)
      const tx = creditTx(inv)
      return { invoices: [...s.invoices, inv], transactions: tx ? [...s.transactions, tx] : s.transactions }
    }),

  reprint: async (invoiceId) => {
    const saved = live.sales ? await call('sale.reprint', { invoiceId }) : undefined
    set((s) => ({
      invoices: s.invoices.map((i) => (i.id === invoiceId ? (saved ?? { ...i, reprints: (i.reprints ?? 0) + 1 }) : i)),
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'invoice.reprint', target: invoiceId }]
    }))
  },

  cancelInvoice: async (invoiceId, reason) => {
    if (live.sales) {
      const r = await call('sale.cancel', { invoiceId, reason, opKey: uid('op') })
      applySale(r)
      return r.note
    }
    const s = get()
    const inv = s.invoices.find((i) => i.id === invoiceId)!
    const note = makeNote(s, inv, 'cancel', reason, inv.lines.map((l, index) => ({ index, qty: l.qty - returnedQty(s.creditNotes, inv.id, index), restock: 'sellable' as const })), inv.payments)
    const tx = ledgerReversal(inv, note)
    moveStock(restockOf(inv, note), 1)
    set({
      creditNotes: [...s.creditNotes, note],
      invoices: s.invoices.map((i) => (i.id === invoiceId ? { ...i, status: 'cancelled', reason } : i)),
      transactions: tx ? [...s.transactions, tx] : s.transactions,
      audit: [...s.audit, { id: uid('au'), at: note.at, userId: ACTOR, action: 'invoice.cancel', target: inv.number, detail: reason }]
    })
    return note
  },

  returnInvoice: async (invoiceId, picks, refund, reason) => {
    if (live.sales) {
      const r = await call('sale.return', { invoiceId, picks: picks.filter((p) => p.qty > 0), refund: refund.filter((p) => p.amount > 0), reason, opKey: uid('op') })
      applySale(r)
      return r.note
    }
    const s = get()
    const inv = s.invoices.find((i) => i.id === invoiceId)!
    const note = makeNote(s, inv, 'return', reason, picks, refund)
    const notes = [...s.creditNotes, note]
    const all = inv.lines.every((l, index) => returnedQty(notes, inv.id, index) >= l.qty)
    const tx = ledgerReversal(inv, note)
    moveStock(restockOf(inv, note), 1)
    set({
      creditNotes: notes,
      invoices: s.invoices.map((i) => (i.id === invoiceId ? { ...i, status: all ? 'returned' : 'partially-returned' } : i)),
      transactions: tx ? [...s.transactions, tx] : s.transactions,
      audit: [...s.audit, { id: uid('au'), at: note.at, userId: ACTOR, action: 'invoice.return', target: inv.number, detail: reason }]
    })
    return note
  },

  replaceInvoice: async (originalId, draft, reason) => {
    if (live.sales) {
      // until sign-in (phase 6) every edit is the owner's, which is the manager's approval for a price under the lowest
      const products = useCatalog.getState().products
      const approved = draft.lines.map((l) => {
        const u = products.find((p) => p.id === l.productId)?.units.find((x) => x.id === l.unitId)
        return !!u && l.unitPrice < u.minPrice
      })
      const r = await call('sale.replace', { originalId, draft: saleDraft(draft, approved), reason, opKey: uid('op') })
      applySale(r)
      return r.invoice
    }
    const s = get()
    const orig = s.invoices.find((i) => i.id === originalId)!
    const note = makeNote(s, orig, 'replace', reason, orig.lines.map((l, index) => ({ index, qty: l.qty, restock: 'sellable' as const })), orig.payments)
    const creditPart = draft.payments.find((p) => p.method === 'credit')?.amount ?? 0
    const next: Invoice = {
      ...draft,
      id: uid('inv'),
      number: nextInvoiceNumber(s),
      issuedAt: nowIso(),
      status: creditPart === 0 ? 'paid' : creditPart === draft.total ? 'credit' : 'partial',
      replaces: { id: orig.id, number: orig.number },
      reason
    }
    const reversal = ledgerReversal(orig, note)
    const debt = creditTx(next)
    moveStock(restockOf(orig, note), 1)
    moveStock(next.lines, -1)
    set({
      creditNotes: [...s.creditNotes, note],
      invoices: [...s.invoices.map((i) => (i.id === originalId ? { ...i, status: 'replaced' as const, replacedBy: { id: next.id, number: next.number }, reason } : i)), next],
      transactions: [...s.transactions, ...(reversal ? [reversal] : []), ...(debt ? [debt] : [])],
      audit: [...s.audit, { id: uid('au'), at: next.issuedAt, userId: ACTOR, action: 'invoice.replace', target: orig.number, detail: `${next.number} · ${reason}` }]
    })
    return next
  },

  loadSalesFrom: async (since) => {
    const have = get().salesSince
    if (!live.sales || !have || since >= have) return
    const r = await call('sales.get', { since, before: have })
    mergeSales(r.invoices, r.creditNotes)
    set({ salesSince: since })
  },

  salesSpan: async () => {
    if (live.sales) return call('sales.span', undefined)
    const at = get()
      .invoices.map((i) => i.issuedAt)
      .sort()
    return { first: at[0] ?? null, last: at.at(-1) ?? null }
  },

  findSales: async (number, exact) => {
    if (!live.sales || !number.trim()) return
    const r = await call('sales.get', { number: number.trim(), exact })
    mergeSales(r.invoices, r.creditNotes)
  },

  addTx: async (tx) => {
    const full: AccountTx = live.accounts
      ? await call('tx.add', { accountId: tx.accountId, kind: tx.kind, amount: tx.amount, date: tx.date, method: tx.kind === 'payment' ? tx.method : undefined, note: tx.note, opKey: uid('op') })
      : { ...tx, id: uid('t'), enteredAt: nowIso() }
    set((s) => ({ transactions: [...s.transactions, full], audit: [...s.audit, { id: uid('au'), at: full.enteredAt, userId: ACTOR, action: 'tx.add', target: tx.accountId, detail: `${tx.kind} ${tx.amount}` }] }))
  },

  updateTx: async (id, patch) => {
    let saved: AccountTx | undefined
    if (live.accounts) {
      const p: OpInput<'tx.update'>['patch'] = {}
      if (patch.kind) p.kind = patch.kind
      if (patch.amount !== undefined) p.amount = patch.amount
      if (patch.date) p.date = patch.date
      if (patch.method) p.method = patch.method
      // an emptied note is sent as empty text, which clears it
      if ('note' in patch) p.note = patch.note ?? ''
      saved = await call('tx.update', { id, patch: p })
    }
    set((s) => ({
      transactions: s.transactions.map((t) => (t.id === id ? (saved ?? { ...t, ...patch }) : t)),
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'tx.edit', target: id, detail: JSON.stringify(patch) }]
    }))
  },

  deleteTx: async (id) => {
    if (live.accounts) await call('tx.delete', { id })
    set((s) => {
      const t = s.transactions.find((x) => x.id === id)
      return {
        transactions: s.transactions.filter((x) => x.id !== id),
        audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'tx.delete', target: id, detail: t ? `${t.kind} ${t.amount} ${t.date}` : undefined }]
      }
    })
  },

  addAccount: async (account, newContact) => {
    let acc: Account
    let contact: Contact | undefined
    if (live.accounts) {
      const r = await call('account.add', {
        account: { contactId: newContact ? undefined : account.contactId, type: account.type, currency: account.currency, creditLimit: account.creditLimit, openingBalance: account.openingBalance },
        newContact: newContact && contactDraft(newContact),
        opKey: uid('op')
      })
      acc = r.account
      contact = r.contact
    } else {
      contact = newContact ? { ...newContact, id: uid('c') } : undefined
      acc = { ...account, contactId: contact?.id ?? account.contactId, id: uid('a'), createdAt: nowIso() }
    }
    set((s) => ({
      contacts: contact && !s.contacts.some((c) => c.id === contact.id) ? [...s.contacts, contact] : s.contacts,
      accounts: [...s.accounts, acc],
      audit: [...s.audit, { id: uid('au'), at: acc.createdAt, userId: ACTOR, action: 'account.add', target: acc.id }]
    }))
    return acc
  },

  updateAccount: async (id, patch) => {
    let saved: Account | undefined
    if (live.accounts) {
      const p: OpInput<'account.update'>['patch'] = {}
      // a limit or opening balance taken away is sent as null, which clears it
      if ('creditLimit' in patch) p.creditLimit = patch.creditLimit ?? null
      if ('openingBalance' in patch) p.openingBalance = patch.openingBalance ?? null
      if (patch.type) p.type = patch.type
      if (patch.currency) p.currency = patch.currency
      saved = await call('account.update', { id, patch: p })
    }
    set((s) => ({
      accounts: s.accounts.map((a) => (a.id === id ? (saved ?? { ...a, ...patch }) : a)),
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'account.edit', target: id, detail: JSON.stringify(patch) }]
    }))
  },

  addAccountCategory: async (name) => {
    const c: Category = live.accounts ? await call('accountCategory.add', { name }) : { id: uid('ac'), name }
    set((s) => ({ accountCategories: [...s.accountCategories, c] }))
    return c
  },

  addReminder: async (r) => {
    const saved: Reminder = live.accounts ? await call('reminder.add', { accountId: r.accountId, at: r.at, note: r.note }) : { ...r, id: uid('r') }
    set((s) => ({ reminders: [...s.reminders, saved] }))
  },

  deleteAccount: async (id) => {
    if (live.accounts) await call('account.delete', { id })
    set((s) => {
      const acc = s.accounts.find((a) => a.id === id)
      if (!acc) return s
      return {
        accounts: s.accounts.filter((a) => a.id !== id),
        deletedAccounts: [...s.deletedAccounts, { ...acc, deletedAt: nowIso() }],
        reminders: s.reminders.map((r) => (r.accountId === id ? { ...r, done: true } : r)),
        audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'account.delete', target: id, detail: String(accountBalance(acc, s.transactions)) }]
      }
    })
  },

  updateContact: async (id, patch) => {
    const saved: Contact | undefined = live.accounts ? await call('contact.update', { id, patch: contactPatch(patch) }) : undefined
    set((s) => ({
      contacts: s.contacts.map((c) => (c.id === id ? (saved ?? { ...c, ...patch }) : c)),
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'contact.edit', target: id, detail: JSON.stringify(patch) }]
    }))
  },

  addPurchase: async (draft) => {
    if (live.purchases) {
      const r = await call('purchase.add', { supplierAccountId: draft.supplierAccountId, supplierRef: draft.supplierRef, date: draft.date, lines: draft.lines.map(lineDraft), paid: draft.paid.filter((x) => x.amount > 0), note: draft.note, opKey: uid('op') })
      applyPurchase(r)
      return r.purchase
    }
    const s = get()
    const p: Purchase = { ...draft, lines: learnContents(draft.lines), id: uid('pur'), number: nextPurchaseNumber(s.purchases), enteredAt: nowIso(), status: 'received', userId: ACTOR }
    const cat = useCatalog.getState()
    for (const l of p.lines) {
      // each product's cost follows its own «متوسط التكلفة» choice, as the database does; other currencies never mix in
      if (p.currency === 'SAR') averageCost(l)
      if (l.stockQty) cat.adjustStock(l.productId, l.stockQty)
    }
    const tx = purchaseTx(p)
    set({
      purchases: [...s.purchases, p],
      transactions: tx ? [...s.transactions, tx] : s.transactions,
      audit: [...s.audit, { id: uid('au'), at: p.enteredAt, userId: ACTOR, action: 'purchase.add', target: p.number }]
    })
    return p
  },

  cancelPurchase: async (id, reason) => {
    if (live.purchases) {
      applyPurchase(await call('purchase.cancel', { id, reason, opKey: uid('op') }))
      return
    }
    const s = get()
    const p = s.purchases.find((x) => x.id === id)
    if (!p || p.status === 'cancelled') return
    const cat = useCatalog.getState()
    for (const l of p.lines) if (l.stockQty) cat.adjustStock(l.productId, -l.stockQty)
    // the unpaid part comes back off the supplier balance, linked to the same purchase
    const reversal: AccountTx | null =
      p.credit > 0 ? { id: uid('t'), accountId: p.supplierAccountId, kind: 'payment', amount: p.credit, date: nowIso(), enteredAt: nowIso(), note: reason, ref: { type: 'purchase', number: p.number } } : null
    set({
      purchases: s.purchases.map((x) => (x.id === id ? { ...x, status: 'cancelled' as const, cancelReason: reason, cancelledAt: nowIso() } : x)),
      transactions: reversal ? [...s.transactions, reversal] : s.transactions,
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'purchase.cancel', target: p.number, detail: reason }]
    })
  },

  addVoucher: async (draft) => {
    if (live.accounts) {
      const r = await call('voucher.add', { ...draft, opKey: uid('op') })
      applyVoucher(r)
      return r.voucher
    }
    const s = get()
    const total = draft.lines.reduce((a, l) => a + l.amount, 0)
    const n = s.vouchers.filter((v) => v.kind === draft.kind).length + 1
    const paid = draft.paid.filter((p) => p.amount > 0)
    const v: Voucher = { ...draft, id: uid('vo'), number: `${draft.kind === 'payment' ? 'PV' : 'RV'}-${String(n).padStart(4, '0')}`, enteredAt: nowIso(), currency: 'SAR', total, paid: paid.length ? paid : [{ method: 'cash', amount: total }], status: 'posted', userId: ACTOR }
    // one payment entry per line, linked by the voucher's number, as the database does
    const entries = v.lines.map((l): AccountTx => ({ id: uid('t'), accountId: l.accountId, kind: 'payment', amount: l.amount, date: v.date, enteredAt: v.enteredAt, method: v.paid[0]?.method ?? 'cash', note: l.note, ref: { type: 'voucher', number: v.number } }))
    set({ vouchers: [...s.vouchers, v], transactions: [...s.transactions, ...entries], audit: [...s.audit, { id: uid('au'), at: v.enteredAt, userId: ACTOR, action: 'voucher.add', target: v.number }] })
    return v
  },

  cancelVoucher: async (id, reason) => {
    if (live.accounts) {
      applyVoucher(await call('voucher.cancel', { id, reason, opKey: uid('op') }))
      return
    }
    const s = get()
    const v = s.vouchers.find((x) => x.id === id)
    if (!v || v.status === 'cancelled') return
    const at = nowIso()
    const reversal = v.lines.map((l): AccountTx => ({ id: uid('t'), accountId: l.accountId, kind: 'debt', amount: l.amount, date: at, enteredAt: at, note: reason, ref: { type: 'voucher', number: v.number } }))
    set({
      vouchers: s.vouchers.map((x) => (x.id === id ? { ...x, status: 'cancelled' as const, cancelReason: reason, cancelledAt: at } : x)),
      transactions: [...s.transactions, ...reversal],
      audit: [...s.audit, { id: uid('au'), at, userId: ACTOR, action: 'voucher.cancel', target: v.number, detail: reason }]
    })
  },

  addPurchaseReturn: async (draft) => {
    if (live.purchases) {
      const saved = await call('purchase.return', { supplierAccountId: draft.supplierAccountId, purchaseId: draft.purchaseId, date: draft.date, lines: draft.lines.map(lineDraft), reason: draft.reason, opKey: uid('op') })
      applyPurchase(saved)
      return saved.purchaseReturn
    }
    const s = get()
    const r: PurchaseReturn = { ...draft, lines: learnContents(draft.lines), id: uid('ret'), number: nextNumber('R-', s.purchaseReturns), enteredAt: nowIso(), userId: ACTOR }
    const cat = useCatalog.getState()
    for (const l of r.lines) if (l.stockQty) cat.adjustStock(l.productId, -l.stockQty)
    set({
      purchaseReturns: [...s.purchaseReturns, r],
      transactions: [...s.transactions, returnTx(r)],
      audit: [...s.audit, { id: uid('au'), at: r.enteredAt, userId: ACTOR, action: 'purchase.return', target: r.number, detail: r.reason }]
    })
    return r
  },

  addExpense: async (draft) => {
    if (live.expenses) {
      const r = await call('expense.add', { categoryId: draft.categoryId, amount: draft.amount, method: draft.method, accountId: draft.accountId, date: draft.date, note: draft.note, opKey: uid('op') })
      set((s) => {
        const known = new Set(s.transactions.map((t) => t.id))
        return { expenses: [...s.expenses, r.expense], transactions: [...s.transactions, ...r.entries.filter((e) => !known.has(e.id))] }
      })
      return r.expense
    }
    const s = get()
    const e: Expense = { ...draft, id: uid('ex'), number: nextNumber('E-', s.expenses), enteredAt: nowIso(), userId: ACTOR }
    const tx = expenseTx(e)
    set({
      expenses: [...s.expenses, e],
      transactions: tx ? [...s.transactions, tx] : s.transactions,
      audit: [...s.audit, { id: uid('au'), at: e.enteredAt, userId: ACTOR, action: 'expense.add', target: e.number, detail: String(e.amount) }]
    })
    return e
  },

  addExpenseCategory: async (name) => {
    const c: Category = live.expenses ? await call('expenseCategory.add', { name }) : { id: uid('exc'), name }
    set((s) => ({ expenseCategories: [...s.expenseCategories, c] }))
    return c
  },

  closeShift: async (id, closing, entered) => {
    const local = get().shifts.find((x) => x.id === id)
    const closed: Shift = live.sales
      ? await call('shift.close', { shiftId: id, entered, note: closing.note, opKey: uid('op') })
      : { ...local!, closedAt: nowIso(), closing: { ...closing, closedBy: ACTOR } }
    set((s) => ({
      shifts: s.shifts.map((x) => (x.id === id ? closed : x)),
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'shift.close', target: id, detail: String(closed.closing?.difference ?? closing.difference) }]
    }))
    return closed
  },

  correctClosing: async (id, counted, reason) => {
    if (live.sales) {
      const fixed = await call('shift.correct', { shiftId: id, counted, reason, opKey: uid('op') })
      set((s) => ({ shifts: s.shifts.map((x) => (x.id === id ? fixed : x)) }))
      return
    }
    set((s) => {
      const closing = s.shifts.find((x) => x.id === id)?.closing
      if (!closing) return {}
      const total = counted.cash + counted.mada + counted.transfer
      const fix: ClosingCorrection = { id: uid('cc'), at: nowIso(), by: ACTOR, reason, counted, total, difference: total + adjustNet(closing.adjust) - closing.expected }
      return {
        shifts: s.shifts.map((x) => (x.id === id ? { ...x, closing: { ...closing, corrections: [...(closing.corrections ?? []), fix] } } : x)),
        audit: [...s.audit, { id: uid('au'), at: fix.at, userId: ACTOR, action: 'shift.correct', target: id, detail: reason }]
      }
    })
  },

  openShift: async (openingFloat) => {
    if (live.sales) {
      // the new one is the shift taking money now
      const shifts = await call('shift.open', { openingFloat, opKey: uid('op') })
      set({ shifts })
      return currentShiftOf(shifts)!
    }
    const at = new Date()
    const shift: Shift = { id: uid('s'), userId: ACTOR, openedAt: at.toISOString(), openingFloat, businessDate: at.toISOString().slice(0, 10) }
    set((s) => ({ shifts: [...s.shifts, shift], audit: [...s.audit, { id: uid('au'), at: shift.openedAt, userId: ACTOR, action: 'shift.open', target: shift.id }] }))
    return shift
  },

  addContact: async (c) => {
    const contact: Contact = live.accounts ? await call('contact.add', { ...contactDraft(c), opKey: uid('op') }) : { ...c, id: uid('c') }
    set((s) => ({ contacts: [...s.contacts, contact], audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'contact.add', target: contact.id }] }))
    return contact
  },

  addEmployee: async (e) => {
    if (live.payroll) {
      const { id: _id, frequency: _f, ...draft } = { id: '', ...e }
      const r = await call('employee.add', { ...draft, opKey: uid('op') })
      set((s) => {
        const known = new Set(s.payroll.map((p) => p.id))
        // a first salary due today is recorded at once
        return { employees: [...s.employees, r.employee], payroll: [...s.payroll, ...r.entries.filter((p) => !known.has(p.id))] }
      })
      refreshUsers()
      return r.employee
    }
    const emp: Employee = { ...e, id: uid('e') }
    set((s) => ({ employees: [...s.employees, emp], audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'employee.add', target: emp.id }] }))
    // if the first salary is due today it is recorded at once
    await get().ensureAccruals()
    return emp
  },

  updateEmployee: async (id, patch) => {
    if (live.payroll) {
      const saved = await call('employee.update', { id, patch: employeePatch(patch) })
      set((s) => ({ employees: s.employees.map((e) => (e.id === id ? saved : e)) }))
      if ('userId' in patch) refreshUsers()
      return saved
    }
    set((s) => ({
      employees: s.employees.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'employee.edit', target: id, detail: JSON.stringify(patch) }]
    }))
    return get().employees.find((e) => e.id === id)!
  },

  addPayroll: async (e) => {
    if (live.payroll) {
      if (e.kind === 'accrual') throw new Error('Salaries are recorded on their pay day, not by hand')
      const saved = await call('payroll.add', { employeeId: e.employeeId, kind: e.kind, amount: e.amount, date: e.date, method: e.method, note: e.note, opKey: uid('op') })
      set((s) => ({ payroll: [...s.payroll, saved] }))
      return
    }
    set((s) => {
      const full: PayrollEntry = { ...e, id: uid('pe'), enteredAt: nowIso() }
      return { payroll: [...s.payroll, full], audit: [...s.audit, { id: uid('au'), at: full.enteredAt, userId: ACTOR, action: 'payroll.add', target: e.employeeId, detail: `${e.kind} ${e.amount}` }] }
    })
  },

  ensureAccruals: async () => {
    if (live.payroll) {
      const r = await call('payroll.accrue', undefined)
      if (r.payroll) set({ payroll: r.payroll })
      return r.added
    }
    const s = get()
    const due = accrualsDue(s.employees, s.payroll)
    if (!due.length) return 0
    const at = nowIso()
    set({ payroll: [...s.payroll, ...due.map((a) => ({ ...a, id: uid('pe'), enteredAt: at }))] })
    return due.length
  },

  adjustStock: async (items) => {
    if (live.purchases) {
      const r = await call('stock.adjust', { items, opKey: uid('op') })
      useCatalog.getState().setStock(r.stock)
      set((s) => ({ stockMoves: [...s.stockMoves, ...r.moves] }))
      return
    }
    const at = nowIso()
    const moves: StockMove[] = items.map((m) => ({ ...m, id: uid('sm'), at, userId: ACTOR }))
    for (const m of moves) {
      // an untracked product starts counting from its first count, as the database does (step 14)
      const untracked = useCatalog.getState().products.find((p) => p.id === m.productId)?.stock === null
      if (untracked) useCatalog.getState().setStock([{ productId: m.productId, stock: m.qty }])
      else useCatalog.getState().adjustStock(m.productId, m.qty)
    }
    const recorded = moves.filter((m) => m.qty !== 0)
    set((s) => ({ stockMoves: [...s.stockMoves, ...recorded], audit: [...s.audit, ...moves.map((m) => ({ id: uid('au'), at, userId: ACTOR, action: 'stock.adjust' as const, target: m.productId, detail: `${m.qty} ${m.reason}` }))] }))
  },
  updateReminder: async (id, patch) => {
    const p: OpInput<'reminder.update'>['patch'] = {}
    if (patch.at) p.at = patch.at
    if (patch.note !== undefined) p.note = patch.note
    if (patch.done !== undefined) p.done = patch.done
    const saved: Reminder | undefined = live.accounts ? await call('reminder.update', { id, patch: p }) : undefined
    set((s) => ({ reminders: s.reminders.map((r) => (r.id === id ? (saved ?? { ...r, ...patch }) : r)) }))
  }
}))

/** a sale or an edited invoice as the database takes it: it prices the lines again and works out the totals */
function saleDraft(inv: Pick<Invoice, 'lines' | 'discount' | 'customerAccountId' | 'payments'>, approved: boolean[]): SaleDraft {
  return {
    lines: inv.lines.map((l, i) => ({ productId: l.productId, unitId: l.unitId ?? '', qty: l.qty, unitPrice: l.unitPrice, note: l.note, approvedBelowMin: approved[i] || undefined })),
    discount: inv.discount,
    customerAccountId: inv.customerAccountId,
    payments: inv.payments.filter((p) => p.amount > 0)
  }
}

/** shows what the database saved: the documents, the entries on the customer's account, and the new stock */
function applySale(r: SaleResult & { invoice?: Invoice; original?: Invoice; note?: CreditNote }) {
  useCatalog.getState().setStock(r.stock)
  useDb.setState((s) => {
    let invoices = s.invoices
    for (const inv of [r.original, r.invoice]) if (inv) invoices = invoices.some((x) => x.id === inv.id) ? invoices.map((x) => (x.id === inv.id ? inv : x)) : [...invoices, inv]
    const creditNotes = r.note && !s.creditNotes.some((n) => n.id === r.note!.id) ? [...s.creditNotes, r.note] : s.creditNotes
    const known = new Set(s.transactions.map((t) => t.id))
    // the next number follows the one the database just gave out
    const after = r.invoice ? Number(r.invoice.number) + 1 : 0
    const nextInvoiceNo = s.nextInvoiceNo !== null && after > Number(s.nextInvoiceNo) ? String(after).padStart(6, '0') : s.nextInvoiceNo
    return { invoices, creditNotes, nextInvoiceNo, salesVersion: s.salesVersion + 1, transactions: [...s.transactions, ...r.entries.filter((e) => !known.has(e.id))] }
  })
}

/** older sales brought from the database join the ones on screen, kept in the order they were issued */
function mergeSales(invoices: Invoice[], creditNotes: CreditNote[]) {
  useDb.setState((s) => {
    const have = new Set(s.invoices.map((i) => i.id))
    const fresh = invoices.filter((i) => !have.has(i.id))
    const haveNotes = new Set(s.creditNotes.map((n) => n.id))
    const freshNotes = creditNotes.filter((n) => !haveNotes.has(n.id))
    if (!fresh.length && !freshNotes.length) return {}
    return {
      invoices: fresh.length ? [...s.invoices, ...fresh].sort((a, b) => a.issuedAt.localeCompare(b.issuedAt) || a.number.localeCompare(b.number)) : s.invoices,
      creditNotes: freshNotes.length ? [...s.creditNotes, ...freshNotes].sort((a, b) => a.at.localeCompare(b.at)) : s.creditNotes
    }
  })
}

/** only what is being changed; a detail taken away is sent as empty text, and an unlinked sign-in account as null */
function employeePatch(patch: Partial<Employee>): Partial<EmployeeDraft> {
  const out: Partial<EmployeeDraft> = {}
  if (patch.name !== undefined) out.name = patch.name
  if (patch.salary !== undefined) out.salary = patch.salary
  if (patch.startDate) out.startDate = patch.startDate
  if (patch.firstPayDate) out.firstPayDate = patch.firstPayDate
  if (patch.status) out.status = patch.status
  if (patch.pauses) out.pauses = patch.pauses
  for (const k of ['phone', 'jobTitle', 'idNumber', 'note'] as const) if (k in patch) out[k] = patch[k] ?? ''
  if ('userId' in patch) out.userId = patch.userId ?? null
  return out
}

/** the people of the shop again, after an employee was linked to a sign-in account */
function refreshUsers(): void {
  call('users.get', undefined)
    .then((r) => useDb.setState({ users: r.users, actingUserId: r.actingUserId }))
    .catch(() => undefined)
}

const lineDraft = (l: PurchaseLineTyped): PurchaseLineDraft => ({ productId: l.productId, unitId: l.unitId, qty: l.qty, cost: l.cost, gross: l.gross, factor: l.factor })

/** browser preview: a unit's content typed on a purchase is kept on the product, as the database does */
function learnContents(lines: PurchaseLineTyped[]): PurchaseLine[] {
  const cat = useCatalog.getState()
  return lines.map(({ factor, ...l }) => {
    if (factor) cat.updateUnit(l.productId, l.unitId, { factor })
    return l
  })
}

/** shows what the database saved for a purchase, its cancellation or a return: the document, the supplier's entries, the products */
/** a voucher saved or cancelled by the database: the voucher as it is now, plus the entries it put on the accounts */
function applyVoucher(r: { voucher: Voucher; entries: AccountTx[] }) {
  useDb.setState((s) => {
    const known = new Set(s.transactions.map((t) => t.id))
    const v = r.voucher
    return {
      vouchers: s.vouchers.some((x) => x.id === v.id) ? s.vouchers.map((x) => (x.id === v.id ? v : x)) : [...s.vouchers, v],
      transactions: [...s.transactions, ...r.entries.filter((e) => !known.has(e.id))]
    }
  })
}

function applyPurchase(r: PurchaseResult & { purchase?: Purchase; purchaseReturn?: PurchaseReturn }) {
  useCatalog.getState().setProducts(r.products)
  useDb.setState((s) => {
    const known = new Set(s.transactions.map((t) => t.id))
    const { purchase: p, purchaseReturn: ret } = r
    return {
      purchases: !p ? s.purchases : s.purchases.some((x) => x.id === p.id) ? s.purchases.map((x) => (x.id === p.id ? p : x)) : [...s.purchases, p],
      purchaseReturns: !ret || s.purchaseReturns.some((x) => x.id === ret.id) ? s.purchaseReturns : [...s.purchaseReturns, ret],
      transactions: [...s.transactions, ...r.entries.filter((e) => !known.has(e.id))]
    }
  })
}

/** everyone who uses the app (names on invoices, closings, reports) */
export const allUsers = (): User[] => useDb.getState().users
export const userName = (id: string | undefined): string => (id ? (allUsers().find((u) => u.id === id)?.name ?? '') : '')

/** the shift taking money now: the latest one opened that is neither closed nor ended by a newer one */
export const currentShiftOf = (shifts: Shift[]): Shift | undefined =>
  shifts.filter((s) => !s.closedAt && !s.endedAt).reduce<Shift | undefined>((a, s) => (!a || s.openedAt > a.openedAt ? s : a), undefined)

/** where "today" starts on the screens: when the current shift opened, else at midnight */
export function dayStartOf(shifts: Shift[]): number {
  const s = currentShiftOf(shifts)
  if (s) return new Date(s.openedAt).getTime()
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** an earlier business day still waiting for its closing: an older open shift, or the current one when it began on an earlier day */
export function olderOpenShift(shifts: Shift[], today: string): Shift | undefined {
  const open = shifts.filter((s) => !s.closedAt).sort((a, b) => a.openedAt.localeCompare(b.openedAt))
  const current = open.at(-1)
  return open.find((s) => s !== current) ?? (current && current.businessDate < today ? current : undefined)
}

/** a contact as the database takes it: optional details left empty are sent as empty text */
function contactDraft(c: Omit<Contact, 'id'>): ContactDraft {
  return { name: c.name, kind: c.kind, categoryId: c.categoryId, phone: c.phone ?? '', email: c.email ?? '', vatNumber: c.vatNumber ?? '', note: c.note ?? '' }
}

/** only the fields being changed; a detail taken away is sent as empty text, which clears it */
function contactPatch(patch: Partial<Contact>): Partial<ContactDraft> {
  const out: Partial<ContactDraft> = {}
  if (patch.name !== undefined) out.name = patch.name
  if (patch.kind) out.kind = patch.kind
  if (patch.categoryId) out.categoryId = patch.categoryId
  for (const k of ['phone', 'email', 'vatNumber', 'note'] as const) if (k in patch) out[k] = patch[k] ?? ''
  return out
}

// demo history: the business days before yesterday, already closed (their figures come from the demo sales)
useDb.setState((s) => ({ shifts: [...demoClosings(s), ...s.shifts] }))

function makeNote(
  s: DbState,
  inv: Invoice,
  kind: CreditNoteKind,
  reason: string,
  picks: ReturnPick[],
  refund: InvoicePayment[]
): CreditNote {
  const lines: CreditNoteLine[] = picks
    .filter((p) => p.qty > 0)
    .map((p) => {
      const l = inv.lines[p.index]
      const share = p.qty / l.qty
      // the customer gets back what they paid for that quantity: gross after its discount share
      const gross = Math.round((l.gross - l.discount) * share)
      const net = Math.round(l.net * share)
      return { index: p.index, qty: p.qty, gross, net, tax: gross - net, restock: p.restock }
    })
  const total = lines.reduce((a, l) => a + l.gross, 0)
  const net = lines.reduce((a, l) => a + l.net, 0)
  return { id: uid('cn'), number: cnNumber(s.creditNotes), kind, invoiceId: inv.id, invoiceNumber: inv.number, at: nowIso(), userId: ACTOR, reason, lines, net, tax: total - net, total, refund: refund.filter((p) => p.amount > 0) }
}

/** quantity of an invoice line already given back by earlier credit notes */
export function returnedQty(notes: CreditNote[], invoiceId: string, index: number): number {
  let q = 0
  for (const n of notes) if (n.invoiceId === invoiceId) for (const l of n.lines) if (l.index === index) q += l.qty
  return q
}

/** balance = opening balance + debts − payments (Tijarty rule) */
export function accountBalance(account: Account, txs: AccountTx[]): Halalas {
  let b = account.openingBalance?.amount ?? 0
  for (const t of txs) if (t.accountId === account.id) b += t.kind === 'debt' ? t.amount : -t.amount
  return b
}

export function lastActivity(account: Account, txs: AccountTx[]): string {
  // an opening balance carries a day only: read it as that local day
  let last = account.openingBalance ? new Date(account.openingBalance.date + 'T00:00:00').toISOString() : account.createdAt
  for (const t of txs) if (t.accountId === account.id && t.date > last) last = t.date
  return last
}

export const contactOf = (account: Account): Contact => useDb.getState().contacts.find((c) => c.id === account.contactId)!
export const accountById = (id: string | null | undefined): Account | undefined => (id ? useDb.getState().accounts.find((a) => a.id === id) : undefined)
/** the number the next invoice will take: the database's own counter in the desktop app */
export const nextInvoiceNumber = (s: Pick<DbState, 'nextInvoiceNo' | 'invoices'>) => s.nextInvoiceNo ?? String(s.invoices.length + 1).padStart(6, '0')
const nextNumber = (prefix: string, list: { number: string }[]) => `${prefix}${String(Math.max(0, ...list.map((x) => Number(x.number.slice(prefix.length)) || 0)) + 1).padStart(4, '0')}`
export const nextPurchaseNumber = (list: Purchase[]) => `P-${String(Math.max(0, ...list.map((p) => Number(p.number.slice(2)) || 0)) + 1).padStart(4, '0')}`
/** any account, including deleted ones (for names on old documents) */
export const anyAccount = (id: string | null | undefined): Account | undefined => {
  if (!id) return undefined
  const s = useDb.getState()
  return s.accounts.find((a) => a.id === id) ?? s.deletedAccounts.find((a) => a.id === id)
}

/**
 * An employee's account the way the owner reads it: salaries and bonuses are
 * negative (owed by the shop), payments, advances and deductions positive.
 * Negative = we owe the employee; 0 = settled.
 */
export function employeeBalance(employeeId: string, entries: PayrollEntry[]): Halalas {
  let b = 0
  for (const p of entries) if (p.employeeId === employeeId) b += signedAmount(p)
  return b
}
