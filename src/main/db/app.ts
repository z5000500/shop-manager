import { app, safeStorage } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Database } from 'better-sqlite3'
import { desc, eq } from 'drizzle-orm'
import type { BackupRow, DbStatus } from '../../shared/api'
import { openBackupFile, readBackupHeader, rekeyCopy, writeBackupFile, type BackupHeader } from './backup'
import { drizzleOf, openSqlite, WrongKeyError, type Db } from './connection'
import { copyIsSound, copyOpenDatabase, fileStamp, removeDatabaseFiles, shopPaths, type ShopPaths } from './files'
import { uuidv7 } from './ids'
import { createKeyFile, KeyUnreadableError, readKeyFile } from './key'
import { LATEST_VERSION, migrate, NewerDatabaseError, schemaVersion } from './migrate'
import { auditLog, backups, organization } from './schema'
import { seedNewShop } from './seed'

/**
 * The shop's database inside the desktop app. One file, encrypted with a key
 * that never leaves this computer: the key is locked by Windows for this user
 * (src/main/db/key.ts), so the file is unreadable anywhere else. Moving a shop
 * to another computer goes through a password backup (phase 7).
 */
interface Open {
  sqlite: Database
  db: Db
  key: string
}

let open: Open | null = null
let status: DbStatus = { status: 'error', code: 'failed', message: 'The database has not started yet.' }

export const paths = (): ShopPaths => shopPaths(app.getPath('userData'))
export const dbStatus = () => status

/** the open database; operations call this, and fail cleanly when the database could not open */
export function database(): Open {
  if (!open) throw Object.assign(new Error(status.status === 'error' ? status.message : 'The database is not open.'), { code: 'not-ready' })
  return open
}

function readKey(file: string): string {
  const key = readKeyFile(file)
  if (key !== null) return key
  // a key saved by the first test builds through Electron's own storage: convert it to the Windows lock
  try {
    const old = safeStorage.decryptString(readFileSync(file))
    createKeyFile(file, old)
    return old
  } catch (e) {
    throw new KeyUnreadableError((e as Error).message)
  }
}

function createKey(file: string): string {
  const key = randomBytes(32).toString('hex')
  mkdirSync(dirname(file), { recursive: true })
  createKeyFile(file, key)
  return key
}

/** opens the shop's database, creating and setting up a new shop when there is none */
export function startDatabase(): DbStatus {
  const p = paths()
  mkdirSync(dirname(p.file), { recursive: true })
  const pendingBackups: { kind: 'before-upgrade'; path: string; size: number; ok: boolean; version: number }[] = []
  try {
    const exists = existsSync(p.file)
    // never make a new key for an existing file: that would lock the shop out of its own data
    if (exists && !existsSync(p.key)) {
      return (status = { status: 'error', code: 'key-missing', message: 'The key for this shop’s database is missing on this computer. Restore a backup.' })
    }
    if (!exists) removeDatabaseFiles(p.file)
    const key = existsSync(p.key) ? readKey(p.key) : createKey(p.key)
    const sqlite = openSqlite(p.file, key)
    const { from } = migrate(sqlite, (version) => {
      const dest = join(p.backups, `shop-before-upgrade-v${version}-${fileStamp()}.db`)
      const size = copyOpenDatabase(sqlite, p.file, dest)
      const ok = copyIsSound(dest, key)
      if (!ok) throw new Error('The copy taken before upgrading the database is not sound; the upgrade was not started.')
      pendingBackups.push({ kind: 'before-upgrade', path: dest, size, ok, version })
    })
    const db = drizzleOf(sqlite)
    const now = new Date().toISOString()
    if (from === 0) seedNewShop(db, now)
    for (const b of pendingBackups) db.insert(backups).values({ id: uuidv7(), at: now, kind: b.kind, path: b.path, size: b.size, schemaVersion: b.version, ok: b.ok }).run()
    open = { sqlite, db, key }
    return (status = { status: 'ready', version: schemaVersion(sqlite), created: from === 0 })
  } catch (e) {
    open = null
    if (e instanceof KeyUnreadableError) return (status = { status: 'error', code: 'key-unreadable', message: `The key for this shop’s database cannot be unlocked on this computer. Restore a backup. (${e.message})` })
    if (e instanceof WrongKeyError) return (status = { status: 'error', code: 'wrong-key', message: e.message })
    if (e instanceof NewerDatabaseError) return (status = { status: 'error', code: 'newer', message: e.message })
    return (status = { status: 'error', code: 'failed', message: e instanceof Error ? e.message : String(e) })
  }
}

export function stopDatabase(): void {
  if (!open) return
  try {
    open.sqlite.pragma('wal_checkpoint(TRUNCATE)')
  } finally {
    open.sqlite.close()
    open = null
  }
}

