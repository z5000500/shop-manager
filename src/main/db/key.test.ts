import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createKeyFile, KeyUnreadableError, lockKey, parseKeyFile, readKeyFile, unlockKey, writeFileSafely } from './key'

// Windows' data protection exists only on Windows; elsewhere these checks are skipped
const onWindows = process.platform === 'win32'
const dirs: string[] = []
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'shop-key-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const KEY = '0123456789abcdef'.repeat(4)

describe.runIf(onWindows)('the database key, locked by Windows', () => {
  it('locks and unlocks for this Windows user; the locked form never shows the key', () => {
    const locked = lockKey(KEY)
    expect(locked).not.toContain(KEY)
    expect(Buffer.from(locked, 'base64').toString('hex')).not.toContain(KEY)
    expect(unlockKey(locked)).toBe(KEY)
  })

  it('saves a key file that a fresh start can read, with nothing else needed beside it', () => {
    const file = join(tempDir(), 'shop.key')
    createKeyFile(file, KEY)
    const saved = parseKeyFile(readFileSync(file))
    expect(saved?.version).toBe(1)
    expect(readKeyFile(file)).toBe(KEY)
  })

  it('refuses a damaged lock instead of inventing a key', () => {
    const file = join(tempDir(), 'shop.key')
    writeFileSync(file, JSON.stringify({ version: 1, dpapi: Buffer.from('not a windows lock').toString('base64') }))
    expect(() => readKeyFile(file)).toThrow(KeyUnreadableError)
  })
})

describe('writing files safely', () => {
  it('replaces a file whole, leaving no temporary file', () => {
    const dir = tempDir()
    const file = join(dir, 'x.json')
    writeFileSafely(file, 'one')
    writeFileSafely(file, 'two')
    expect(readFileSync(file, 'utf8')).toBe('two')
    expect(() => readFileSync(`${file}.tmp`)).toThrow()
  })

  it('reports an older key format so the app can convert it', () => {
    const file = join(tempDir(), 'shop.key')
    writeFileSync(file, Buffer.from([0x76, 0x31, 0x30, 0x01, 0x02]))
    expect(readKeyFile(file)).toBeNull()
  })
})
