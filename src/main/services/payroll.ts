import { asc, eq } from 'drizzle-orm'
import { accrualsDue } from '../../shared/payroll'
import type { Employee, PayrollEntry } from '../../shared/types'
import * as t from '../db/schema'
import { audit, inTx, iso, newId, notFound, notFuture, once, positive, refuse, shiftForDated, type Ctx, type Tx } from './context'

/**
 * Employees and salaries (docs/BACKEND_PLAN.md §3.8, owner's rules):
 *  - the salary is recorded automatically on the first salary day and the same
 *    day every month, once a month (the database refuses a second one);
 *  - days the app was closed are caught up when it opens, without doubles;
 *  - salary and bonus are owed by the shop, payment, advance and deduction
 *    bring it down (a deduction needs its reason);
 *  - a cash payment today comes out of the drawer, in the open shift.
 */

type EmployeeRow = typeof t.employees.$inferSelect

function employeesOut(tx: Tx, rows: EmployeeRow[]): Employee[] {
  const pauses = tx.select().from(t.employeePauses).all()
  return rows.map((e) => ({
    id: e.id,
    name: e.name,
    phone: e.phone ?? undefined,
    jobTitle: e.jobTitle ?? undefined,
    idNumber: e.idNumber ?? undefined,
    salary: e.salary,
    frequency: e.frequency,
    startDate: e.startDate,
    firstPayDate: e.firstPayDate,
    status: e.status,
    pauses: pauses.filter((p) => p.employeeId === e.id).map((p) => ({ from: p.from, to: p.to ?? undefined, reason: p.reason ?? undefined })),
    userId: e.userId ?? undefined,
    note: e.note ?? undefined
  }))
}

const entryOut = (p: typeof t.payrollEntries.$inferSelect): PayrollEntry => ({
  id: p.id,
  employeeId: p.employeeId,
  kind: p.kind,
  amount: p.amount,
  period: p.period ?? undefined,
  date: p.date,
  enteredAt: p.enteredAt,
  method: p.method ?? undefined,
  note: p.note ?? undefined
})

export function getPayroll(ctx: Ctx): { employees: Employee[]; payroll: PayrollEntry[] } {
  const db = ctx.db
  return {
    employees: employeesOut(db, db.select().from(t.employees).orderBy(asc(t.employees.createdAt)).all()),
    payroll: db.select().from(t.payrollEntries).orderBy(asc(t.payrollEntries.date)).all().map(entryOut)
  }
}

/** records every salary whose day has come and that is not recorded yet (also run when the app opens) */
function catchUp(tx: Tx, ctx: Ctx): number {
  const employees = employeesOut(tx, tx.select().from(t.employees).all())
  const entries = tx.select().from(t.payrollEntries).all().map(entryOut)
  const due = accrualsDue(employees, entries, ctx.now())
  const at = iso(ctx.now())
  for (const a of due) tx.insert(t.payrollEntries).values({ id: newId(), employeeId: a.employeeId, kind: 'accrual', amount: a.amount, period: a.period ?? null, date: a.date, enteredAt: at, userId: null }).run()
  if (due.length) audit(tx, ctx, 'payroll.accrue', null, { detail: String(due.length) })
  return due.length
}

export const ensureAccruals = (ctx: Ctx): number => inTx(ctx, (tx) => catchUp(tx, ctx))

export type EmployeeInput = Omit<Employee, 'id' | 'frequency' | 'status' | 'userId'> & { status?: Employee['status']; userId?: string | null }

/** one employee's salary lines, oldest first */
export const entriesOf = (ctx: Ctx, employeeId: string): PayrollEntry[] => ctx.db.select().from(t.payrollEntries).where(eq(t.payrollEntries.employeeId, employeeId)).orderBy(asc(t.payrollEntries.date)).all().map(entryOut)

const day = /^\d{4}-\d{2}-\d{2}$/

function checkEmployee(e: Partial<EmployeeInput>): void {
  if (e.name !== undefined && !e.name.trim()) refuse('The employee needs a name')
  if (e.salary !== undefined) positive(e.salary, 'The salary')
  if (e.startDate !== undefined && !day.test(e.startDate)) refuse('The start date is not valid')
  if (e.firstPayDate !== undefined && !day.test(e.firstPayDate)) refuse('The first salary date is not valid')
  for (const p of e.pauses ?? []) if (!day.test(p.from) || (p.to && (!day.test(p.to) || p.to < p.from))) refuse('A pause needs a start day, and its end cannot be before it')
}

function writePauses(tx: Tx, employeeId: string, pauses: Employee['pauses']): void {
  tx.delete(t.employeePauses).where(eq(t.employeePauses.employeeId, employeeId)).run()
  for (const p of pauses ?? []) tx.insert(t.employeePauses).values({ id: newId(), employeeId, from: p.from, to: p.to ?? null, reason: p.reason?.trim() || null }).run()
}

