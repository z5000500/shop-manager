import { create } from 'zustand'
import type { SessionInfo } from '../../../shared/api'
import { roleCan, type Cap } from '../../../shared/permissions'
import type { Role } from '@/data/types'
import { call, hasDatabase } from '@/lib/bridge'

/**
 * Who is working at this computer. In the desktop app it comes from the main
 * process (the owner signs in with a password, the others with a PIN); the
 * browser preview has no sign-in and shows everything as the owner.
 */
interface SessionState {
  info: SessionInfo | null
  /** the app is covered by the sign-in screen until someone signs in again */
  locked: boolean
  setInfo: (info: SessionInfo) => void
  lock: () => Promise<void>
  /** signs in; when someone else takes over, the whole app starts again with their data */
  signIn: (userId: string, secret: string) => Promise<void>
}

export const useSession = create<SessionState>()((set, get) => ({
  info: null,
  locked: false,
  setInfo: (info) => set({ info }),
  lock: async () => {
    if (!hasDatabase) return
    await call('session.lock', undefined)
    set({ locked: true })
  },
  signIn: async (userId, secret) => {
    const before = get().info?.user?.id
    const info = await call('session.signIn', { userId, secret })
    // another person's pages and figures differ: start again rather than show the last person's screen
    if (get().locked && before && before !== info.user?.id) {
      window.location.hash = '#/'
      window.location.reload()
      return
    }
    set({ info, locked: false })
  }
}))

/** the role working now; the owner in the browser preview and while signing in is off */
export const currentRole = (): Role => useSession.getState().info?.user?.role ?? 'owner'
export const can = (cap: Cap): boolean => roleCan(currentRole(), cap)

/** for screens: re-renders when the person working changes */
export function useCan(cap: Cap): boolean {
  return useSession((s) => roleCan(s.info?.user?.role ?? 'owner', cap))
}
export const useRole = (): Role => useSession((s) => s.info?.user?.role ?? 'owner')
