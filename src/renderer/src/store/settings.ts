import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Lang } from '@/data/types'

/** g = Gregorian, h = Hijri (Umm al-Qura); order = which comes first */
export type DateMode = 'gh' | 'hg' | 'g' | 'h'
/** the app's colours: light (default) or dark, chosen in Settings → Dates and language */
export type Theme = 'light' | 'dark'

interface SettingsState {
  lang: Lang
  dateMode: DateMode
  theme: Theme
  railCollapsed: boolean
  /** below-minimum price: ask for manager approval, or block outright */
  belowMinPolicy: 'approval' | 'block'
  /** starting choice for a new product: its cost follows purchases (weighted average) or stays as typed (owner, 2026-11-04) */
  avgCostDefault: boolean
  /** desktop app: start with Windows, so reminders and the daily copy do not wait for someone to open it (owner's decision 9) */
  autoStart: boolean
  /** «حجم العرض» (owner, 2026-11-28): the whole window at 90 %, 100 % or 110 % */
  zoom: number
  setLang: (lang: Lang) => void
  setDateMode: (mode: DateMode) => void
  setTheme: (theme: Theme) => void
  toggleRail: () => void
}

// Front-end phase: per-machine UI preferences live in localStorage.
export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      lang: 'ar',
      dateMode: 'gh',
      theme: 'light',
      railCollapsed: false,
      belowMinPolicy: 'approval',
      avgCostDefault: true,
      autoStart: true,
      zoom: 1,
      setLang: (lang) => set({ lang }),
      setDateMode: (dateMode) => set({ dateMode }),
      setTheme: (theme) => set({ theme }),
      toggleRail: () => set((s) => ({ railCollapsed: !s.railCollapsed }))
    }),
    { name: 'shop-manager.settings' }
  )
)