export function addEmployee(ctx: Ctx, input: EmployeeInput & { opKey?: string }): Employee {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'employee.add', () => {
      checkEmployee(input)
      const id = newId()
      tx.insert(t.employees)
        .values({ id, name: input.name.trim(), phone: input.phone?.trim() || null, jobTitle: input.jobTitle?.trim() || null, idNumber: input.idNumber?.trim() || null, salary: input.salary, frequency: 'monthly', startDate: input.startDate, firstPayDate: input.firstPayDate, status: input.status ?? 'active', userId: input.userId ?? null, note: input.note?.trim() || null, createdAt: iso(ctx.now()), createdBy: ctx.userId })
        .run()
      writePauses(tx, id, input.pauses)
      audit(tx, ctx, 'employee.add', id, { after: { name: input.name.trim(), salary: input.salary } })
      // a first salary due today is recorded at once
      catchUp(tx, ctx)
      return id
    })
    return employeesOut(tx, [tx.select().from(t.employees).where(eq(t.employees.id, id)).get()!])[0]
  })
}

/** details, salary for the coming months, pauses and status; the first salary day stays once salaries exist */
export function updateEmployee(ctx: Ctx, input: { id: string; patch: Partial<EmployeeInput> }): Employee {
  return inTx(ctx, (tx) => {
    const old = tx.select().from(t.employees).where(eq(t.employees.id, input.id)).get() ?? notFound('The employee')
    const p = input.patch
    checkEmployee(p)
    if (p.firstPayDate && p.firstPayDate !== old.firstPayDate) {
      const paid = tx.select({ id: t.payrollEntries.id }).from(t.payrollEntries).where(eq(t.payrollEntries.employeeId, old.id)).get()
      if (paid) refuse('The first salary date cannot change once salaries are recorded')
    }
    tx.update(t.employees)
      .set({
        name: p.name?.trim() ?? old.name,
        phone: 'phone' in p ? p.phone?.trim() || null : old.phone,
        jobTitle: 'jobTitle' in p ? p.jobTitle?.trim() || null : old.jobTitle,
        idNumber: 'idNumber' in p ? p.idNumber?.trim() || null : old.idNumber,
        salary: p.salary ?? old.salary,
        startDate: p.startDate ?? old.startDate,
        firstPayDate: p.firstPayDate ?? old.firstPayDate,
        status: p.status ?? old.status,
        userId: 'userId' in p ? (p.userId ?? null) : old.userId,
        note: 'note' in p ? p.note?.trim() || null : old.note,
        updatedAt: iso(ctx.now())
      })
      .where(eq(t.employees.id, old.id))
      .run()
    if (p.pauses) writePauses(tx, old.id, p.pauses)
    audit(tx, ctx, 'employee.edit', old.id, { before: { salary: old.salary, status: old.status }, after: p })
    return employeesOut(tx, [tx.select().from(t.employees).where(eq(t.employees.id, old.id)).get()!])[0]
  })
}

export interface PayrollInput {
  employeeId: string
  kind: Exclude<PayrollEntry['kind'], 'accrual'>
  amount: number
  period?: string
  date: string
  method?: PayrollEntry['method']
  note?: string
  opKey?: string
}

export function addPayroll(ctx: Ctx, input: PayrollInput): PayrollEntry {
  return inTx(ctx, (tx) => {
    const { id } = once(tx, ctx, input.opKey, 'payroll.add', () => {
      const e = tx.select().from(t.employees).where(eq(t.employees.id, input.employeeId)).get() ?? notFound('The employee')
      if (e.status === 'archived') refuse('This employee is archived')
      positive(input.amount, 'The amount')
      notFuture(ctx, input.date)
      if (input.kind === 'deduction' && !input.note?.trim()) refuse('Write the reason for the deduction')
      const paysOut = input.kind === 'payment' || input.kind === 'advance'
      const method = paysOut ? (input.method ?? 'cash') : null
      const id = newId()
      tx.insert(t.payrollEntries)
        .values({ id, employeeId: e.id, kind: input.kind, amount: input.amount, period: input.period ?? null, date: input.date, enteredAt: iso(ctx.now()), method, note: input.note?.trim() || null, userId: ctx.userId, shiftId: paysOut ? shiftForDated(tx, ctx, input.date, method) : null })
        .run()
      audit(tx, ctx, 'payroll.add', e.id, { detail: `${input.kind} ${input.amount}` })
      return id
    })
    return entryOut(tx.select().from(t.payrollEntries).where(eq(t.payrollEntries.id, id)).get()!)
  })
}
