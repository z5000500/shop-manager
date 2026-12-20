import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { BadBackupError, openBackupFile, readBackupHeader, rekeyCopy, WrongPasswordError, writeBackupFile } from './backup'
import { drizzleOf, openSqlite } from './connection'
import { copyIsSound, copyOpenDatabase } from './files'
import { migrate } from './migrate'
import * as t from './schema'
import { seedNewShop } from './seed'

const KEY = 'ab'.repeat(32)
const HERE = 'cd'.repeat(32)
const dirs: string[] = []
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'shop-backup-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

/** a shop on disk, encrypted with KEY, and a consistent copy of it */
function shopCopy() {
  const dir = tempDir()
  const file = join(dir, 'shop.db')
  const sqlite = openSqlite(file, KEY)
  migrate(sqlite)
  const { ownerId } = seedNewShop(drizzleOf(sqlite), '2026-11-04T08:00:00.000Z')
  const copy = join(dir, 'copy.db')
  copyOpenDatabase(sqlite, file, copy)
  sqlite.close()
  return { dir, copy, ownerId }
}
const meta = { createdAt: '2026-11-14T10:00:00.000Z', appVersion: '1.0.0', schemaVersion: 2, shop: 'بقالة النور' }

describe('a password backup', () => {
  it('opens with its password into the same database, and says what it is without it', () => {
    const s = shopCopy()
    const file = join(s.dir, 'backup.smbackup')
    const size = writeBackupFile(file, { dbCopy: s.copy, keyHex: KEY, password: 'كلمة سر 123', meta })
    expect(size).toBeGreaterThan(readFileSync(s.copy).length)
    // the file shows nothing of the database or its key
    const raw = readFileSync(file)
    expect(raw.includes(Buffer.from(KEY))).toBe(false)
    expect(raw.includes(Buffer.from('SQLite format 3'))).toBe(false)
    expect(readBackupHeader(file).header).toMatchObject({ v: 1, shop: 'بقالة النور', schemaVersion: 2, createdAt: meta.createdAt })

    const out = join(s.dir, 'restored.db')
    const opened = openBackupFile(file, 'كلمة سر 123', out)
    expect(opened.keyHex).toBe(KEY)
    expect(readFileSync(out).equals(readFileSync(s.copy))).toBe(true)
    expect(copyIsSound(out, KEY)).toBe(true)
  })

  it('a wrong password or a changed file writes nothing', () => {
    const s = shopCopy()
    const file = join(s.dir, 'backup.smbackup')
    writeBackupFile(file, { dbCopy: s.copy, keyHex: KEY, password: 'right', meta })
    const out = join(s.dir, 'restored.db')
    expect(() => openBackupFile(file, 'wrong', out)).toThrow(WrongPasswordError)
    expect(existsSync(out)).toBe(false)

    const raw = readFileSync(file)
    raw[raw.length - 40] ^= 1
    const changed = join(s.dir, 'changed.smbackup')
    writeFileSync(changed, raw)
    expect(() => openBackupFile(changed, 'right', out)).toThrow(WrongPasswordError)
    expect(existsSync(out)).toBe(false)

    const other = join(s.dir, 'other.txt')
    writeFileSync(other, 'not a backup at all')
    expect(() => readBackupHeader(other)).toThrow(BadBackupError)
    expect(() => openBackupFile(other, 'right', out)).toThrow(BadBackupError)
  })

  it('a restored copy takes the key of the computer it is restored on', () => {
    const s = shopCopy()
    rekeyCopy(s.copy, KEY, HERE)
    expect(copyIsSound(s.copy, KEY)).toBe(false)
    expect(copyIsSound(s.copy, HERE)).toBe(true)
    const sqlite = openSqlite(s.copy, HERE)
    expect(drizzleOf(sqlite).select().from(t.users).all()).toMatchObject([{ id: s.ownerId, role: 'owner' }])
    sqlite.close()
  })
})
