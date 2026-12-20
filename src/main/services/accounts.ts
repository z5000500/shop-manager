import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { normalizeArabic } from '../../shared/arabic'
import type { Account, AccountTx, Bilingual, Category, Contact, CurrencyCode, Reminder } from '../../shared/types'
import * as t from '../db/schema'
import { audit, inTx, iso, newId, notFound, notFuture, once, positive, refuse, shiftForDated, type Ctx, type Tx } from './context'

/**
 * Tijarty, inside the shop: a contact can have a creditor account (we owe
 * them) and a debtor account (they owe us), never netted. Each account holds
 * debts and payments only; its balance = opening balance + debts − payments.
 * Entries made by sales, purchases and expenses belong to their document and
 * change only with it.
 */

type AccountRow = typeof t.accounts.$inferSelect
type TxRow = typeof t.accountTx.$inferSelect

export const accountOut = (a: AccountRow): Account => ({
  id: a.id,
  contactId: a.contactId,
  type: a.type,
  currency: a.currency as CurrencyCode,
  creditLimit: a.creditLimit ?? undefined,
  openingBalance: a.openingAmount === null ? undefined : { amount: a.openingAmount, date: a.openingDate ?? a.createdAt.slice(0, 10) },
  createdAt: a.createdAt,
  deletedAt: a.deletedAt ?? undefined
})

export const txOut = (x: TxRow): AccountTx => ({
  id: x.id,
  accountId: x.accountId,
  kind: x.kind,
  amount: x.amount,
  date: x.date,
  enteredAt: x.enteredAt,
  method: x.method ?? undefined,
  note: x.note ?? undefined,
  ref: x.refType && x.refNumber ? { type: x.refType, number: x.refNumber } : undefined
})

export const contactOut = (c: typeof t.contacts.$inferSelect): Contact => ({
  id: c.id,
  name: c.name,
  kind: c.kind,
  phone: c.phone ?? undefined,
  email: c.email ?? undefined,
  vatNumber: c.vatNumber ?? undefined,
  categoryId: c.categoryId,
  note: c.note ?? undefined
})

const reminderOut = (r: typeof t.reminders.$inferSelect): Reminder => ({ id: r.id, accountId: r.accountId, at: r.at, note: r.note, done: r.done || undefined })

export function getAccounts(ctx: Ctx) {
  const db = ctx.db
  const all = db.select().from(t.accounts).orderBy(asc(t.accounts.createdAt)).all()
  return {
    contacts: db.select().from(t.contacts).orderBy(asc(t.contacts.createdAt)).all().map(contactOut),
    accounts: all.filter((a) => !a.deletedAt).map(accountOut),
    /** deleted accounts stay so old invoices and the audit log can still name them */
    deletedAccounts: all.filter((a) => a.deletedAt).map(accountOut),
    accountCategories: db
      .select()
      .from(t.accountCategories)
      .orderBy(asc(t.accountCategories.createdAt))
      .all()
      .map((c): Category => ({ id: c.id, name: { ar: c.nameAr, en: c.nameEn } })),
    transactions: db.select().from(t.accountTx).where(isNull(t.accountTx.deletedAt)).orderBy(asc(t.accountTx.date)).all().map(txOut),
    reminders: db.select().from(t.reminders).orderBy(asc(t.reminders.at)).all().map(reminderOut)
  }
}

export const contactById = (ctx: Ctx, id: string): Contact => contactOut(ctx.db.select().from(t.contacts).where(eq(t.contacts.id, id)).get() ?? notFound('The contact'))

/* ------------------------------ balances ------------------------------ */

/** recounts an account's balance from its entries, inside the transaction that changed them */
export function refreshBalance(tx: Tx, accountId: string): number {
  const a = tx.select().from(t.accounts).where(eq(t.accounts.id, accountId)).get() ?? notFound('The account')
  const sums = tx
    .select({
      debts: sql<number>`coalesce(sum(case when ${t.accountTx.kind} = 'debt' then ${t.accountTx.amount} end), 0)`,
      payments: sql<number>`coalesce(sum(case when ${t.accountTx.kind} = 'payment' then ${t.accountTx.amount} end), 0)`
    })
    .from(t.accountTx)
    .where(and(eq(t.accountTx.accountId, accountId), isNull(t.accountTx.deletedAt)))
    .get()!
  const balance = (a.openingAmount ?? 0) + sums.debts - sums.payments
  tx.update(t.accounts).set({ balance }).where(eq(t.accounts.id, accountId)).run()
  return balance
}

