import { useEffect, useLayoutEffect } from 'react'
import { useDb } from '@/store/db'
import { useShop } from '@/store/shop'
import { useSettings } from '@/store/settings'
import { useTabs } from '@/store/tabs'
import { Direction } from 'radix-ui'
import { useI18n } from '@/lib/i18n'
import { Toaster } from '@/components/ui/Toast'
import { Rail } from './Rail'
import { Topbar } from './Topbar'
import { TabView } from './TabView'
import { NoticeDialog, ReminderPop } from '@/features/notifications/NoticeCenter'
import { SignInScreen } from '@/features/auth/SignInScreen'
import { useRole, useSession } from '@/store/session'
import { homeOf } from '../../../../shared/permissions'

export function AppShell() {
  const { lang, dir, pick } = useI18n()
  const shopName = useShop((s) => pick(s.org.name).trim())
  const theme = useSettings((s) => s.theme)
  const role = useRole()
  const locked = useSession((s) => s.locked)
  const tabs = useTabs((s) => s.tabs)
  const activeId = useTabs((s) => s.activeId)
  const open = useTabs((s) => s.open)

  // there is always a tab: the first one opens on the role's own first page, and so does a new one when the last is closed
  useEffect(() => {
    // read the store itself: in development React runs this twice, and both runs would otherwise open a tab
    if (!useTabs.getState().tabs.length) open(homeOf(role))
  }, [tabs.length, open, role])

  // light or dark colours (Settings → Dates and language), set before the first paint
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
    root.style.colorScheme = theme
  }, [theme])
  // salaries are recorded on their pay day, checked every minute while the app is open
  useEffect(() => {
    const run = () => void useDb.getState().ensureAccruals().catch(() => undefined)
    run()
    const id = setInterval(run, 60_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = dir
    // the window carries the shop's name once it is saved, like the side bar
    document.title = shopName || (lang === 'ar' ? 'مدير المحل' : 'Shop Manager')
  }, [lang, dir, shopName])

  return (
    <Direction.Provider dir={dir}>
      {locked && <SignInScreen overlay />}
      <div className="flex h-full" inert={locked} aria-hidden={locked}>
        <Rail />
        <main className="flex min-w-0 flex-1 flex-col">
          <Topbar />
          <div className="min-h-0 flex-1">
            {tabs.map((tab) => (
              <TabView key={tab.id} tab={tab} active={tab.id === activeId} />
            ))}
          </div>
        </main>
      </div>
      <NoticeDialog />
      <ReminderPop />
      <Toaster />
    </Direction.Provider>
  )
}
