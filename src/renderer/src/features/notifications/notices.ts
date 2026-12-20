import { useMemo } from 'react'
import { create } from 'zustand'
import type { Account, Product, Reminder } from '@/data/types'
import { daysSince, fmtShortDate } from '@/lib/format'
import { fmtMoney } from '@/lib/money'
import { countOf, useMessages } from '@/lib/i18n/messages'
import { useI18n } from '@/lib/i18n'
import { useNow } from '@/lib/useNow'
import { useSettings } from '@/store/settings'
import { accountBalance, lastActivity, olderOpenShift, useDb } from '@/store/db'
import { useShop } from '@/store/shop'
import { businessDateOf } from '../../../../shared/dates'
import { useCatalog } from '@/store/catalog'
import { call, hasDatabase } from '@/lib/bridge'
import { can } from '@/store/session'
import { lastGoodBackup, useBackups } from '@/store/backup'
import { useZatca } from '@/store/zatca'
import { REPORT_WITHIN_HOURS } from '../../../../shared/zatca'
import type { Tone } from '@/components/ui/Badge'
import { ACCOUNT_FORMS, NM, PRODUCT_FORMS } from './messages'
import { DEFAULT_WARN_DAYS, daysLeft, expiryState } from '../../../../shared/expiry'

export type NoticeKind = 'reminder' | 'limit' | 'stock' | 'expiry' | 'unclosed' | 'idle' | 'backup' | 'zatca'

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

/** a notice read on screen stays read after a restart: the desktop app keeps it in the shop's database */
const remember = (keys: string[]) => {
  if (hasDatabase && keys.length) call('notices.read', { keys }).catch(() => undefined)
}

/** read / open state of the notification centre */
interface NoticeUi {
  read: Record<string, true>
  openId: string | null
  popped: Record<string, true>
  open: (id: string) => void
  close: () => void
  markRead: (ids: string[]) => void
  markPopped: (id: string) => void
}

