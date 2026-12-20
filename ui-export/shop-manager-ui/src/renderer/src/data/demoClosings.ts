/**
 * DEMO DATA — the eight business days before yesterday, already closed, so
 * the closing reports have history to show. Their figures are worked out from
 * the demo sales exactly as the closing page does it; a few days carry a
 * difference, and one of them was corrected afterwards by the owner.
 */
import type { Halalas } from '@/lib/money'
import type { Shift } from './types'
import { currentShift } from './demo'
import { adjustNet, adjustOf, heldByMethod, PAY_IN, shiftFigures, type PayIn } from '@/features/closing/calc'
import type { useDb } from '@/store/db'

type Db = ReturnType<typeof useDb.getState>
const DAY = 86_400_000
const sar = (v: number) => Math.round(v * 100)
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const total = (a: Record<PayIn, Halalas>) => PAY_IN.reduce((s, k) => s + a[k], 0)

/** days before today's shift → what was declared differently, why, and a later correction */
const STORIES: Record<number, { off: Partial<Record<PayIn, number>>; note: string; fix?: string }> = {
  3: { off: { cash: -20 }, note: 'خطأ في الباقي' },
  4: { off: { cash: -100 }, note: 'مصروف لم يُسجّل', fix: 'وُجد المبلغ في ظرف المصروفات صباح اليوم التالي' },
  6: { off: { cash: 5 }, note: 'زيادة في الدرج' },
  7: { off: { mada: -15.5 }, note: 'عملية شبكة لم تكتمل' }
}

export function demoClosings(db: Db): Shift[] {
  const today = new Date(currentShift.openedAt).getTime()
  const back = [9, 8, 7, 6, 5, 4, 3, 2]
  const days: Shift[] = back.map((n) => {
    const opened = new Date(today - n * DAY)
    return {
      id: `s-d${n}`,
      userId: n % 2 ? 'u1' : 'u2',
      openedAt: opened.toISOString(),
      // closed just after midnight, well before the next day opens at 08:00
      closedAt: new Date(opened.getTime() + 16 * 3_600_000 + 12 * 60_000).toISOString(),
      openingFloat: sar(500),
      businessDate: ymd(opened)
    }
  })
  const all = { ...db, shifts: [...days, ...db.shifts] }

  return days.map((day, i) => {
    const story = STORIES[back[i]]
    const fig = shiftFigures(day, all)
    // what the cashier finds by each method, the opening float set aside
    const held = heldByMethod(fig)
    const counted = Object.fromEntries(PAY_IN.map((k) => [k, held[k] + sar(story?.off[k] ?? 0)])) as Record<PayIn, Halalas>
    const adjust = adjustOf(fig)
    const differenceOf = (a: Record<PayIn, Halalas>) => total(a) + adjustNet(adjust) - fig.salesTotal
    return {
      ...day,
      closing: {
        expected: fig.salesTotal,
        counted: total(counted),
        adjust,
        difference: differenceOf(counted),
        note: story?.note,
        closedBy: day.userId,
        methods: Object.fromEntries(PAY_IN.map((k) => [k, { expected: fig.sales[k], counted: counted[k] }])) as Record<PayIn, { expected: Halalas; counted: Halalas }>,
        corrections: story?.fix
          ? [{ id: `cc-d${back[i]}`, at: new Date(new Date(day.closedAt!).getTime() + 9 * 3_600_000).toISOString(), by: 'u1', reason: story.fix, counted: { ...held }, total: total(held), difference: differenceOf(held) }]
          : undefined
      }
    }
  })
}