function liveAccount(tx: Tx, id: string): AccountRow {
  const a = tx.select().from(t.accounts).where(eq(t.accounts.id, id)).get() ?? notFound('The account')
  if (a.deletedAt) refuse('This account was deleted')
  return a
}

/**
 * The one entry a document puts on an account (a sale on credit, the unpaid
 * part of a purchase, a purchase return, an expense on credit, a credit note).
 */
export function postDocumentEntry(
  tx: Tx,
  ctx: Ctx,
  e: {
    accountId: string
    kind: 'debt' | 'payment'
    amount: number
    date: string
    refType: (typeof t.TX_REFS)[number]
    refId: string
    refNumber: string
    note?: string
    /** money that actually moved (a voucher): how, and in which shift, so the closing counts it */
    method?: (typeof t.PAY_METHODS)[number]
    shiftId?: string | null
  }
): void {
  if (e.amount <= 0) return
  liveAccount(tx, e.accountId)
  tx.insert(t.accountTx)
    .values({ id: newId(), accountId: e.accountId, kind: e.kind, amount: e.amount, date: e.date, enteredAt: iso(ctx.now()), method: e.method ?? null, note: e.note ?? null, refType: e.refType, refId: e.refId, refNumber: e.refNumber, shiftId: e.shiftId ?? null, userId: ctx.userId })
    .run()
  refreshBalance(tx, e.accountId)
}

/* ------------------------------ contacts ------------------------------ */

export type ContactInput = Omit<Contact, 'id'>

function checkContact(tx: Tx, c: ContactInput): void {
  if (!c.name.trim()) refuse('The contact needs a name')
  if (!tx.select({ id: t.accountCategories.id }).from(t.accountCategories).where(eq(t.accountCategories.id, c.categoryId)).get()) refuse('Choose a group for the contact')
}

function insertContact(tx: Tx, ctx: Ctx, c: ContactInput): string {
  checkContact(tx, c)
  const id = newId()
  tx.insert(t.contacts)
    .values({ id, name: c.name.trim(), search: normalizeArabic(`${c.name} ${c.phone ?? ''}`), kind: c.kind, phone: c.phone?.trim() || null, email: c.email?.trim() || null, vatNumber: c.vatNumber?.trim() || null, categoryId: c.categoryId, note: c.note?.trim() || null, createdAt: iso(ctx.now()), createdBy: ctx.userId })
    .run()
  audit(tx, ctx, 'contact.add', id, { after: { name: c.name.trim() } })
  return id
}

export function addContact(ctx: Ctx, input: ContactInput & { opKey?: string }): Contact {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'contact.add', () => insertContact(tx, ctx, input))
    return contactOut(tx.select().from(t.contacts).where(eq(t.contacts.id, id)).get() ?? notFound('The contact'))
  })
}

export function updateContact(ctx: Ctx, input: { id: string; patch: Partial<ContactInput> }): Contact {
  return inTx(ctx, (tx) => {
    const old = tx.select().from(t.contacts).where(eq(t.contacts.id, input.id)).get() ?? notFound('The contact')
    const next = { ...contactOut(old), ...input.patch }
    checkContact(tx, next)
    tx.update(t.contacts)
      .set({ name: next.name.trim(), search: normalizeArabic(`${next.name} ${next.phone ?? ''}`), kind: next.kind, phone: next.phone?.trim() || null, email: next.email?.trim() || null, vatNumber: next.vatNumber?.trim() || null, categoryId: next.categoryId, note: next.note?.trim() || null, updatedAt: iso(ctx.now()) })
      .where(eq(t.contacts.id, old.id))
      .run()
    audit(tx, ctx, 'contact.edit', old.id, { before: contactOut(old), after: next })
    return contactOut(tx.select().from(t.contacts).where(eq(t.contacts.id, old.id)).get()!)
  })
}

export function addAccountCategory(ctx: Ctx, input: { name: Bilingual }): Category {
  return inTx(ctx, (tx) => {
    if (!input.name.ar.trim()) refuse('The group needs an Arabic name')
    const id = newId()
    tx.insert(t.accountCategories).values({ id, nameAr: input.name.ar.trim(), nameEn: input.name.en.trim(), builtIn: false, createdAt: iso(ctx.now()) }).run()
    audit(tx, ctx, 'account-category.add', id, { after: input.name })
    return { id, name: { ar: input.name.ar.trim(), en: input.name.en.trim() } }
  })
}

/* ------------------------------ accounts ------------------------------ */

export interface AccountInput {
  contactId?: string
  type: Account['type']
  currency: CurrencyCode
  creditLimit?: number
  openingBalance?: { amount: number; date: string }
}

