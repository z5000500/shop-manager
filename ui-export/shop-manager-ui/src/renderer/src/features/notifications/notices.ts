import { useMemo } from 'react'
import { create } from 'zustand'
import { unclosedShift } from '@/data/demo'
import type { Account, Product, Reminder } from '@/data/types'
import { daysSince, fmtShortDate } from '@/lib/format'
import { fmtMoney } from '@/lib/money'
import { countOf, useMessages } from '@/lib/i18n/messages'
import { useI18n } from '@/lib/i18n'
import { useNow } from '@/lib/useNow'
import { useSettings } from '@/store/settings'
import { accountBalance, lastActivity, useDb } from '@/store/db'
import { useCatalog } from '@/store/catalog'
import type { Tone } from '@/components/ui/Badge'
import { ACCOUNT_FORMS, NM, PRODUCT_FORMS } from './messages'

export type NoticeKind = 'reminder' | 'limit' | 'stock' | 'unclosed' | 'idle'

export interface Notice {
  /** stable while the underlying situation is the same, so "read" sticks */
  id: string
  kind: NoticeKind
  at: string
  tone: Tone
  title: string
  body: string
  to: string
  goLabel: string
  reminder?: Reminder
  account?: Account
  products?: Product[]
  idle?: { account: Account; days: number }[]
}

/** read / open state of the notification centre (UI only; the back-end will store it) */
interface NoticeUi {
  read: Record<string, true>
  openId: string | null
  popped: Record<string, true>
  open: (id: string) => void
  close: () => void
  markRead: (ids: string[]) => void
  markPopped: (id: string) => void
}

export const useNoticeUi = create<NoticeUi>()((set) => ({
  read: {},
  openId: null,
  popped: {},
  open: (id) => set((s) => ({ openId: id, read: { ...s.read, [id]: true } })),
  close: () => set({ openId: null }),
  markRead: (ids) => set((s) => ({ read: { ...s.read, ...Object.fromEntries(ids.map((i) => [i, true as const])) } })),
  markPopped: (id) => set((s) => ({ popped: { ...s.popped, [id]: true } }))
}))

export const APP_STARTED_AT = Date.now()

/** Everything that needs the owner's attention, newest first. */
export function useNotices(): { notices: Notice[]; upcoming: Reminder[]; now: Date } {
  const now = useNow(10_000)
  const { lang } = useI18n()
  const m = useMessages(NM)
  const dateMode = useSettings((s) => s.dateMode)
  const reminders = useDb((s) => s.reminders)
  const accounts = useDb((s) => s.accounts)
  const contacts = useDb((s) => s.contacts)
  const txs = useDb((s) => s.transactions)
  const products = useCatalog((s) => s.products)
  const oldShiftOpen = useDb((s) => s.shifts.some((x) => x.id === unclosedShift.id && !x.closedAt))
  const t = now.getTime()

  return useMemo(() => {
    const nameOf = (a: Account) => contacts.find((c) => c.id === a.contactId)?.name ?? ''
    const list: Notice[] = []

    for (const r of reminders) {
      if (r.done || new Date(r.at).getTime() > t) continue
      const a = accounts.find((x) => x.id === r.accountId)
      if (!a) continue
      // reminders never carry amounts (Tijarty privacy rule)
      list.push({ id: `rem:${r.id}:${r.at}`, kind: 'reminder', at: r.at, tone: 'mada', title: m('reminder.title', { name: nameOf(a) }), body: r.note, to: `/accounts?account=${a.id}`, goLabel: m('reminder.go'), reminder: r, account: a })
    }

    for (const a of accounts) {
      if (a.type !== 'debtor' || !a.creditLimit) continue
      const bal = accountBalance(a, txs)
      const ratio = bal / a.creditLimit
      if (ratio < 0.8) continue
      const over = ratio >= 1
      list.push({
        id: `limit:${a.id}:${over ? 'over' : 'near'}`,
        kind: 'limit',
        at: lastActivity(a, txs),
        tone: over ? 'owe' : 'warn',
        title: m(over ? 'limit.overTitle' : 'limit.nearTitle', { name: nameOf(a) }),
        body: m('limit.body', { balance: fmtMoney(bal), limit: fmtMoney(a.creditLimit) }),
        to: `/accounts?account=${a.id}`,
        goLabel: m('limit.go'),
        account: a
      })
    }

    const low = products.filter((p) => p.active && p.stock !== null && p.reorderAt !== undefined && p.stock <= p.reorderAt)
    if (low.length) {
      const today = new Date(t)
      today.setHours(8, 0, 0, 0)
      list.push({
        id: `stock:${low.map((p) => p.id).join(',')}`,
        kind: 'stock',
        at: today.toISOString(),
        tone: 'warn',
        title: m('stock.title', { count: countOf(lang, low.length, PRODUCT_FORMS) }),
        body: low
          .slice(0, 3)
          .map((p) => p.name[lang])
          .join('، ') + (low.length > 3 ? ' …' : ''),
        to: '/products?filter=low',
        goLabel: m('stock.go'),
        products: low
      })
    }

    if (oldShiftOpen) {
      list.push({
        id: `unclosed:${unclosedShift.id}`,
        kind: 'unclosed',
        at: unclosedShift.openedAt,
        tone: 'warn',
        title: m('unclosed.title'),
        body: m('unclosed.body', { date: fmtShortDate(unclosedShift.businessDate + 'T12:00:00', lang, dateMode) }),
        to: '/closing',
        goLabel: m('unclosed.go')
      })
    }

    const idle = accounts
      .map((a) => ({ account: a, balance: accountBalance(a, txs), days: daysSince(lastActivity(a, txs)) }))
      .filter((x) => x.balance !== 0 && x.days >= 30)
      .sort((a, b) => b.days - a.days)
    if (idle.length) {
      list.push({
        id: `idle:${idle.map((x) => x.account.id).join(',')}`,
        kind: 'idle',
        at: new Date(t - 3_600_000).toISOString(),
        tone: 'rail',
        title: m('idle.title', { count: countOf(lang, idle.length, ACCOUNT_FORMS) }),
        body: idle
          .slice(0, 3)
          .map((x) => nameOf(x.account))
          .join('، '),
        to: '/accounts?filter=idle',
        goLabel: m('idle.go'),
        idle
      })
    }

    list.sort((a, b) => b.at.localeCompare(a.at))
    const upcoming = reminders.filter((r) => !r.done && new Date(r.at).getTime() > t).sort((a, b) => a.at.localeCompare(b.at))
    return { notices: list, upcoming, now: new Date(t) }
  }, [t, lang, m, dateMode, reminders, accounts, contacts, txs, products, oldShiftOpen])
}
