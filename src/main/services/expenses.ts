import { asc, eq } from 'drizzle-orm'
import type { AccountTx, Bilingual, Category, Expense, PaymentMethod } from '../../shared/types'
import * as t from '../db/schema'
import { postDocumentEntry, txOut } from './accounts'
import { and, isNull } from 'drizzle-orm'
import { audit, inTx, iso, newId, nextSeq, notFound, notFuture, once, organizationOf, pad, positive, refuse, shiftForDated, type Ctx, type Tx } from './context'

/**
 * Shop expenses (docs/BACKEND_PLAN.md §3.7). Paid from the drawer today it
 * shows in that shift's closing; on credit it is one debt on a creditor
 * account. The owner's withdrawals are expenses too, in a category the shop
 * makes for them (owner's decision 12).
 */

type ExpenseRow = typeof t.expenses.$inferSelect

const expenseOut = (e: ExpenseRow): Expense => ({
  id: e.id,
  number: e.number,
  categoryId: e.categoryId,
  amount: e.amount,
  method: e.method,
  accountId: e.accountId ?? undefined,
  date: e.date,
  enteredAt: e.enteredAt,
  userId: e.userId,
  note: e.note ?? undefined
})

export function getExpenses(ctx: Ctx): { expenses: Expense[]; expenseCategories: Category[] } {
  const db = ctx.db
  return {
    expenses: db.select().from(t.expenses).orderBy(asc(t.expenses.date)).all().map(expenseOut),
    expenseCategories: db
      .select()
      .from(t.expenseCategories)
      .orderBy(asc(t.expenseCategories.createdAt))
      .all()
      .map((c) => ({ id: c.id, name: { ar: c.nameAr, en: c.nameEn } }))
  }
}

/** the debt an expense on credit put on its creditor account, for the screens */
export const expenseEntries = (tx: Tx, expenseId: string): AccountTx[] =>
  tx
    .select()
    .from(t.accountTx)
    .where(and(eq(t.accountTx.refType, 'expense'), eq(t.accountTx.refId, expenseId), isNull(t.accountTx.deletedAt)))
    .all()
    .map(txOut)

export function addExpenseCategory(ctx: Ctx, input: { name: Bilingual }): Category {
  return inTx(ctx, (tx) => {
    const name = { ar: input.name.ar.trim(), en: input.name.en.trim() }
    if (!name.ar) refuse('The category needs an Arabic name')
    const id = newId()
    tx.insert(t.expenseCategories).values({ id, nameAr: name.ar, nameEn: name.en, createdAt: iso(ctx.now()), createdBy: ctx.userId }).run()
    audit(tx, ctx, 'expense-category.add', id, { after: name })
    return { id, name }
  })
}

export interface ExpenseInput {
  categoryId: string
  amount: number
  method: PaymentMethod
  /** the creditor account charged when the expense is on credit */
  accountId?: string
  date: string
  note?: string
  opKey?: string
}

export function addExpense(ctx: Ctx, input: ExpenseInput): Expense {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'expense.add', () => {
      if (!tx.select({ id: t.expenseCategories.id }).from(t.expenseCategories).where(eq(t.expenseCategories.id, input.categoryId)).get()) refuse('Choose a category for the expense')
      positive(input.amount, 'The amount')
      notFuture(ctx, input.date)
      if (input.method === 'credit') {
        if (!input.accountId) refuse('Choose the account the expense is owed to')
        const a = tx.select().from(t.accounts).where(eq(t.accounts.id, input.accountId!)).get() ?? notFound('The account')
        if (a.deletedAt) refuse('That account was deleted')
        if (a.type !== 'creditor') refuse('An expense on credit goes on a creditor account')
        if (a.currency !== organizationOf(tx).currency) refuse('An expense on credit needs an account in the shop’s currency')
      }
      const id = newId()
      const number = `E-${pad(nextSeq(tx, 'expense'), 4)}`
      // every expense of the day is listed with its shift; only cash ones change the drawer
      const shiftId = shiftForDated(tx, ctx, input.date, input.method)
      tx.insert(t.expenses)
        .values({ id, number, categoryId: input.categoryId, amount: input.amount, method: input.method, accountId: input.method === 'credit' ? input.accountId! : null, date: input.date, enteredAt: iso(ctx.now()), userId: ctx.userId, shiftId, note: input.note?.trim() || null })
        .run()
      if (input.method === 'credit') postDocumentEntry(tx, ctx, { accountId: input.accountId!, kind: 'debt', amount: input.amount, date: input.date, refType: 'expense', refId: id, refNumber: number, note: input.note?.trim() })
      audit(tx, ctx, 'expense.add', number, { detail: String(input.amount) })
      return id
    })
    return expenseOut(tx.select().from(t.expenses).where(eq(t.expenses.id, id)).get()!)
  })
}