function checkOpening(ctx: Ctx, o: AccountInput['openingBalance']): void {
  if (!o) return
  if (!Number.isInteger(o.amount)) refuse('The opening balance is not a valid amount')
  notFuture(ctx, o.date, 'The opening balance date')
}

export function addAccount(ctx: Ctx, input: { account: AccountInput; newContact?: ContactInput; opKey?: string }): Account {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'account.add', () => {
      const contactId = input.newContact ? insertContact(tx, ctx, input.newContact) : (input.account.contactId ?? refuse('Choose a contact for the account'))
      if (!tx.select({ id: t.contacts.id }).from(t.contacts).where(eq(t.contacts.id, contactId)).get()) notFound('The contact')
      const twin = tx
        .select({ id: t.accounts.id })
        .from(t.accounts)
        .where(and(eq(t.accounts.contactId, contactId), eq(t.accounts.type, input.account.type), eq(t.accounts.currency, input.account.currency), isNull(t.accounts.deletedAt)))
        .get()
      if (twin) refuse('This contact already has an account of this kind in this currency')
      if (input.account.creditLimit !== undefined) positive(input.account.creditLimit, 'The credit limit')
      checkOpening(ctx, input.account.openingBalance)
      const accountId = newId()
      const o = input.account.openingBalance
      tx.insert(t.accounts)
        .values({ id: accountId, contactId, type: input.account.type, currency: input.account.currency, creditLimit: input.account.creditLimit ?? null, openingAmount: o?.amount ?? null, openingDate: o?.date ?? null, balance: o?.amount ?? 0, createdAt: iso(ctx.now()), createdBy: ctx.userId })
        .run()
      audit(tx, ctx, 'account.add', accountId, { after: { type: input.account.type, currency: input.account.currency, opening: o?.amount ?? 0 } })
      return accountId
    })
    return accountOut(tx.select().from(t.accounts).where(eq(t.accounts.id, id)).get() ?? notFound('The account'))
  })
}

/** the credit limit and opening balance can change; the kind and currency only while the account is empty */
export function updateAccount(ctx: Ctx, input: { id: string; patch: Partial<Pick<Account, 'creditLimit' | 'openingBalance' | 'type' | 'currency'>> }): Account {
  return inTx(ctx, (tx) => {
    const old = liveAccount(tx, input.id)
    const p = input.patch
    const used = !!tx.select({ id: t.accountTx.id }).from(t.accountTx).where(eq(t.accountTx.accountId, old.id)).get()
    if (used && ((p.type && p.type !== old.type) || (p.currency && p.currency !== old.currency))) refuse('The kind and currency cannot change once the account has entries')
    if (p.creditLimit !== undefined && p.creditLimit !== null) positive(p.creditLimit, 'The credit limit')
    checkOpening(ctx, p.openingBalance)
    const next = {
      type: p.type ?? old.type,
      currency: p.currency ?? old.currency,
      creditLimit: 'creditLimit' in p ? (p.creditLimit ?? null) : old.creditLimit,
      openingAmount: 'openingBalance' in p ? (p.openingBalance?.amount ?? null) : old.openingAmount,
      openingDate: 'openingBalance' in p ? (p.openingBalance?.date ?? null) : old.openingDate
    }
    tx.update(t.accounts).set(next).where(eq(t.accounts.id, old.id)).run()
    refreshBalance(tx, old.id)
    audit(tx, ctx, 'account.edit', old.id, { before: accountOut(old), after: next })
    return accountOut(tx.select().from(t.accounts).where(eq(t.accounts.id, old.id)).get()!)
  })
}

/** deleted, not erased: hidden from lists and statements, kept for old invoices and the log (warned in the screen when not settled) */
export function deleteAccount(ctx: Ctx, input: { id: string }): void {
  inTx(ctx, (tx) => {
    const a = liveAccount(tx, input.id)
    const at = iso(ctx.now())
    tx.update(t.accounts).set({ deletedAt: at, deletedBy: ctx.userId }).where(eq(t.accounts.id, a.id)).run()
    tx.update(t.reminders)
      .set({ done: true, doneAt: at })
      .where(and(eq(t.reminders.accountId, a.id), eq(t.reminders.done, false)))
      .run()
    audit(tx, ctx, 'account.delete', a.id, { detail: String(a.balance) })
  })
}

/* --------------------------- debts and payments --------------------------- */

export interface TxInput {
  accountId: string
  kind: AccountTx['kind']
  amount: number
  date: string
  method?: AccountTx['method']
  note?: string
}

