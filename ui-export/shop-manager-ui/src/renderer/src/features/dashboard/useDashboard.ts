import { useMemo } from 'react'
import { currentShift, unclosedShift } from '@/data/demo'
import { useCatalog } from '@/store/catalog'
import type { CurrencyCode, PaymentMethod } from '@/data/types'
import type { Halalas } from '@/lib/money'
import { daysSince } from '@/lib/format'
import { accountBalance, contactOf, lastActivity, useDb } from '@/store/db'
import type { HourDatum } from '@/components/charts/HourlyColumns'
import { shiftFigures } from '@/features/closing/calc'

const HOUR = 3_600_000
const WEEK = 7 * 24 * HOUR

export function useDashboard() {
  const invoices = useDb((s) => s.invoices)
  const txs = useDb((s) => s.transactions)
  const accounts = useDb((s) => s.accounts)
  const reminders = useDb((s) => s.reminders)
  const products = useCatalog((s) => s.products)
  const expenses = useDb((s) => s.expenses)
  const purchases = useDb((s) => s.purchases)
  const creditNotes = useDb((s) => s.creditNotes)
  const shifts = useDb((s) => s.shifts)

  return useMemo(() => {
    const start = new Date(currentShift.openedAt).getTime()
    const now = Date.now()
    const today = invoices.filter((i) => new Date(i.issuedAt).getTime() >= start)
    const lastWeek = invoices.filter((i) => {
      const t = new Date(i.issuedAt).getTime()
      return t >= start - WEEK && t <= now - WEEK
    })

    const sum = (list: typeof invoices, f: (i: (typeof invoices)[number]) => number) => list.reduce((a, i) => a + f(i), 0)
    const total = sum(today, (i) => i.total)
    const tax = sum(today, (i) => i.tax)
    const discount = sum(today, (i) => i.discount)
    const lastWeekTotal = sum(lastWeek, (i) => i.total)

    const byMethod: Record<PaymentMethod, Halalas> = { cash: 0, mada: 0, transfer: 0, credit: 0 }
    for (const inv of today) for (const p of inv.payments) byMethod[p.method] += p.amount

    // one column per clock hour since the shift opened
    const hours: HourDatum[] = []
    for (let t = start; t <= now; t += HOUR) {
      const h = new Date(t).getHours()
      const inHour = today.filter((i) => {
        const it = new Date(i.issuedAt).getTime()
        return it >= t && it < t + HOUR
      })
      hours.push({ hour: h, amount: sum(inHour, (i) => i.total), count: inHour.length, current: t + HOUR > now })
    }

    // Tijarty summary, per currency, never mixed
    const balances = accounts.map((a) => ({ a, contact: contactOf(a), balance: accountBalance(a, txs), last: lastActivity(a, txs) }))
    const currencies = [...new Set(accounts.map((a) => a.currency))] as CurrencyCode[]
    const perCurrency = currencies.map((cur) => {
      const list = balances.filter((b) => b.a.currency === cur)
      let owedToUs = 0
      let weOwe = 0
      for (const { a, balance } of list) {
        // a negative balance is an excess in the other party's favour
        if (a.type === 'debtor') balance >= 0 ? (owedToUs += balance) : (weOwe -= balance)
        else balance >= 0 ? (weOwe += balance) : (owedToUs -= balance)
      }
      const largest = list.reduce((m, b) => (Math.abs(b.balance) > Math.abs(m?.balance ?? 0) ? b : m), list[0])
      return { cur, owedToUs, weOwe, largest }
    })
    const open = balances.filter((b) => b.balance !== 0)
    const idle = open.map((b) => ({ ...b, days: daysSince(b.last) })).sort((x, y) => y.days - x.days)
    const idle30 = idle.filter((b) => b.days >= 30).length

    const lowStock = products
      .filter((p) => p.stock !== null && p.reorderAt !== undefined && p.stock <= p.reorderAt)
      .sort((a, b) => a.stock! / a.reorderAt! - b.stock! / b.reorderAt!)

    const dayStart = new Date()
    dayStart.setHours(0, 0, 0, 0)
    const dayEnd = dayStart.getTime() + 24 * HOUR
    const pending = reminders.filter((r) => !r.done).sort((a, b) => a.at.localeCompare(b.at))
    const remindersToday = pending.filter((r) => new Date(r.at).getTime() < dayEnd)
    const remindersNext = pending.filter((r) => new Date(r.at).getTime() >= dayEnd)

    return {
      businessDate: currentShift.businessDate,
      unclosed: shifts.find((x) => x.id === unclosedShift.id && !x.closedAt),
      total,
      count: today.length,
      avg: today.length ? Math.round(total / today.length) : 0,
      tax,
      discount,
      deltaPct: lastWeekTotal ? ((total - lastWeekTotal) / lastWeekTotal) * 100 : null,
      byMethod,
      // same figures the daily closing uses
      ...(() => {
        const shift = shifts.find((x) => x.id === currentShift.id) ?? currentShift
        const fig = shiftFigures(shift, useDb.getState())
        return { expectedCash: fig.expected, drawerCash: fig.sales.cash, drawerOut: Math.max(shift.openingFloat + fig.sales.cash - fig.expected, 0) }
      })(),
      openingFloat: currentShift.openingFloat,
      hours,
      last: invoices[invoices.length - 1],
      perCurrency,
      longestIdle: idle[0],
      idle30,
      lowStock,
      remindersToday,
      remindersNext
    }
  }, [invoices, txs, accounts, reminders, products, expenses, purchases, creditNotes, shifts])
}
