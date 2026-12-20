import type { Employee, PayrollEntry } from './types'

/**
 * Salary rules (owner, 2026-11-04):
 *  - a new employee has a monthly salary and the date of the first salary;
 *  - on that date, and on the same day every month after, the salary is
 *    recorded automatically, once per month and never twice;
 *  - no salary is recorded for a day that falls inside a pause (unpaid leave)
 *    or after the employee is archived.
 */
export const periodOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const dayStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** pay day in a given month, clamped to the month's length (the 31st becomes the 30th or 28th) */
function payDayIn(year: number, month: number, day: number): Date {
  const last = new Date(year, month + 1, 0).getDate()
  return new Date(year, month, Math.min(day, last), 0, 5)
}

export function pausedOn(e: Employee, day: string): boolean {
  return (e.pauses ?? []).some((p) => day >= p.from && (!p.to || day < p.to))
}

/** salary entries that should exist by now but do not */
export function accrualsDue(employees: Employee[], entries: PayrollEntry[], now = new Date()): Omit<PayrollEntry, 'id' | 'enteredAt'>[] {
  const out: Omit<PayrollEntry, 'id' | 'enteredAt'>[] = []
  for (const e of employees) {
    if (e.status === 'archived' || !e.firstPayDate) continue
    const [y, m, d] = e.firstPayDate.split('-').map(Number)
    for (let k = 0; k < 600; k++) {
      const date = payDayIn(y, m - 1 + k, d)
      if (date.getTime() > now.getTime()) break
      const period = periodOf(date)
      if (pausedOn(e, dayStr(date))) continue
      if (entries.some((p) => p.employeeId === e.id && p.kind === 'accrual' && p.period === period)) continue
      out.push({ employeeId: e.id, kind: 'accrual', amount: e.salary, period, date: date.toISOString() })
    }
  }
  return out
}

/**
 * The employee's account the way the owner reads it: a salary or a bonus is
 * recorded as negative (the shop owes it), payments, advances and deductions
 * as positive. Negative = owed to the employee; 0 = settled.
 */
export const signedAmount = (p: Pick<PayrollEntry, 'kind' | 'amount'>) => (p.kind === 'accrual' || p.kind === 'bonus' ? -p.amount : p.amount)
