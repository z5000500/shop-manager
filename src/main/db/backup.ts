import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { closeSync, fstatSync, mkdirSync, openSync, readSync, renameSync, rmSync, writeSync } from 'node:fs'
import { dirname } from 'node:path'
import { openSqlite } from './connection'

/**
 * A backup the owner can carry: one file, locked with a password of the
 * owner's choosing (docs/BACKEND_PLAN.md phase 7). The shop's database on this
 * computer is encrypted with a key only this Windows user can unlock, so a
 * plain copy of it opens nowhere else; the backup therefore carries that key
 * with the database, both sealed with the password.
 *
 *   "SMBK1\n" · header length (4 bytes) · header (JSON) · sealed data · seal (16 bytes)
 *
 * The header (when, which shop, how the password becomes a key) is readable
 * without the password so the app can say what a file is before asking for
 * it, and it is covered by the seal: a file that was changed, or a wrong
 * password, fails as a whole and nothing is written.
 */

const MAGIC = Buffer.from('SMBK1\n', 'utf8')
const TAG = 16
const CHUNK = 1 << 20
const KDF = { N: 1 << 15, r: 8, p: 1 }

export interface BackupHeader {
  v: 1
  createdAt: string
  appVersion: string
  schemaVersion: number
  shop: string
  /** the database's size in bytes */
  size: number
  salt: string
  iv: string
  kdf: { N: number; r: number; p: number }
}

export class BadBackupError extends Error {
  constructor(message = 'This file is not a Shop Manager backup, or it is damaged.') {
    super(message)
  }
}
export class WrongPasswordError extends Error {
  constructor() {
    super('The backup password is not right.')
  }
}

const passwordKey = (password: string, salt: Buffer, kdf = KDF) => scryptSync(password.normalize('NFKC'), salt, 32, { ...kdf, maxmem: 256 * kdf.N * kdf.r })

/** seals a database copy (and the key that opens it) into one password-locked file */
export function writeBackupFile(dest: string, input: { dbCopy: string; keyHex: string; password: string; meta: Pick<BackupHeader, 'createdAt' | 'appVersion' | 'schemaVersion' | 'shop'> }): number {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const src = openSync(input.dbCopy, 'r')
  const tmp = `${dest}.part`
  mkdirSync(dirname(dest), { recursive: true })
  const out = openSync(tmp, 'w')
  try {
    const size = fstatSync(src).size
    const header: BackupHeader = { v: 1, ...input.meta, size, salt: salt.toString('base64'), iv: iv.toString('base64'), kdf: KDF }
    const head = Buffer.from(JSON.stringify(header), 'utf8')
    const length = Buffer.alloc(4)
    length.writeUInt32BE(head.length)
    const cipher = createCipheriv('aes-256-gcm', passwordKey(input.password, salt), iv)
    cipher.setAAD(head)
    writeSync(out, MAGIC)
    writeSync(out, length)
    writeSync(out, head)
    writeSync(out, cipher.update(Buffer.from(input.keyHex, 'utf8')))
    const buf = Buffer.alloc(CHUNK)
    for (let n = readSync(src, buf, 0, CHUNK, null); n > 0; n = readSync(src, buf, 0, CHUNK, null)) writeSync(out, cipher.update(buf.subarray(0, n)))
    writeSync(out, cipher.final())
    writeSync(out, cipher.getAuthTag())
  } catch (e) {
    closeSync(out)
    closeSync(src)
    rmSync(tmp, { force: true })
    throw e
  }
  closeSync(out)
  closeSync(src)
  renameSync(tmp, dest)
  const fd = openSync(dest, 'r')
  try {
    return fstatSync(fd).size
  } finally {
    closeSync(fd)
  }
}

/** what a backup file says about itself, without the password */
export function readBackupHeader(file: string): { header: BackupHeader; head: Buffer; dataStart: number; fileSize: number } {
  const fd = openSync(file, 'r')
  try {
    const fileSize = fstatSync(fd).size
    const start = Buffer.alloc(MAGIC.length + 4)
    if (readSync(fd, start, 0, start.length, 0) !== start.length || !start.subarray(0, MAGIC.length).equals(MAGIC)) throw new BadBackupError()
    const length = start.readUInt32BE(MAGIC.length)
    if (length < 2 || length > 65_536 || MAGIC.length + 4 + length + TAG > fileSize) throw new BadBackupError()
    const head = Buffer.alloc(length)
    readSync(fd, head, 0, length, start.length)
    let header: BackupHeader
    try {
      header = JSON.parse(head.toString('utf8')) as BackupHeader
    } catch {
      throw new BadBackupError()
    }
    if (header.v !== 1 || typeof header.salt !== 'string' || typeof header.iv !== 'string' || !header.kdf) throw new BadBackupError()
    return { header, head, dataStart: start.length + length, fileSize }
  } finally {
    closeSync(fd)
  }
}

/**
 * Opens a backup with its password and writes the database inside it to
 * `outDb` (still encrypted with the key that travelled with it). Nothing is
 * left behind when the password is wrong or the file was changed.
 */
export function openBackupFile(file: string, password: string, outDb: string): { keyHex: string; header: BackupHeader } {
  const { header, head, dataStart, fileSize } = readBackupHeader(file)
  const fd = openSync(file, 'r')
  mkdirSync(dirname(outDb), { recursive: true })
  const out = openSync(outDb, 'w')
  let keyHex = ''
  try {
    const tag = Buffer.alloc(TAG)
    readSync(fd, tag, 0, TAG, fileSize - TAG)
    const decipher = createDecipheriv('aes-256-gcm', passwordKey(password, Buffer.from(header.salt, 'base64'), header.kdf), Buffer.from(header.iv, 'base64'))
    decipher.setAAD(head)
    decipher.setAuthTag(tag)
    const buf = Buffer.alloc(CHUNK)
    let pos = dataStart
    let first = Buffer.alloc(0)
    const end = fileSize - TAG
    while (pos < end) {
      const n = readSync(fd, buf, 0, Math.min(CHUNK, end - pos), pos)
      if (n <= 0) break
      pos += n
      let plain = decipher.update(buf.subarray(0, n))
      // the first 64 characters are the key that opens the database
      if (keyHex.length < 64) {
        first = Buffer.concat([first, plain])
        if (first.length < 64) continue
        keyHex = first.subarray(0, 64).toString('utf8')
        plain = first.subarray(64)
      }
      writeSync(out, plain)
    }
    try {
      writeSync(out, decipher.final())
    } catch {
      throw new WrongPasswordError()
    }
    if (!/^[0-9a-f]{64}$/.test(keyHex)) throw new BadBackupError()
  } catch (e) {
    closeSync(out)
    closeSync(fd)
    rmSync(outDb, { force: true })
    throw e
  }
  closeSync(out)
  closeSync(fd)
  return { keyHex, header }
}

/** changes the key a database copy is encrypted with (a restored backup takes this computer's key) */
export function rekeyCopy(file: string, fromKey: string, toKey: string): void {
  if (fromKey === toKey) return
  if (!/^[0-9a-f]{64}$/.test(toKey)) throw new Error('bad database key format')
  const sqlite = openSqlite(file, fromKey, { copy: true })
  try {
    sqlite.pragma(`rekey = "x'${toKey}'"`)
  } finally {
    sqlite.close()
  }
}
