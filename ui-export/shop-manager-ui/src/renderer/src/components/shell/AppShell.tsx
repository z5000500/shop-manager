import { useEffect, useLayoutEffect } from 'react'
import { useDb } from '@/store/db'
import { useShop } from '@/store/shop'
import { useSettings } from '@/store/settings'
import { Outlet } from 'react-router'
import { Direction } from 'radix-ui'
import { useI18n } from '@/lib/i18n'
import { Toaster } from '@/components/ui/Toast'
import { Rail } from './Rail'
import { Topbar } from './Topbar'
import { NoticeDialog, ReminderPop } from '@/features/notifications/NoticeCenter'

export function AppShell() {
  const { lang, dir, pick } = useI18n()
  const shopName = useShop((s) => pick(s.org.name).trim())
  const theme = useSettings((s) => s.theme)

  // light or dark colours (Settings → Dates and language), set before the first paint
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
    root.style.colorScheme = theme
  }, [theme])

  // salaries are recorded on their pay day, checked every minute while the app is open
  useEffect(() => {
    const run = () => useDb.getState().ensureAccruals()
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
      <div className="flex h-full">
        <Rail />
        <main className="flex min-w-0 flex-1 flex-col">
          <Topbar />
          <div className="min-h-0 flex-1">
            <Outlet />
          </div>
        </main>
      </div>
      <NoticeDialog />
      <ReminderPop />
      <Toaster />
    </Direction.Provider>
  )
}
