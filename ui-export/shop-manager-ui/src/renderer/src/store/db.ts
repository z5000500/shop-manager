import { create } from 'zustand'
import * as demo from '@/data/demo'
import type { Account, AccountTx, Bilingual, Category, ClosingCorrection, Contact, CreditNote, CreditNoteKind, CreditNoteLine, Employee, Expense, Invoice, InvoicePayment, PayrollEntry, Purchase, PurchaseLine, PurchaseReturn, Reminder, Shift, StockMove } from '@/data/types'
import { round, type Halalas } from '@/lib/money'
import { weightedCost } from '../../../shared/costing'
import { purchases as demoPurchases, purchaseReturns as demoReturns } from '@/data/demoPurchases'
import { expenseCategories as demoExpenseCategories, expenses as demoExpenses } from '@/data/demoExpenses'
import { employees as demoEmployees, payroll as demoPayroll } from '@/data/demoPayroll'
import { demoClosings } from '@/data/demoClosings'
import { adjustNet } from '@/features/closing/calc'
import { accrualsDue, signedAmount } from '@/lib/payroll'
import { baseQty, useCatalog } from './catalog'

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
  target: string
  detail?: string
}

let seq = 0
const uid = (p: string) => `${p}-${Date.now().toString(36)}${(seq++).toString(36)}`
const nowIso = () => new Date().toISOString()

interface DbState {
  invoices: Invoice[]
  creditNotes: CreditNote[]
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

  addInvoice: (inv: Invoice) => void
  reprint: (invoiceId: string) => void
  cancelInvoice: (invoiceId: string, reason: string) => CreditNote
  returnInvoice: (invoiceId: string, picks: ReturnPick[], refund: InvoicePayment[], reason: string) => CreditNote
  replaceInvoice: (originalId: string, draft: Omit<Invoice, 'id' | 'number' | 'issuedAt' | 'status'>, reason: string) => Invoice

  addTx: (tx: Omit<AccountTx, 'id' | 'enteredAt'>) => void
  updateTx: (id: string, patch: Partial<AccountTx>) => void
  deleteTx: (id: string) => void

  addAccount: (account: Omit<Account, 'id' | 'createdAt'>, newContact?: Omit<Contact, 'id'>) => Account
  updateAccount: (id: string, patch: Partial<Account>) => void
  addAccountCategory: (name: Bilingual) => Category

  addReminder: (r: Omit<Reminder, 'id'>) => void
  updateReminder: (id: string, patch: Partial<Reminder>) => void

  deleteAccount: (id: string) => void
  updateContact: (id: string, patch: Partial<Contact>) => void
  addPurchase: (draft: Omit<Purchase, 'id' | 'number' | 'enteredAt' | 'status' | 'userId'>) => Purchase
  cancelPurchase: (id: string, reason: string) => void
  addStockMove: (move: Omit<StockMove, 'id' | 'at' | 'userId'>) => void
  addPurchaseReturn: (draft: Omit<PurchaseReturn, 'id' | 'number' | 'enteredAt' | 'userId'>) => PurchaseReturn
  addExpense: (draft: Omit<Expense, 'id' | 'number' | 'enteredAt' | 'userId'>) => Expense
  addExpenseCategory: (name: Bilingual) => Category
  closeShift: (id: string, closing: Omit<NonNullable<Shift['closing']>, 'closedBy'>) => void
  /** a documented correction of a closed day; the original closing is never overwritten */
  correctClosing: (id: string, counted: ClosingCorrection['counted'], reason: string) => void
  openShift: (openingFloat: Halalas) => Shift
  addContact: (c: Omit<Contact, 'id'>) => Contact
  addEmployee: (e: Omit<Employee, 'id'>) => Employee
  updateEmployee: (id: string, patch: Partial<Employee>) => void
  addPayroll: (e: Omit<PayrollEntry, 'id' | 'enteredAt'>) => void
  /** record every salary whose pay day has come and that is not recorded yet */
  ensureAccruals: () => number
}

export type ReturnPick = { index: number; qty: number; restock: CreditNoteLine['restock'] }

/** one debt for the unpaid part of a purchase, linked to it by number */
function purchaseTx(p: Purchase): AccountTx | null {
  if (p.credit <= 0) return null
  return { id: `t-pur-${p.id}`, accountId: p.supplierAccountId, kind: 'debt', amount: p.credit, date: p.date, enteredAt: p.enteredAt, ref: { type: 'purchase', number: p.number } }
}