/**
 * Erases the whole shop from this computer (owner's request, 2026-11-04).
 * The owner chooses first whether a backup is kept (owner, 2026-11-13). When it
 * is, a full copy goes to the backups folder and is checked first; if the copy
 * is not sound nothing is deleted. The key stays, so a copy can be restored
 * here. Then a new, empty shop is created.
 */
export function eraseShop(withBackup: boolean): { backupFile: string | null } {
  const o = database()
  const p = paths()
  let kept: { path: string; size: number; version: number } | null = null
  if (withBackup) {
    const dest = join(p.backups, `shop-before-delete-${fileStamp()}.db`)
    const version = schemaVersion(o.sqlite)
    const size = copyOpenDatabase(o.sqlite, p.file, dest)
    if (!copyIsSound(dest, o.key)) throw new Error('The backup copy could not be checked, so nothing was deleted.')
    kept = { path: dest, size, version }
  }
  stopDatabase()
  removeDatabaseFiles(p.file)
  const s = startDatabase()
  if (s.status !== 'ready' || !open) throw new Error(`The shop was erased but a new one could not start: ${s.status === 'error' ? s.message : ''}`)
  const at = new Date().toISOString()
  if (kept) open.db.insert(backups).values({ id: uuidv7(), at, kind: 'before-delete', path: kept.path, size: kept.size, schemaVersion: kept.version, ok: true }).run()
  // the new shop's log starts by saying where the erased one was kept, or that it was not
  open.db.insert(auditLog).values({ id: uuidv7(), at, userId: null, action: 'shop.erase', target: null, detail: kept ? kept.path : 'no backup kept' }).run()
  return { backupFile: kept?.path ?? null }
}

/* ------------------------------ backups ------------------------------ */

const DAY_MS = 24 * 3_600_000

/** every copy the app knows of, newest first; exists = the file is still where it was written */
export function listBackups(): BackupRow[] {
  return database()
    .db.select()
    .from(backups)
    .orderBy(desc(backups.at))
    .all()
    .map((b) => ({ id: b.id, at: b.at, kind: b.kind, path: b.path, size: b.size, ok: b.ok, exists: existsSync(b.path) }))
}

/**
 * The automatic copy (owner's decision 5): once every 24 hours, on this
 * computer, one file that each new copy replaces. It is checked before it
 * takes the old one's place, so a bad copy never overwrites a good one.
 */
export function dailyBackup(force = false): { made: boolean; ok: boolean } {
  const o = database()
  const p = paths()
  const last = o.db.select().from(backups).where(eq(backups.kind, 'daily')).orderBy(desc(backups.at)).get()
  if (!force && last && last.ok && existsSync(last.path) && Date.now() - new Date(last.at).getTime() < DAY_MS) return { made: false, ok: true }
  const dest = join(p.backups, 'shop-daily.db')
  const fresh = `${dest}.new`
  const at = new Date().toISOString()
  const size = copyOpenDatabase(o.sqlite, p.file, fresh)
  const ok = copyIsSound(fresh, o.key)
  if (ok) renameSync(fresh, dest)
  else rmSync(fresh, { force: true })
  o.db.transaction((tx) => {
    // one daily copy, one line for it; a failed try is kept beside the last good one so the owner is told
    if (ok) tx.delete(backups).where(eq(backups.kind, 'daily')).run()
    tx.insert(backups).values({ id: uuidv7(), at, kind: 'daily', path: dest, size, schemaVersion: schemaVersion(o.sqlite), ok }).run()
  })
  return { made: true, ok }
}

/** a copy the owner can carry away: one file locked with a password, read back and checked before it counts */
export function createBackup(dest: string, password: string, appVersion: string): { file: string; size: number } {
  const o = database()
  const p = paths()
  const at = new Date()
  const work = join(p.backups, `work-${fileStamp(at)}.db`)
  const check = `${work}.check`
  try {
    copyOpenDatabase(o.sqlite, p.file, work)
    const shop = o.db.select({ nameAr: organization.nameAr }).from(organization).where(eq(organization.id, 1)).get()?.nameAr ?? ''
    const version = schemaVersion(o.sqlite)
    const size = writeBackupFile(dest, { dbCopy: work, keyHex: o.key, password, meta: { createdAt: at.toISOString(), appVersion, schemaVersion: version, shop } })
    // a backup that cannot be opened again is worse than none: open it the way a restore would
    const opened = openBackupFile(dest, password, check)
    const ok = copyIsSound(check, opened.keyHex)
    o.db.transaction((tx) => {
      tx.insert(backups).values({ id: uuidv7(), at: at.toISOString(), kind: 'manual', path: dest, size, schemaVersion: version, ok }).run()
      tx.insert(auditLog).values({ id: uuidv7(), at: at.toISOString(), userId: null, action: 'backup.create', target: null, detail: dest }).run()
    })
    if (!ok) {
      rmSync(dest, { force: true })
      throw new Error('The backup was written but could not be read back, so it was removed. Try again, or choose another place.')
    }
    return { file: dest, size }
  } finally {
    rmSync(work, { force: true })
    rmSync(check, { force: true })
  }
}

