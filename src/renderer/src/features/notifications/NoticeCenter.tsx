import { useEffect, useMemo, useState } from 'react'
import { useTabs } from '@/store/tabs'
import { Popover } from 'radix-ui'
import { ArrowUpLeft, ArrowUpRight, Bell, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { fmtRelative, fmtShortDate, fmtTime } from '@/lib/format'
import { fmtCount, fmtWeight } from '@/lib/money'
import { accountBalance, contactOf, useDb } from '@/store/db'
import { useSettings } from '@/store/settings'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Money } from '@/components/ui/Money'
import { toast } from '@/components/ui/Toast'
import { errorText } from '@/lib/bridge'
import { NM } from './messages'
import { APP_STARTED_AT, useNoticeUi, useNotices, type Notice } from './notices'
import { KIND_ICON, TONE_CHIP } from './kinds'
import type { Product } from '@/data/types'
import { primaryCalendar } from '@/components/ui/DateField'
import { leftText } from '@/features/inventory/expiry'
import { VM } from '@/features/inventory/messages'
import { daysLeft } from '../../../../shared/expiry'

function ExpiryFacts({ products }: { products: Product[] }) {
  const { lang, pick } = useI18n()
  const m = useMessages(NM)
  const vm = useMessages(VM)
  const dateMode = useSettings((s) => s.dateMode)
  return (
    <table className="w-full text-[13px]">
      <thead>
        <tr className="border-b border-rule text-xs text-ink-3">
          <th className="py-1.5 text-start font-medium" />
          <th className="py-1.5 text-end font-medium">{m('expiry.col.date')}</th>
          <th className="py-1.5 text-end font-medium">{m('expiry.col.left')}</th>
        </tr>
      </thead>
      <tbody>
        {products.map((p) => {
          const left = daysLeft(p.expiresOn!)
          return (
            <tr key={p.id} className="border-b border-rule-soft">
              <td className="py-3 text-ink">{pick(p.name)}</td>
              <td className="num py-3 text-end text-ink-2">{fmtShortDate(p.expiresOn!, lang, primaryCalendar(dateMode))}</td>
              <td className={cn('py-3 text-end font-semibold', left < 0 ? 'text-owe' : 'text-warn')}>{leftText(vm, lang, left)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function NoticeIcon({ notice, size = 'md' }: { notice: Notice; size?: 'md' | 'lg' }) {
  const Icon = KIND_ICON[notice.kind]
  return (
    <span className={cn('flex shrink-0 items-center justify-center rounded-full', TONE_CHIP[notice.tone], size === 'lg' ? 'size-11' : 'size-9')}>
      <Icon className={size === 'lg' ? 'size-5' : 'size-[18px]'} strokeWidth={1.75} />
    </span>
  )
}

/** Bell in the top bar: opens a pop-up list; each notice opens in its own window. */
export function NotificationsBell() {
  const { lang, dir } = useI18n()
  const m = useMessages(NM)
  // the bell lives outside the tabs: a notice opens its page in the tab in front
  const navigate = useTabs((s) => s.navigate)
  const { notices, now } = useNotices()
  const read = useNoticeUi((s) => s.read)
  const openNotice = useNoticeUi((s) => s.open)
  const markRead = useNoticeUi((s) => s.markRead)
  const [open, setOpen] = useState(false)
  const unread = notices.filter((n) => !read[n.id]).length
  const GoIcon = dir === 'rtl' ? ArrowUpLeft : ArrowUpRight

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={cn('relative inline-flex size-10 items-center justify-center rounded-lg text-ink-2 hover:bg-paper-2 hover:text-ink', open && 'bg-paper-2 text-ink')}
          aria-label={`${m('title')}${unread ? ` (${unread})` : ''}`}
          title={m('title')}
        >
          <Bell className="size-5" strokeWidth={1.75} />
          {unread > 0 && <span className="num absolute top-0 end-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-owe-fill px-1 text-[10px] font-semibold text-white">{unread}</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content dir={dir} align="end" sideOffset={8} collisionPadding={12} className="z-40 flex max-h-[min(560px,calc(100vh-90px))] w-[400px] flex-col overflow-hidden rounded-2xl bg-sheet shadow-pop outline-none data-[state=open]:animate-pop-in">
          <div className="flex items-center gap-3 border-b border-rule-soft px-5 py-4">
            <h2 className="flex-1 text-base font-semibold text-ink">{m('title')}</h2>
            {unread > 0 && (
              <button type="button" onClick={() => markRead(notices.map((n) => n.id))} className="rounded-md px-1.5 py-0.5 text-xs font-medium text-mada hover:underline">
                {m('markAll')}
              </button>
            )}
          </div>

          <ul className="min-h-0 flex-1 overflow-y-auto p-2">
            {notices.length === 0 && (
              <li className="px-8 py-12 text-center">
                <div className="text-sm font-medium text-ink">{m('empty')}</div>
                <div className="mt-1 text-xs text-ink-3">{m('emptyHint')}</div>
              </li>
            )}
            {notices.map((n) => {
              const isRead = !!read[n.id]
              return (
                <li key={n.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false)
                      openNotice(n.id)
                    }}
                    className="flex w-full items-start gap-3.5 rounded-lg px-3 py-3 text-start hover:bg-paper-2"
                  >
                    <NoticeIcon notice={n} />
                    <span className="min-w-0 flex-1 pe-8">
                      <span className={cn('block truncate text-[13.5px]', isRead ? 'text-ink-2' : 'font-semibold text-ink')}>{n.title}</span>
                      <span className="block truncate text-xs text-ink-3">{n.body}</span>
                      <span className="mt-1 block text-2xs text-ink-3">{fmtRelative(n.at, lang, now)}</span>
                    </span>
                    {!isRead && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-owe" aria-label={m('unread')} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false)
                      markRead([n.id])
                      navigate(n.to)
                    }}
                    className="absolute end-3 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-3 opacity-0 transition-opacity hover:bg-paper-2 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"
                    aria-label={`${m('go')}: ${n.goLabel}`}
                    title={n.goLabel}
                  >
                    <GoIcon className="size-4" />
                  </button>
                </li>
              )
            })}
          </ul>

          <div className="border-t border-rule-soft p-3">
            <Button
              variant="ghost"
              block
              onClick={() => {
                setOpen(false)
                navigate('/notifications')
              }}
            >
              {m('all')}
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** The pop window for one notice: what happened, the facts behind it, and where to go. */
export function NoticeDialog() {
  const { lang, pick } = useI18n()
  const m = useMessages(NM)
  const navigate = useTabs((s) => s.navigate)
  const dateMode = useSettings((s) => s.dateMode)
  const { notices, now } = useNotices()
  const openId = useNoticeUi((s) => s.openId)
  const close = useNoticeUi((s) => s.close)
  const updateReminder = useDb((s) => s.updateReminder)
  const txs = useDb((s) => s.transactions)
  // keep showing the notice that was opened even if it stops being active (e.g. marked done)
  const [last, setLast] = useState<Notice | null>(null)
  const live = useMemo(() => notices.find((n) => n.id === openId) ?? null, [notices, openId])
  useEffect(() => {
    if (live) setLast(live)
  }, [live])
  const n = openId ? live ?? last : null

  const go = () => {
    if (!n) return
    close()
    navigate(n.to)
  }

  return (
    <Dialog
      open={!!n}
      onOpenChange={(o) => !o && close()}
      width="max-w-md"
      title={
        n && (
          <span className="flex items-center gap-3">
            <NoticeIcon notice={n} size="lg" />
            <span className="min-w-0">
              <span className="block text-2xs font-medium text-ink-3">{m(`kind.${n.kind}`)}</span>
              <span className="block">{n.title}</span>
            </span>
          </span>
        )
      }
      footer={
        n && (
          <>
            <Button
              variant="ghost"
              className="me-auto"
              onClick={() => {
                close()
                navigate('/notifications')
              }}
            >
              {m('all')}
            </Button>
            {n.reminder && (
              <>
                <Button
                  onClick={() => {
                    updateReminder(n.reminder!.id, { at: new Date(Date.now() + 3_600_000).toISOString() }).catch((e) => toast(errorText(e), 'warn'))
                    toast(m('snoozedToast'), 'info')
                    close()
                  }}
                >
                  {m('snooze')}
                </Button>
                <Button
                  variant="cash"
                  onClick={() => {
                    updateReminder(n.reminder!.id, { done: true }).catch((e) => toast(errorText(e), 'warn'))
                    toast(m('doneToast'))
                    close()
                  }}
                >
                  {m('done')}
                </Button>
              </>
            )}
            <Button variant="primary" onClick={go}>
              {n.goLabel}
            </Button>
          </>
        )
      }
    >
      {n && (
        <div className="grid gap-5 text-sm">
          <div className="text-xs text-ink-3">
            {fmtShortDate(n.at, lang, dateMode)} · {fmtTime(n.at, lang)} · {fmtRelative(n.at, lang, now)}
          </div>

          {n.kind === 'reminder' && n.account && (
            <>
              <p className="border-s-4 border-mada-line ps-4 text-[15px] leading-relaxed text-ink">{n.reminder?.note}</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-ink-2">
                <dt>{m('reminder.go')}</dt>
                <dd className="font-medium text-ink">
                  <bdi>{contactOf(n.account).name}</bdi>
                </dd>
                {contactOf(n.account).phone && (
                  <>
                    <dt>☎</dt>
                    <dd className="num text-ink">{contactOf(n.account).phone}</dd>
                  </>
                )}
              </dl>
              <p className="text-xs text-ink-3">{m('privacy')}</p>
            </>
          )}

          {n.kind === 'limit' && n.account && n.account.creditLimit && (
            <LimitFacts balance={accountBalance(n.account, txs)} limit={n.account.creditLimit} />
          )}

          {n.kind === 'stock' && n.products && (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-rule text-xs text-ink-3">
                  <th className="py-1.5 text-start font-medium" />
                  <th className="py-1.5 text-end font-medium">{m('stock.col.qty')}</th>
                  <th className="py-1.5 text-end font-medium">{m('stock.col.reorder')}</th>
                </tr>
              </thead>
              <tbody>
                {n.products.map((p) => {
                  const w = p.units[0].saleType === 'weight'
                  const f = w ? fmtWeight : fmtCount
                  return (
                    <tr key={p.id} className="border-b border-rule-soft">
                      <td className="py-3 text-ink">{pick(p.name)}</td>
                      <td className="num py-3 text-end font-semibold text-owe">{f(p.stock ?? 0)}</td>
                      <td className="num py-3 text-end text-ink-2">{f(p.reorderAt ?? 0)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}

          {/* expiry (owner, 2026-11-28): each product with its date and what is left, nearest first */}
          {n.kind === 'expiry' && n.products && <ExpiryFacts products={n.products} />}

          {(n.kind === 'unclosed' || n.kind === 'backup' || n.kind === 'zatca') && <p className="leading-relaxed text-ink">{n.body}</p>}

          {n.kind === 'idle' && n.idle && (
            <ul className="grid gap-1">
              {n.idle.map(({ account, days }) => (
                <li key={account.id} className="flex items-center justify-between gap-4 border-b border-rule-soft py-3">
                  <bdi className="truncate text-ink">{contactOf(account).name}</bdi>
                  <span className="flex items-center gap-3">
                    <Money value={accountBalance(account, txs)} currency={account.currency} className="text-ink" />
                    <span className="num w-14 text-end text-xs text-ink-3">{days}d</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Dialog>
  )
}

function LimitFacts({ balance, limit }: { balance: number; limit: number }) {
  const pct = Math.min(balance / limit, 1.2)
  return (
    <div className="grid gap-2">
      <div className="flex items-baseline justify-between">
        <Money value={balance} className="text-2xl font-semibold text-ink" />
        <span className="text-ink-2">
          / <Money value={limit} />
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-paper-2" role="meter" aria-valuenow={Math.round(pct * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn('h-full rounded-full', pct >= 1 ? 'bg-owe' : 'bg-warn')} style={{ width: `${Math.min(pct, 1) * 100}%` }} />
      </div>
      <div className="num text-end text-xs text-ink-3">{Math.round((balance / limit) * 100)}%</div>
    </div>
  )
}

/**
 * When a reminder comes due while the app is open, it pops up beside the bell
 * (in-app; Windows system notifications come with the back-end).
 */
export function ReminderPop() {
  const { lang } = useI18n()
  const m = useMessages(NM)
  const { notices } = useNotices()
  const popped = useNoticeUi((s) => s.popped)
  const markPopped = useNoticeUi((s) => s.markPopped)
  const openNotice = useNoticeUi((s) => s.open)
  const [showing, setShowing] = useState<Notice | null>(null)

  useEffect(() => {
    if (showing) return
    const due = notices.find((n) => n.kind === 'reminder' && !popped[n.id] && new Date(n.at).getTime() >= APP_STARTED_AT)
    if (due) {
      markPopped(due.id)
      setShowing(due)
    }
  }, [notices, popped, showing, markPopped])

  if (!showing) return null
  return (
    <div role="alert" className="fixed end-6 top-[80px] z-30 w-[360px] animate-slide-up rounded-2xl bg-sheet p-5 shadow-pop short:top-[64px]">
      <div className="flex items-start gap-4">
        <NoticeIcon notice={showing} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-mada">
            {m('dueNow')} · {fmtTime(showing.at, lang)}
          </div>
          <div className="mt-1 truncate text-[15px] font-semibold text-ink">{showing.title}</div>
          <p className="mt-1 line-clamp-2 text-sm text-ink-2">{showing.body}</p>
        </div>
        <button type="button" onClick={() => setShowing(null)} className="-me-1 -mt-1 inline-flex size-7 items-center justify-center rounded-md text-ink-3 hover:bg-paper-2 hover:text-ink" aria-label={m('later')}>
          <X className="size-4" />
        </button>
      </div>
      <div className="mt-5 flex justify-end gap-3">
        <Button size="sm" variant="ghost" onClick={() => setShowing(null)}>
          {m('later')}
        </Button>
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            openNotice(showing.id)
            setShowing(null)
          }}
        >
          {m('open')}
        </Button>
      </div>
    </div>
  )
}