/** a debt or a payment typed by hand; a payment dated today belongs to the open shift, an older one is history */
export function addTx(ctx: Ctx, input: TxInput & { opKey?: string }): AccountTx {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'tx.add', () => {
      liveAccount(tx, input.accountId)
      positive(input.amount, 'The amount')
      notFuture(ctx, input.date)
      const id = newId()
      const payment = input.kind === 'payment'
      tx.insert(t.accountTx)
        .values({ id, accountId: input.accountId, kind: input.kind, amount: input.amount, date: input.date, enteredAt: iso(ctx.now()), method: payment ? (input.method ?? 'cash') : null, note: input.note?.trim() || null, shiftId: payment ? shiftForDated(tx, ctx, input.date, input.method ?? 'cash') : null, userId: ctx.userId })
        .run()
      refreshBalance(tx, input.accountId)
      audit(tx, ctx, 'tx.add', input.accountId, { detail: `${input.kind} ${input.amount}` })
      return id
    })
    return txOut(tx.select().from(t.accountTx).where(eq(t.accountTx.id, id)).get() ?? notFound('The entry'))
  })
}

function manualEntry(tx: Tx, id: string): TxRow {
  const x = tx.select().from(t.accountTx).where(eq(t.accountTx.id, id)).get() ?? notFound('The entry')
  if (x.deletedAt) refuse('This entry was deleted')
  if (x.refType) refuse(`This entry belongs to ${x.refType} ${x.refNumber ?? ''} and changes only with it`)
  liveAccount(tx, x.accountId)
  return x
}

/** Tijarty allows editing a typed entry; the balance is recounted and the log keeps the old values */
export function updateTx(ctx: Ctx, input: { id: string; patch: Partial<Omit<TxInput, 'accountId'>> }): AccountTx {
  return inTx(ctx, (tx) => {
    const old = manualEntry(tx, input.id)
    const p = input.patch
    if (p.amount !== undefined) positive(p.amount, 'The amount')
    if (p.date !== undefined) notFuture(ctx, p.date)
    const kind = p.kind ?? old.kind
    const next = { kind, amount: p.amount ?? old.amount, date: p.date ?? old.date, method: kind === 'payment' ? (p.method ?? old.method ?? 'cash') : null, note: 'note' in p ? p.note?.trim() || null : old.note }
    tx.update(t.accountTx).set(next).where(eq(t.accountTx.id, old.id)).run()
    refreshBalance(tx, old.accountId)
    audit(tx, ctx, 'tx.edit', old.id, { before: txOut(old), after: next })
    return txOut(tx.select().from(t.accountTx).where(eq(t.accountTx.id, old.id)).get()!)
  })
}

/** marked deleted with who and when; the balance is recounted without it */
export function deleteTx(ctx: Ctx, input: { id: string }): void {
  inTx(ctx, (tx) => {
    const old = manualEntry(tx, input.id)
    tx.update(t.accountTx)
      .set({ deletedAt: iso(ctx.now()), deletedBy: ctx.userId })
      .where(eq(t.accountTx.id, old.id))
      .run()
    refreshBalance(tx, old.accountId)
    audit(tx, ctx, 'tx.delete', old.id, { before: txOut(old) })
  })
}

/* ------------------------------ reminders ------------------------------ */

export function addReminder(ctx: Ctx, input: Omit<Reminder, 'id' | 'done'>): Reminder {
  return inTx(ctx, (tx) => {
    liveAccount(tx, input.accountId)
    if (Number.isNaN(new Date(input.at).getTime())) refuse('The reminder time is not valid')
    const row = { id: newId(), accountId: input.accountId, at: input.at, note: input.note.trim(), done: false, createdAt: iso(ctx.now()), createdBy: ctx.userId }
    tx.insert(t.reminders).values(row).run()
    return reminderOut({ ...row, doneAt: null })
  })
}

export function updateReminder(ctx: Ctx, input: { id: string; patch: Partial<Pick<Reminder, 'at' | 'note' | 'done'>> }): Reminder {
  return inTx(ctx, (tx) => {
    const old = tx.select().from(t.reminders).where(eq(t.reminders.id, input.id)).get() ?? notFound('The reminder')
    const p = input.patch
    if (p.at !== undefined && Number.isNaN(new Date(p.at).getTime())) refuse('The reminder time is not valid')
    const done = p.done ?? old.done
    tx.update(t.reminders)
      .set({ at: p.at ?? old.at, note: p.note?.trim() ?? old.note, done, doneAt: done && !old.done ? iso(ctx.now()) : done ? old.doneAt : null })
      .where(eq(t.reminders.id, old.id))
      .run()
    return reminderOut(tx.select().from(t.reminders).where(eq(t.reminders.id, old.id)).get()!)
  })
}