export const useNoticeUi = create<NoticeUi>()((set, get) => ({
  read: {},
  openId: null,
  popped: {},
  open: (id) => {
    if (!get().read[id]) remember([id])
    set((s) => ({ openId: id, read: { ...s.read, [id]: true } }))
  },
  close: () => set({ openId: null }),
  markRead: (ids) => {
    remember(ids.filter((i) => !get().read[i]))
    set((s) => ({ read: { ...s.read, ...Object.fromEntries(ids.map((i) => [i, true as const])) } }))
  },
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
  const closingTime = useShop((s) => s.org.closingTime)
  const shifts = useDb((s) => s.shifts)
  const backups = useBackups((s) => s.rows)
  const zatca = useZatca((s) => s.state)
  // an earlier business day still waiting for its closing
  const older = useMemo(() => olderOpenShift(shifts, businessDateOf(new Date(), closingTime)), [shifts, closingTime])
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
        to: can('products') ? '/products?filter=low' : '/inventory?filter=low',
        goLabel: m('stock.go'),
        products: low
      })
    }

    // expiry dates (owner, 2026-11-28): products past their date, and those inside their own warning period;
    // the notice stays read until another product joins the list
    const today = new Date(t)
    const dated = products
      .filter((p) => p.active && p.expiresOn)
      .map((p) => ({ p, state: expiryState(p.expiresOn, p.expiryWarnDays ?? DEFAULT_WARN_DAYS, today), left: daysLeft(p.expiresOn!, today) }))
      .sort((a, b) => a.left - b.left)
    for (const state of ['expired', 'soon'] as const) {
      const these = dated.filter((x) => x.state === state)
      if (!these.length) continue
      const at = new Date(t)
      at.setHours(8, 0, 0, 0)
      list.push({
        id: `expiry:${state}:${these.map((x) => x.p.id).join(',')}`,
        kind: 'expiry',
        at: at.toISOString(),
        tone: state === 'expired' ? 'owe' : 'warn',
        title: m(state === 'expired' ? 'expiry.expiredTitle' : 'expiry.soonTitle', { count: countOf(lang, these.length, PRODUCT_FORMS) }),
        body: these
          .slice(0, 3)
          .map((x) => x.p.name[lang])
          .join('، ') + (these.length > 3 ? ' …' : ''),
        to: `/inventory?filter=${state}`,
        goLabel: m('expiry.go'),
        products: these.map((x) => x.p)
      })
    }

    if (older) {
      list.push({
        id: `unclosed:${older.id}`,
        kind: 'unclosed',
        at: older.openedAt,
        tone: 'warn',
        title: m('unclosed.title'),
        body: m('unclosed.body', { date: fmtShortDate(older.businessDate + 'T12:00:00', lang, dateMode) }),
        to: '/closing',
        goLabel: m('unclosed.go')
      })
    }

    // the automatic copy is made every 24 hours: one that failed, or none for three days, is the owner's to know
    const good = lastGoodBackup(backups)
    const lastTry = backups.find((b) => b.kind === 'daily')
    const failed = !!lastTry && !lastTry.ok
    const late = !!good && t - new Date(good.at).getTime() > 3 * 86_400_000
    if (can('users') && (failed || late)) {
      list.push({
        id: `backup:${failed ? `failed:${lastTry.at.slice(0, 10)}` : `late:${good!.at.slice(0, 10)}`}`,
        kind: 'backup',
        at: failed ? lastTry.at : new Date(t - 60_000).toISOString(),
        tone: 'owe',
        title: m(failed ? 'backup.failedTitle' : 'backup.lateTitle'),
        body: good ? m('backup.body', { date: fmtShortDate(good.at, lang, dateMode) }) : m('backup.none'),
        to: '/settings?section=backup',
        goLabel: m('backup.go')
      })
    }

    // the link with ZATCA: what stops invoices reaching the platform is the owner's to know at once
    if (can('users') && zatca?.device) {
      const zat = (id: string, tone: Tone, title: string, body: string) =>
        list.push({ id: `zatca:${id}`, kind: 'zatca', at: new Date(t - 30_000).toISOString(), tone, title, body, to: '/settings?section=zatca', goLabel: m('zatca.go') })
      const daysLeft = Math.floor((new Date(zatca.device.notAfter).getTime() - t) / 86_400_000)
      const lateHours = zatca.oldestPendingAt ? Math.floor((t - new Date(zatca.oldestPendingAt).getTime()) / 3_600_000) : 0
      if (zatca.keyMissing) zat('key', 'owe', m('zatca.keyTitle'), m('zatca.keyBody'))
      else if (daysLeft <= 30) zat(`cert:${zatca.device.notAfter.slice(0, 10)}:${daysLeft < 0 ? 'ended' : daysLeft <= 7 ? 'week' : 'month'}`, daysLeft <= 7 ? 'owe' : 'warn', m(daysLeft < 0 ? 'zatca.endedTitle' : 'zatca.endingTitle'), m('zatca.endingBody', { date: fmtShortDate(zatca.device.notAfter, lang, dateMode) }))
      if (zatca.counts.rejected) zat(`rejected:${zatca.counts.rejected}`, 'owe', m('zatca.rejectedTitle', { n: zatca.counts.rejected }), m('zatca.rejectedBody'))
      if (lateHours >= REPORT_WITHIN_HOURS / 2) zat(`late:${zatca.oldestPendingAt!.slice(0, 13)}`, lateHours >= REPORT_WITHIN_HOURS ? 'owe' : 'warn', m('zatca.lateTitle', { n: zatca.counts.pending }), m('zatca.lateBody', { hours: lateHours, limit: REPORT_WITHIN_HOURS }))
      if (zatca.lastError?.kind === 'auth') zat(`auth:${zatca.lastError.at.slice(0, 10)}`, 'owe', m('zatca.authTitle'), m('zatca.authBody'))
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

    // each role is told about its own pages: debts for the owner, stock for whoever keeps it, an open day for whoever closes it
    const mine = list.filter((n) => (n.kind === 'backup' || n.kind === 'zatca' ? true : n.kind === 'stock' || n.kind === 'expiry' ? can('stock') || can('products') : n.kind === 'unclosed' ? can('closing') : can('accounts')))
    mine.sort((a, b) => b.at.localeCompare(a.at))
    const upcoming = can('accounts') ? reminders.filter((r) => !r.done && new Date(r.at).getTime() > t).sort((a, b) => a.at.localeCompare(b.at)) : []
    return { notices: mine, upcoming, now: new Date(t) }
  }, [t, lang, m, dateMode, reminders, accounts, contacts, txs, products, older, backups, zatca])
}
