import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Database } from 'better-sqlite3'
import { openSqlite } from './connection'

/**
 * File-level work on the shop's database that needs no Electron: consistent
 * copies, checking a copy opens and is sound, removing the files. Kept apart
 * from the app wrapper so it can be tested.
 */
export interface ShopPaths {
  /** the folder that holds data/ and backups/ */
  root: string
  file: string
  key: string
  backups: string
}

export function shopPaths(root: string): ShopPaths {
  return { root, file: join(root, 'data', 'shop.db'), key: join(root, 'data', 'shop.key'), backups: join(root, 'backups') }
}

/** "2026-11-04T10-15-30" for file names */
export const fileStamp = (d = new Date()) => d.toISOString().slice(0, 19).replace(/:/g, '-')

/** the database's own files: the file itself and its write-ahead log */
export const dbFiles = (file: string) => [file, `${file}-wal`, `${file}-shm`]

/**
 * A consistent copy of an open database (same encryption, same key): the
 * write-ahead log is folded into the file first, then the file is copied.
 */
export function copyOpenDatabase(sqlite: Database, file: string, dest: string): number {
  mkdirSync(join(dest, '..'), { recursive: true })
  sqlite.pragma('wal_checkpoint(TRUNCATE)')
  copyFileSync(file, dest)
  return statSync(dest).size
}

/** true when the copy opens with the key and SQLite finds nothing wrong in it; leaves it as one file */
export function copyIsSound(dest: string, keyHex: string | null): boolean {
  if (!existsSync(dest)) return false
  let copy: Database | null = null
  try {
    copy = openSqlite(dest, keyHex, { copy: true })
    return copy.pragma('quick_check', { simple: true }) === 'ok'
  } catch {
    return false
  } finally {
    copy?.close()
  }
}

export function removeDatabaseFiles(file: string): void {
  for (const f of dbFiles(file)) rmSync(f, { force: true })
}
