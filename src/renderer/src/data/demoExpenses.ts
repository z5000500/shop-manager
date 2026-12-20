/**
 * DEMO DATA — shop expenses for the front-end review. Today's cash expenses
 * come out of the drawer and show in the daily closing.
 */
import type { Category, Expense, PaymentMethod } from './types'
import { currentShift } from './demo'

const DAY = 86_400_000

/** each shop names its own expense categories; these are only examples */
export const expenseCategories: Category[] = [
  { id: 'ex-rent', name: { ar: 'إيجار', en: 'Rent' } },
  { id: 'ex-power', name: { ar: 'كهرباء وماء', en: 'Electricity & water' } },
  { id: 'ex-delivery', name: { ar: 'نقل وتوصيل', en: 'Delivery' } },
  { id: 'ex-repair', name: { ar: 'صيانة', en: 'Repairs' } },
  { id: 'ex-supplies', name: { ar: 'أكياس ومستلزمات', en: 'Bags & supplies' } },
  { id: 'ex-cleaning', name: { ar: 'نظافة', en: 'Cleaning' } },
  { id: 'ex-other', name: { ar: 'أخرى', en: 'Other' } }
]

let seq = 0
function expense(categoryId: string, amount: number, method: PaymentMethod, daysAgo: number, h: number, mi: number, note?: string): Expense {
  const d = new Date(Date.now() - daysAgo * DAY)
  d.setHours(h, mi, 0, 0)
  if (daysAgo === 0) {
    // today's entries sit inside the open shift and never in the future
    const open = new Date(currentShift.openedAt).getTime()
    const t = Math.min(open + ((h - 8) * 60 + mi) * 60_000, Date.now() - 5 * 60_000)
    d.setTime(Math.max(t, open + 60_000))
  }
  seq++
  return { id: `ex${seq}`, number: `E-${String(seq).padStart(4, '0')}`, categoryId, amount: Math.round(amount * 100), method, date: d.toISOString(), enteredAt: d.toISOString(), userId: 'u1', note }
}

export const expenses: Expense[] = [
  expense('ex-rent', 4500, 'transfer', 3, 11, 0, 'إيجار المحل لشهر نوفمبر'),
  expense('ex-power', 380, 'mada', 10, 12, 30, 'فاتورة الكهرباء'),
  expense('ex-cleaning', 60, 'cash', 3, 19, 15, 'مواد تنظيف'),
  expense('ex-repair', 120, 'cash', 1, 16, 40, 'إصلاح ثلاجة العرض'),
  expense('ex-supplies', 15, 'cash', 0, 9, 30, 'أكياس بلاستيك'),
  expense('ex-delivery', 30, 'cash', 0, 13, 10, 'توصيل طلبية مطعم الديرة')
]
