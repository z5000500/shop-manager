/**
 * DEMO DATA — staff and the money paid to them. Monthly salaries are not
 * listed here: they are recorded automatically on each employee's pay day
 * (see lib/payroll.ts), exactly as the app will do it.
 */
import type { Employee, PayrollEntry } from './types'

const sar = (v: number) => Math.round(v * 100)

/** a day in the month that is n months before this one */
function dayIn(n: number, day: number, h = 11): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth() - n, day, h, 0)
}
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const employees: Employee[] = [
  { id: 'e1', name: 'أحمد سالم', phone: '0559876543', jobTitle: 'كاشير', idNumber: '2412345678', salary: sar(4000), frequency: 'monthly', startDate: '2025-02-01', firstPayDate: ymd(dayIn(3, 27)), status: 'active', userId: 'u2' },
  { id: 'e2', name: 'يوسف علي', phone: '0543217788', jobTitle: 'أمين مخزن', idNumber: '2398765432', salary: sar(3500), frequency: 'monthly', startDate: '2025-06-15', firstPayDate: ymd(dayIn(3, 27)), status: 'active', userId: 'u3' },
  {
    id: 'e3',
    name: 'سعيد حسن',
    jobTitle: 'عامل توصيل',
    salary: sar(2200),
    frequency: 'monthly',
    startDate: '2026-03-01',
    firstPayDate: ymd(dayIn(3, 1)),
    status: 'suspended',
    pauses: [{ from: ymd(dayIn(1, 1)), reason: 'إجازة بدون راتب' }]
  }
]

let seq = 0
const entry = (e: Omit<PayrollEntry, 'id' | 'enteredAt'>): PayrollEntry => ({ ...e, id: `pe${++seq}`, enteredAt: e.date })
const at = (n: number, day: number) => dayIn(n, day).toISOString()

export const payroll: PayrollEntry[] = [
  entry({ employeeId: 'e1', kind: 'payment', amount: sar(4000), date: at(3, 28), method: 'transfer' }),
  entry({ employeeId: 'e1', kind: 'payment', amount: sar(4000), date: at(2, 28), method: 'transfer' }),
  entry({ employeeId: 'e1', kind: 'payment', amount: sar(500), date: at(1, 15), method: 'cash', note: 'دفعة من راتب الشهر' }),
  entry({ employeeId: 'e1', kind: 'payment', amount: sar(3000), date: at(1, 28), method: 'transfer' }),
  entry({ employeeId: 'e2', kind: 'payment', amount: sar(3500), date: at(3, 28), method: 'transfer' }),
  entry({ employeeId: 'e2', kind: 'payment', amount: sar(3500), date: at(2, 28), method: 'cash' }),
  entry({ employeeId: 'e3', kind: 'payment', amount: sar(2200), date: at(3, 2), method: 'cash' }),
  entry({ employeeId: 'e3', kind: 'payment', amount: sar(2200), date: at(2, 2), method: 'cash' })
].filter((e) => new Date(e.date).getTime() <= Date.now())

/** "2026-10": the month n months before this one */
export function periodBefore(n: number, from = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth() - n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
