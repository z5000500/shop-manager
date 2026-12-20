import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router'
import { Tooltip } from 'radix-ui'
import { useI18n } from '@/lib/i18n'
import { fmtLongDate, fmtTime } from '@/lib/format'
import { useSettings } from '@/store/settings'
import { useDb } from '@/store/db'
import { NotificationsBell } from '@/features/notifications/NoticeCenter'
import { Badge } from '@/components/ui/Badge'
import { titleFor } from './nav'

const SLOT_ID = 'topbar-slot'

/** Pages put their own header items (invoice number, page actions) into the top bar. */
export function TopbarSlot({ children }: { children: React.ReactNode }) {
  const [node, setNode] = useState<HTMLElement | null>(null)
  useEffect(() => setNode(document.getElementById(SLOT_ID)), [])
  return node ? createPortal(children, node) : null
}

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

export function Topbar() {
  const { t, lang } = useI18n()
  const { pathname } = useLocation()
  const dateMode = useSettings((s) => s.dateMode)
  const now = useNow()
  const openShift = useDb((s) => [...s.shifts].reverse().find((x) => !x.closedAt))

  return (
    <header className="flex h-[68px] short:h-[56px] shrink-0 items-center gap-4 border-b border-rule-soft bg-paper px-8 short:px-6">
      <h1 className="shrink-0 whitespace-nowrap text-xl font-bold tracking-[-0.01em] text-ink">{t(titleFor(pathname))}</h1>
      <div id={SLOT_ID} className="flex min-w-0 items-center gap-4" />
      <div className="flex-1" />

      {openShift ? (
        <Badge tone="cash" icon={<span className="size-1.5 rounded-full bg-cash" />}>
          {t('shell.shiftOpen', { time: fmtTime(openShift.openedAt, lang) })}
        </Badge>
      ) : (
        <Badge tone="warn">{t('shell.shiftClosed')}</Badge>
      )}

      <Tooltip.Provider delayDuration={200}>
        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <span tabIndex={0} className="rounded-full">
              <Badge tone="warn">{t('app.demo')}</Badge>
            </span>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content sideOffset={6} className="z-50 max-w-64 rounded-lg bg-ink px-3 py-2 text-xs leading-relaxed text-paper shadow-pop">
              {t('app.demoHint')}
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      </Tooltip.Provider>

      {/* both calendars in full: one line on wide screens, Gregorian over Hijri when space is short (never cut off) */}
      <span className="hidden shrink-0 flex-col text-end text-[13px] leading-snug text-ink-2 xl:flex 2xl:flex-row 2xl:gap-1.5 2xl:text-sm">
        {fmtLongDate(now, lang, dateMode, true)
          .split(' · ')
          .map((part, i) => (
            <span key={i} className="whitespace-nowrap">
              {i > 0 && <span className="hidden 2xl:inline">· </span>}
              {part}
            </span>
          ))}
      </span>

      {/* the language is changed in Settings → Dates and language */}
      <NotificationsBell />
    </header>
  )
}
