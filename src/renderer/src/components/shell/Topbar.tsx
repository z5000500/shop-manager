import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Tooltip } from 'radix-ui'
import { useI18n } from '@/lib/i18n'
import { fmtLongDate, fmtTime } from '@/lib/format'
import { useSettings } from '@/store/settings'
import { useDb } from '@/store/db'
import { hasDatabase } from '@/lib/bridge'
import { NotificationsBell } from '@/features/notifications/NoticeCenter'
import { Badge } from '@/components/ui/Badge'
import { Unlock } from 'lucide-react'
import { useCan } from '@/store/session'
import { useTabs } from '@/store/tabs'
import { TabStrip } from './TabStrip'
import { useTab } from './TabView'

const SLOT_ID = 'topbar-slot'

/** Pages put their own header items (invoice number, page actions) into the top bar; only the tab in front shows its own. */
export function TopbarSlot({ children }: { children: React.ReactNode }) {
  const { active } = useTab()
  const [node, setNode] = useState<HTMLElement | null>(null)
  useEffect(() => setNode(document.getElementById(SLOT_ID)), [])
  return node && active ? createPortal(children, node) : null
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
  const dateMode = useSettings((s) => s.dateMode)
  const now = useNow()
  // the shift taking money now (an older one ended by a newer shift only waits for its closing)
  const openShift = useDb((s) => [...s.shifts].reverse().find((x) => !x.closedAt && !x.endedAt))
  const mayOpenShift = useCan('closing')
  const shiftBadge = openShift ? (
    <Badge tone="cash" icon={<span className="size-1.5 rounded-full bg-cash" />}>
      {t('shell.shiftOpen', { time: fmtTime(openShift.openedAt, lang) })}
    </Badge>
  ) : (
    <Badge tone="warn" icon={mayOpenShift ? <Unlock className="size-3.5" /> : undefined}>
      {t('shell.shiftClosed')}
    </Badge>
  )

  return (
    <header className="flex h-[68px] short:h-[56px] shrink-0 items-center gap-4 border-b border-rule-soft bg-paper px-8 short:px-6">
      {/* the open tabs stand where the page title stood: the one in front is the title */}
      <TabStrip />
      <div id={SLOT_ID} className="flex min-w-0 shrink-0 items-center gap-4" />
      <div className="flex-1" />

      {/* the shift badge goes to the page that opens and closes shifts (owner, 2026-11-28), for whoever may use it */}
      {mayOpenShift ? (
        <button
          type="button"
          onClick={() => useTabs.getState().navigate('/closing')}
          title={t(openShift ? 'shell.shiftGoClose' : 'shell.shiftGoOpen')}
          className="shrink-0 rounded-full transition-[filter] hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mada-line"
        >
          {shiftBadge}
        </button>
      ) : (
        shiftBadge
      )}

      {/* only the browser preview runs on demo data; the desktop app shows the shop's own records */}
      {!hasDatabase && (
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
      )}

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
