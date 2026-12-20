import { create } from 'zustand'

/*
 * Tabs, like a browser's (owner, 2026-11-16): each tab is a page with its own
 * state kept alive while another tab is in front, so the till can be opened
 * twice, or a page left half-way and come back to. Every tab has its own
 * router (components/shell/TabView.tsx); this store only remembers which tabs
 * exist, where each one is, and which is in front.
 */

export interface Tab {
  id: string
  /** the page and its query, e.g. "/invoices?no=000952" */
  path: string
}

interface TabsState {
  tabs: Tab[]
  activeId: string
  /** a page that should not be closed without a word (an unfinished sale) says why */
  guards: Record<string, () => string | null>
  /** a new tab on this page; it comes to the front unless `background` */
  open: (path: string, background?: boolean) => string
  activate: (id: string) => void
  close: (id: string) => void
  /** the tab in front goes to this page (the side bar, a notice) */
  navigate: (path: string) => void
  /** a tab's own router moved: remember where it is */
  setPath: (id: string, path: string) => void
  setGuard: (id: string, guard: (() => string | null) | null) => void
  /** the next (+1) or previous (−1) tab comes to the front */
  cycle: (delta: number) => void
}

let seq = 0
const newId = () => `tab${Date.now().toString(36)}${(seq++).toString(36)}`

export const useTabs = create<TabsState>()((set) => ({
  tabs: [],
  activeId: '',
  guards: {},
  open: (path, background) => {
    const id = newId()
    set((s) => ({ tabs: [...s.tabs, { id, path }], activeId: background ? s.activeId : id }))
    return id
  },
  activate: (id) => set((s) => (s.tabs.some((t) => t.id === id) ? { activeId: id } : {})),
  close: (id) =>
    set((s) => {
      const i = s.tabs.findIndex((t) => t.id === id)
      if (i < 0) return {}
      const tabs = s.tabs.filter((t) => t.id !== id)
      const { [id]: _gone, ...guards } = s.guards
      // closing the front tab shows its neighbour, like a browser
      const activeId = tabs.length === 0 ? '' : s.activeId === id ? tabs[Math.min(i, tabs.length - 1)].id : s.activeId
      return { tabs, activeId, guards }
    }),
  navigate: (path) => set((s) => ({ tabs: s.tabs.map((t) => (t.id === s.activeId ? { ...t, path } : t)) })),
  setPath: (id, path) => set((s) => (s.tabs.some((t) => t.id === id && t.path !== path) ? { tabs: s.tabs.map((t) => (t.id === id ? { ...t, path } : t)) } : {})),
  setGuard: (id, guard) =>
    set((s) => {
      const guards = { ...s.guards }
      if (guard) guards[id] = guard
      else delete guards[id]
      return { guards }
    }),
  cycle: (delta) =>
    set((s) => {
      const i = s.tabs.findIndex((t) => t.id === s.activeId)
      if (i < 0 || s.tabs.length < 2) return {}
      return { activeId: s.tabs[(i + delta + s.tabs.length) % s.tabs.length].id }
    })
}))

export const activeTab = (s: TabsState): Tab | undefined => s.tabs.find((t) => t.id === s.activeId)
/** "/invoices?no=5" → "/invoices" */
export const pathnameOf = (path: string): string => path.split('?')[0] || '/'
