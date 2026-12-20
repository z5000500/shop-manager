import { useState } from 'react'
import { useNavigate } from 'react-router'
import { CalendarClock, Check } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { fmtRelative, fmtShortDate, fmtTime } from '@/lib/format'
import { useSettings } from '@/store/settings'
import { useDb } from '@/store/db'
import { Button } from '@/components/ui/Button'
import { Segmented } from '@/components/ui/Segmented'
import { toast } from '@/components/ui/Toast'
import { errorText } from '@/lib/bridge'
import { NM } from './messages'
import { useNoticeUi, useNotices, type NoticeKind } from './notices'
import { NoticeIcon } from './NoticeCenter'

const KINDS: NoticeKind[] = ['reminder', 'limit', 'stock', 'expiry', 'unclosed', 'idle', 'backup', 'zatca']

export function NotificationsPage() {
  const { lang } = useI18n()
  const m = useMessages(NM)
  const navigate = useNavigate()
  const dateMode = useSettings((s) => s.dateMode)
  const { notices, upcoming, now } = useNotices()
  const read = useNoticeUi((s) => s.read)
  const openNotice = useNoticeUi((s) => s.open)
  const markRead = useNoticeUi((s) => s.markRead)
  const accounts = useDb((s) => s.accounts)
  const contacts = useDb((s) => s.contacts)
  const updateReminder = useDb((s) => s.updateReminder)
  const [show, setShow] = useState<'all' | 'unread'>('all')
  const [kind, setKind] = useState<NoticeKind | null>(null)

  const list = notices.filter((n) => (show === 'all' || !read[n.id]) && (!kind || n.kind === kind))
  const unread = notices.filter((n) => !read[n.id]).length
  const nameOf = (accountId: string) => {
    const a = accounts.find((x) => x.id === accountId)
    return contacts.find((c) => c.id === a?.contactId)?.name ?? ''
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-[1280px] gap-12 px-10 py-8 short:px-8 short:py-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="min-w-0">
          <div className="flex flex-wrap items-center gap-3 border-b border-rule pb-5">
            <Segmented
              value={show}
              onChange={setShow}
              options={[
                { value: 'all', label: m('allTab') },
                { value: 'unread', label: `${m('unread')} · ${unread}` }
              ]}
            />
            <div className="flex flex-wrap gap-2">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(kind === k ? null : k)}
                  aria-pressed={kind === k}
                  className={cn('h-9 rounded-full border px-4 text-[13px] font-medium transition-colors', kind === k ? 'border-rail bg-rail text-on-rail' : 'border-rule bg-field text-ink-2 hover:text-ink')}
                >
                  {m(`kind.${k}`)}
                </button>
              ))}
            </div>
            <div className="flex-1" />
            {unread > 0 && (
              <Button size="sm" variant="ghost" onClick={() => markRead(notices.map((n) => n.id))}>
                {m('markAll')}
              </Button>
            )}
          </div>

          {list.length === 0 && (
            <div className="px-8 py-20 text-center">
              <div className="text-[15px] font-medium text-ink">{m('empty')}</div>
              <div className="mt-1 text-sm text-ink-3">{m('emptyHint')}</div>
            </div>
          )}

          <ul>
            {list.map((n) => {
              const isRead = !!read[n.id]
              return (
                <li key={n.id} className="flex items-start gap-4 border-b border-rule-soft py-5 last:border-b-0">
                  <NoticeIcon notice={n} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {!isRead && <span className="size-2 shrink-0 rounded-full bg-owe" aria-label={m('unread')} />}
                      <span className={cn('truncate text-[15px]', isRead ? 'text-ink' : 'font-semibold text-ink')}>{n.title}</span>
                    </div>
                    <p className="mt-1 text-sm text-ink-2">{n.body}</p>
                    <p className="mt-1.5 text-xs text-ink-3">
                      {m(`kind.${n.kind}`)} · {fmtRelative(n.at, lang, now)} · {fmtShortDate(n.at, lang, dateMode)} {fmtTime(n.at, lang)}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button size="sm" onClick={() => openNotice(n.id)}>
                      {m('details')}
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        markRead([n.id])
                        navigate(n.to)
                      }}
                    >
                      {n.goLabel}
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>

        <aside className="min-w-0 lg:border-s lg:border-rule-soft lg:ps-10">
          <h2 className="flex items-center gap-2 border-b border-rule pb-5 text-base font-semibold text-ink">
            <CalendarClock className="size-4 text-rail-ink" />
            {m('upcoming')}
          </h2>
          {upcoming.length === 0 && <p className="py-8 text-sm text-ink-3">{m('noUpcoming')}</p>}
          <ul>
            {upcoming.map((r) => (
              <li key={r.id} className="flex items-start gap-4 border-b border-rule-soft py-4 last:border-b-0">
                <div className="w-[74px] shrink-0 text-xs text-ink-2">
                  <div className="font-medium text-ink">{fmtShortDate(r.at, lang, 'g')}</div>
                  <div>{fmtTime(r.at, lang)}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <bdi className="block truncate text-sm font-medium text-ink">{nameOf(r.accountId)}</bdi>
                  <p className="text-xs text-ink-2">{r.note}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    updateReminder(r.id, { done: true }).catch((e) => toast(errorText(e), 'warn'))
                    toast(m('doneToast'))
                  }}
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-cash-soft hover:text-cash"
                  aria-label={m('done')}
                  title={m('done')}
                >
                  <Check className="size-4" />
                </button>
              </li>
            ))}
          </ul>
          <p className="border-t border-rule-soft pt-4 text-xs leading-relaxed text-ink-3">{m('privacy')}</p>
        </aside>
      </div>
    </div>
  )
}
