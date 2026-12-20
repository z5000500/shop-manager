import { create } from 'zustand'
import type { BackupRow } from '../../../shared/api'
import { call, hasDatabase } from '@/lib/bridge'
import { can } from './session'

/**
 * The copies of the shop's data the app knows of (owner only): the automatic
 * one made every 24 hours, password files the owner made, and copies the app
 * took before a risky change. Read when the app opens and every half hour,
 * so a copy that is late or failed shows as a notification.
 */
interface BackupState {
  rows: BackupRow[]
  folder: string
  loaded: boolean
  refresh: () => Promise<void>
}

export const useBackups = create<BackupState>()((set) => ({
  rows: [],
  folder: '',
  loaded: false,
  refresh: async () => {
    if (!hasDatabase || !can('users')) return
    const r = await call('backup.list', undefined)
    set({ rows: r.rows, folder: r.folder, loaded: true })
  }
}))

let timer: ReturnType<typeof setInterval> | undefined
export function watchBackups(): void {
  if (!hasDatabase || timer) return
  const read = () => void useBackups.getState().refresh().catch(() => undefined)
  read()
  // the first automatic copy is made a minute after the app opens
  setTimeout(read, 90_000)
  timer = setInterval(read, 30 * 60_000)
}

/** the newest copy that is sound: what the shop could go back to */
export const lastGoodBackup = (rows: BackupRow[]): BackupRow | undefined => rows.find((b) => b.ok && (b.kind === 'daily' || b.kind === 'manual'))