/** sales take stock out, sellable returns put it back (base units; unknown contents are skipped) */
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
  invoices: demo.invoices,
  creditNotes: [],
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
  stockMoves: [],
  deletedAccounts: [],
  purchaseReturns: demoReturns,
  expenses: demoExpenses,
  expenseCategories: demoExpenseCategories,
  shifts: [demo.unclosedShift, demo.currentShift],
  employees: demoEmployees,
  payroll: [...demoPayroll, ...accrualsDue(demoEmployees, demoPayroll).map((a, i) => ({ ...a, id: `pa${i}`, enteredAt: a.date }))],
  audit: [],

  addInvoice: (inv) =>
    set((s) => {
      moveStock(inv.lines, -1)
      const tx = creditTx(inv)
      return { invoices: [...s.invoices, inv], transactions: tx ? [...s.transactions, tx] : s.transactions }
    }),

  reprint: (invoiceId) =>
    set((s) => ({
      invoices: s.invoices.map((i) => (i.id === invoiceId ? { ...i, reprints: (i.reprints ?? 0) + 1 } : i)),
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'invoice.reprint', target: invoiceId }]
    })),

  cancelInvoice: (invoiceId, reason) => {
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

  returnInvoice: (invoiceId, picks, refund, reason) => {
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

  replaceInvoice: (originalId, draft, reason) => {
    const s = get()
    const orig = s.invoices.find((i) => i.id === originalId)!
    const note = makeNote(s, orig, 'replace', reason, orig.lines.map((l, index) => ({ index, qty: l.qty, restock: 'sellable' as const })), orig.payments)
    const creditPart = draft.payments.find((p) => p.method === 'credit')?.amount ?? 0
    const next: Invoice = {
      ...draft,
      id: uid('inv'),
      number: nextInvoiceNumber(s.invoices),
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

  addTx: (tx) =>
    set((s) => {
      const full: AccountTx = { ...tx, id: uid('t'), enteredAt: nowIso() }
      return { transactions: [...s.transactions, full], audit: [...s.audit, { id: uid('au'), at: full.enteredAt, userId: ACTOR, action: 'tx.add', target: tx.accountId, detail: `${tx.kind} ${tx.amount}` }] }
    }),

  updateTx: (id, patch) =>
    set((s) => ({
      transactions: s.transactions.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'tx.edit', target: id, detail: JSON.stringify(patch) }]
    })),

  deleteTx: (id) =>
    set((s) => {
      const t = s.transactions.find((x) => x.id === id)
      return {
        transactions: s.transactions.filter((x) => x.id !== id),
        audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'tx.delete', target: id, detail: t ? `${t.kind} ${t.amount} ${t.date}` : undefined }]
      }
    }),

  addAccount: (account, newContact) => {
    const s = get()
    let contacts = s.contacts
    let contactId = account.contactId
    if (newContact) {
      const c: Contact = { ...newContact, id: uid('c') }
      contacts = [...contacts, c]
      contactId = c.id
    }
    const acc: Account = { ...account, contactId, id: uid('a'), createdAt: nowIso() }
    set({ contacts, accounts: [...s.accounts, acc], audit: [...s.audit, { id: uid('au'), at: acc.createdAt, userId: ACTOR, action: 'account.add', target: acc.id }] })
    return acc
  },

  updateAccount: (id, patch) =>
    set((s) => ({
      accounts: s.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)),
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'account.edit', target: id, detail: JSON.stringify(patch) }]
    })),

  addAccountCategory: (name) => {
    const c: Category = { id: uid('ac'), name }
    set((s) => ({ accountCategories: [...s.accountCategories, c] }))
    return c
  },

  addReminder: (r) => set((s) => ({ reminders: [...s.reminders, { ...r, id: uid('r') }] })),

  deleteAccount: (id) =>
    set((s) => {
      const acc = s.accounts.find((a) => a.id === id)
      if (!acc) return s
      return {
        accounts: s.accounts.filter((a) => a.id !== id),
        deletedAccounts: [...s.deletedAccounts, { ...acc, deletedAt: nowIso() }],
        reminders: s.reminders.map((r) => (r.accountId === id ? { ...r, done: true } : r)),
        audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'account.delete', target: id, detail: String(accountBalance(acc, s.transactions)) }]
      }
    }),

  updateContact: (id, patch) =>
    set((s) => ({
      contacts: s.contacts.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'contact.edit', target: id, detail: JSON.stringify(patch) }]
    })),

  addPurchase: (draft) => {
    const s = get()
    const p: Purchase = { ...draft, id: uid('pur'), number: nextPurchaseNumber(s.purchases), enteredAt: nowIso(), status: 'received', userId: ACTOR }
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

  cancelPurchase: (id, reason) => {
    const s = get()
    const p = s.purchases.find((x) => x.id === id)
    if (!p || p.status === 'cancelled') return
    const cat = useCatalog.getState()
    for (const l of p.lines) if (l.stockQty) cat.adjustStock(l.productId, -l.stockQty)
    // the unpaid part comes back off the supplier balance, linked to the same purchase
    const reversal: AccountTx | null =
      p.credit > 0 ? { id: uid('t'), accountId: p.supplierAccountId, kind: 'payment', amount: p.credit, date: nowIso(), enteredAt: nowIso(), note: reason, ref: { type: 'purchase', number: p.number } } : null
    set({
      purchases: s.purchases.map((x) => (x.id === id ? { ...x, status: 'cancelled' as const, cancelReason: reason } : x)),
      transactions: reversal ? [...s.transactions, reversal] : s.transactions,
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'purchase.cancel', target: p.number, detail: reason }]
    })
  },

  addPurchaseReturn: (draft) => {
    const s = get()
    const r: PurchaseReturn = { ...draft, id: uid('ret'), number: nextNumber('R-', s.purchaseReturns), enteredAt: nowIso(), userId: ACTOR }
    const cat = useCatalog.getState()
    for (const l of r.lines) if (l.stockQty) cat.adjustStock(l.productId, -l.stockQty)
    set({
      purchaseReturns: [...s.purchaseReturns, r],
      transactions: [...s.transactions, returnTx(r)],
      audit: [...s.audit, { id: uid('au'), at: r.enteredAt, userId: ACTOR, action: 'purchase.return', target: r.number, detail: r.reason }]
    })
    return r
  },

  addExpense: (draft) => {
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

  addExpenseCategory: (name) => {
    const c: Category = { id: uid('exc'), name }
    set((s) => ({ expenseCategories: [...s.expenseCategories, c] }))
    return c
  },

  closeShift: (id, closing) =>
    set((s) => ({
      shifts: s.shifts.map((x) => (x.id === id ? { ...x, closedAt: nowIso(), closing: { ...closing, closedBy: ACTOR } } : x)),
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'shift.close', target: id, detail: String(closing.difference) }]
    })),

  correctClosing: (id, counted, reason) =>
    set((s) => {
      const closing = s.shifts.find((x) => x.id === id)?.closing
      if (!closing) return {}
      const total = counted.cash + counted.mada + counted.transfer
      const fix: ClosingCorrection = { id: uid('cc'), at: nowIso(), by: ACTOR, reason, counted, total, difference: total + adjustNet(closing.adjust) - closing.expected }
      return {
        shifts: s.shifts.map((x) => (x.id === id ? { ...x, closing: { ...closing, corrections: [...(closing.corrections ?? []), fix] } } : x)),
        audit: [...s.audit, { id: uid('au'), at: fix.at, userId: ACTOR, action: 'shift.correct', target: id, detail: reason }]
      }
    }),

  openShift: (openingFloat) => {
    const at = new Date()
    const shift: Shift = { id: uid('s'), userId: ACTOR, openedAt: at.toISOString(), openingFloat, businessDate: at.toISOString().slice(0, 10) }
    set((s) => ({ shifts: [...s.shifts, shift], audit: [...s.audit, { id: uid('au'), at: shift.openedAt, userId: ACTOR, action: 'shift.open', target: shift.id }] }))
    return shift
  },

  addContact: (c) => {
    const contact: Contact = { ...c, id: uid('c') }
    set((s) => ({ contacts: [...s.contacts, contact], audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'contact.add', target: contact.id }] }))
    return contact
  },

  addEmployee: (e) => {
    const emp: Employee = { ...e, id: uid('e') }
    set((s) => ({ employees: [...s.employees, emp], audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'employee.add', target: emp.id }] }))
    // if the first salary is due today it is recorded at once
    get().ensureAccruals()
    return emp
  },

  updateEmployee: (id, patch) =>
    set((s) => ({
      employees: s.employees.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      audit: [...s.audit, { id: uid('au'), at: nowIso(), userId: ACTOR, action: 'employee.edit', target: id, detail: JSON.stringify(patch) }]
    })),

  addPayroll: (e) =>
    set((s) => {
      const full: PayrollEntry = { ...e, id: uid('pe'), enteredAt: nowIso() }
      return { payroll: [...s.payroll, full], audit: [...s.audit, { id: uid('au'), at: full.enteredAt, userId: ACTOR, action: 'payroll.add', target: e.employeeId, detail: `${e.kind} ${e.amount}` }] }
    }),

  ensureAccruals: () => {
    const s = get()
    const due = accrualsDue(s.employees, s.payroll)
    if (!due.length) return 0
    const at = nowIso()
    set({ payroll: [...s.payroll, ...due.map((a) => ({ ...a, id: uid('pe'), enteredAt: at }))] })
    return due.length
  },

  addStockMove: (move) => {
    const m: StockMove = { ...move, id: uid('sm'), at: nowIso(), userId: ACTOR }
    useCatalog.getState().adjustStock(m.productId, m.qty)
    set((s) => ({ stockMoves: [...s.stockMoves, m], audit: [...s.audit, { id: uid('au'), at: m.at, userId: ACTOR, action: 'stock.adjust', target: m.productId, detail: `${m.qty} ${m.reason}` }] }))
  },
  updateReminder: (id, patch) => set((s) => ({ reminders: s.reminders.map((r) => (r.id === id ? { ...r, ...patch } : r)) }))
}))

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
export const nextInvoiceNumber = (invoices: Invoice[]) => String(invoices.length + 1).padStart(6, '0')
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