/** what a backup file says about itself before its password is asked for */
export function describeBackup(file: string): Pick<BackupHeader, 'createdAt' | 'shop' | 'schemaVersion' | 'size' | 'appVersion'> & { file: string; newer: boolean } {
  const { header } = readBackupHeader(file)
  return { file, createdAt: header.createdAt, shop: header.shop, schemaVersion: header.schemaVersion, size: header.size, appVersion: header.appVersion, newer: header.schemaVersion > LATEST_VERSION }
}

/**
 * Puts a checked copy in the place of the shop's database. What is there now
 * is kept in the backups folder first; if the restored database does not
 * start, the old one is put back and the app carries on as it was.
 */
function swapIn(restored: string, source: string): void {
  const o = database()
  const p = paths()
  const version = schemaVersion(o.sqlite)
  const keep = join(p.backups, `shop-before-restore-${fileStamp()}.db`)
  const keptSize = copyOpenDatabase(o.sqlite, p.file, keep)
  if (!copyIsSound(keep, o.key)) {
    rmSync(restored, { force: true })
    throw new Error('The current data could not be copied aside first, so nothing was restored.')
  }
  stopDatabase()
  const aside = `${p.file}.replaced`
  rmSync(aside, { force: true })
  renameSync(p.file, aside)
  removeDatabaseFiles(p.file)
  renameSync(restored, p.file)
  const s = startDatabase()
  if (s.status !== 'ready' || !open) {
    stopDatabase()
    removeDatabaseFiles(p.file)
    renameSync(aside, p.file)
    startDatabase()
    throw new Error(`The backup could not be started, so the shop's data is as it was. (${s.status === 'error' ? s.message : ''})`)
  }
  rmSync(aside, { force: true })
  const at = new Date().toISOString()
  open.db.insert(backups).values({ id: uuidv7(), at, kind: 'before-restore', path: keep, size: keptSize, schemaVersion: version, ok: true }).run()
  open.db.insert(auditLog).values({ id: uuidv7(), at, userId: null, action: 'backup.restore', target: null, detail: `${source} (the data before it: ${keep})` }).run()
}

function checkedForRestore(copy: string, key: string): void {
  if (!copyIsSound(copy, key)) {
    rmSync(copy, { force: true })
    throw new Error('The backup opened but its database is damaged. Nothing was changed.')
  }
  const probe = openSqlite(copy, key, { copy: true })
  const version = schemaVersion(probe)
  probe.close()
  if (version > LATEST_VERSION) {
    rmSync(copy, { force: true })
    throw new Error('This backup was made by a newer version of the app. Update the app, then restore it.')
  }
}

/** restores a password backup: opened and checked as a trial first; a wrong password or a damaged file changes nothing */
export function restoreBackupFile(file: string, password: string): void {
  const o = database()
  const p = paths()
  const trial = join(dirname(p.file), `restore-${fileStamp()}.db`)
  const { keyHex } = openBackupFile(file, password, trial)
  checkedForRestore(trial, keyHex)
  // the copy takes this computer's key, so the copies already kept here stay readable
  rekeyCopy(trial, keyHex, o.key)
  swapIn(trial, file)
}

/** restores one of the copies kept on this computer (the daily one, or one taken before a change) */
export function restoreLocalCopy(id: string): void {
  const o = database()
  const p = paths()
  const row = o.db.select().from(backups).where(eq(backups.id, id)).get()
  if (!row || row.kind === 'manual') throw new Error('That copy is not one of the copies kept on this computer.')
  if (!existsSync(row.path)) throw new Error('The file of that copy is no longer on this computer.')
  const trial = join(dirname(p.file), `restore-${fileStamp()}.db`)
  rmSync(trial, { force: true })
  const sqlite = openSqlite(row.path, o.key, { copy: true })
  sqlite.close()
  // work on a copy of the copy: the kept file stays as it is
  const bytes = readFileSync(row.path)
  mkdirSync(dirname(trial), { recursive: true })
  writeFileSafely(trial, bytes)
  checkedForRestore(trial, o.key)
  swapIn(trial, row.path)
}

function writeFileSafely(path: string, bytes: Buffer): void {
  const tmp = `${path}.tmp`
  rmSync(tmp, { force: true })
  writeFileSync(tmp, bytes)
  renameSync(tmp, path)
}

export const backupFolder = (): string => paths().backups
export const fileSize = (file: string): number => statSync(file).size
