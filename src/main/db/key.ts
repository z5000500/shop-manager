import { execFileSync } from 'node:child_process'
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The database key is locked by Windows itself (DPAPI, "current user" scope):
 * only this Windows user on this computer can unlock it, and nothing depends
 * on Chromium's own settings file, which may be written seconds late and lost
 * on a power cut (found 2026-11-04; the owner chose this fix).
 *
 * Windows' data protection is reached through Windows PowerShell, which ships
 * with every Windows 10 and 11: no extra library. The secret travels through
 * the process's standard input, never on a command line.
 *
 * Key file: JSON, so a spare way in (the owner's password, phase 6) can be
 * added next to the Windows lock later.
 */

export interface KeyFile {
  version: 1
  /** the key locked by Windows for this user, base64 */
  dpapi: string
}

const ENTROPY = 'ShopManager.database-key.v1'

const powershell = () => join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

function runDpapi(action: 'Protect' | 'Unprotect', inputBase64: string): string {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Security',
    '$data = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())',
    `$entropy = [Text.Encoding]::UTF8.GetBytes('${ENTROPY}')`,
    `$out = [System.Security.Cryptography.ProtectedData]::${action}($data, $entropy, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    '[Console]::Out.Write([Convert]::ToBase64String($out))'
  ].join('; ')
  try {
    return execFileSync(powershell(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { input: inputBase64, encoding: 'utf8', timeout: 30_000, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  } catch (e) {
    const detail = (e as { stderr?: string }).stderr?.toString().trim() || (e as Error).message
    throw new Error(`Windows data protection failed (${action}): ${detail.split('\n')[0]}`)
  }
}

/** locks a 64-hex key for this Windows user */
export const lockKey = (keyHex: string): string => runDpapi('Protect', Buffer.from(keyHex, 'hex').toString('base64'))

/** unlocks a key locked by lockKey; fails for another user or another computer */
export const unlockKey = (locked: string): string => Buffer.from(runDpapi('Unprotect', locked), 'base64').toString('hex')

/** locks any short text for this Windows user (the ZATCA stamping key and API secret) */
export const lockText = (text: string): string => runDpapi('Protect', Buffer.from(text, 'utf8').toString('base64'))

/** unlocks text locked by lockText; fails for another user or another computer */
export const unlockText = (locked: string): string => Buffer.from(runDpapi('Unprotect', locked), 'base64').toString('utf8')

/** writes the whole file or nothing: a temporary file, flushed to disk, then swapped in */
export function writeFileSafely(path: string, content: string): void {
  const tmp = `${path}.tmp`
  const fd = openSync(tmp, 'w')
  try {
    writeSync(fd, content)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  renameSync(tmp, path)
}

export class KeyUnreadableError extends Error {}

export function parseKeyFile(raw: Buffer): KeyFile | null {
  try {
    const k = JSON.parse(raw.toString('utf8')) as KeyFile
    return k && k.version === 1 && typeof k.dpapi === 'string' ? k : null
  } catch {
    return null
  }
}

/**
 * Makes a new key and saves it locked by Windows. The file is read back and
 * unlocked before the key is used, so a database is never encrypted with a
 * key that could not be opened again.
 */
export function createKeyFile(path: string, keyHex: string): void {
  writeFileSafely(path, JSON.stringify({ version: 1, dpapi: lockKey(keyHex) } satisfies KeyFile))
  if (readKeyFile(path) !== keyHex) {
    rmSync(path, { force: true })
    throw new KeyUnreadableError('The new database key could not be read back; nothing was created.')
  }
}

/** the key from the file, or null when the file is in an older format the caller must convert */
export function readKeyFile(path: string): string | null {
  if (!existsSync(path)) throw new KeyUnreadableError('The database key file is missing.')
  const k = parseKeyFile(readFileSync(path))
  if (!k) return null
  try {
    return unlockKey(k.dpapi)
  } catch (e) {
    throw new KeyUnreadableError((e as Error).message)
  }
}
