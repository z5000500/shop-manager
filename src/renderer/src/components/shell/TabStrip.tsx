import { useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useRole } from '@/store/session'
import { useTabs, pathnameOf } from '@/store/tabs'
import { homeOf, roleCan } from '../../../../shared/permissions'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { NAV, titleFor } from './nav'

const iconFor = (path: string) => NAV.flatMap((g) => g.items).find((it) => it.to === path)?.icon

/**
 * The row of open tabs in the top bar, like a browser's: click to bring one
 * to the front, × or a middle click to close it, + for a new till tab.
 * Ctrl+T opens one, Ctrl+W closes the one in front, Ctrl+Tab moves along,
 * Ctrl+1…9 jumps. A tab holding an unfinished sale asks before it closes.
 */
export function TabStrip() {
  const { t } = useI18n()
  const role = useRole()
  const tabs = useTabs((s) => s.tabs)
  const activeId = useTabs((s) => s.activeId)
  const activate = useTabs((s) => s.activate)
  const close = useTabs((s) => s.close)
  const open = useTabs((s) => s.open)
  const cycle = useTabs((s) => s.cycle)
  const guards = useTabs((s) => s.guards)
  const [closing, setClosing] = useState<{ id: string; why: string } | null>(null)
  // a new tab opens the till for whoever may sell; otherwise the role's first page
  const fresh = roleCan(role, 'sell') ? '/pos' : homeOf(role)

  const tryClose = (id: string) => {
    const why = guards[id]?.()
    if (why) setClosing({ id, why })
    else close(id)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      // a window or a menu is open: it keeps the keyboard
      if (document.querySelector('[role="dialog"]')) return
      // key positions, so the shortcuts are the same on the Arabic layout
      if (e.code === 'KeyT') open(fresh)
      else if (e.code === 'KeyW') tryClose(useTabs.getState().activeId)
      else if (e.key === 'Tab') cycle(e.shiftKey ? -1 : 1)
      else if (/^Digit[1-9]$/.test(e.code)) {
        const tab = useTabs.getState().tabs[Number(e.code.slice(5)) - 1]
        if (tab) activate(tab.id)
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh, guards])

  return (
    <div className="flex min-w-0 items-center gap-1" role="tablist">
      {tabs.map((tab) => {
        const path = pathnameOf(tab.path)
        const Icon = iconFor(path)
        const on = tab.id === activeId
        return (
          <div
            key={tab.id}
            role="tab"
            tabIndex={0}
            aria-selected={on}
            onClick={() => activate(tab.id)}
            onAuxClick={(e) => e.button === 1 && tryClose(tab.id)}
            onKeyDown={(e) => e.key === 'Enter' && activate(tab.id)}
            className={cn(
              'group flex h-9 min-w-0 max-w-[220px] cursor-default select-none items-center gap-2 rounded-lg pe-1 ps-3 transition-colors',
              on ? 'bg-paper-2 text-[15px] font-semibold text-ink ring-1 ring-rule' : 'text-sm text-ink-2 hover:bg-paper-2/60 hover:text-ink'
            )}
          >
            {Icon && <Icon className="size-4 shrink-0" strokeWidth={1.75} />}
            <span className="truncate">{t(titleFor(path))}</span>
            {tabs.length > 1 ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  tryClose(tab.id)
                }}
                aria-label={t('tabs.close')}
                title={t('tabs.close')}
                className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-md text-ink-3 hover:bg-rule-soft hover:text-ink', !on && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}
              >
                <X className="size-3.5" />
              </button>
            ) : (
              <span className="w-2" />
            )}
          </div>
        )
      })}
      <button type="button" onClick={() => open(fresh)} aria-label={t('tabs.new')} title={t('tabs.newHint')} className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-paper-2 hover:text-ink">
        <Plus className="size-4" />
      </button>

      <Dialog
        open={!!closing}
        onOpenChange={(o) => !o && setClosing(null)}
        title={t('tabs.closeAsk')}
        description={closing?.why}
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => setClosing(null)} autoFocus>
              {t('tabs.keep')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (closing) close(closing.id)
                setClosing(null)
              }}
            >
              {t('tabs.closeAnyway')}
            </Button>
          </>
        }
      >
        <span />
      </Dialog>
    </div>
  )
}
