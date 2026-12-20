import Sqlite, { type Database } from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import * as schema from './schema'

export type Db = BetterSQLite3Database<typeof schema>

/** the shop's key: 32 random bytes as 64 hex characters */
const KEY = /^[0-9a-f]{64}$/

export class WrongKeyError extends Error {
  constructor() {
    super('The database file cannot be opened with this computer’s key.')
  }
}

/**
 * Opens a database file. With a key the whole file is encrypted (SQLCipher 4
 * format, so standard tools can open it with the key for recovery); without a
 * key it is plain (tests use in-memory files).
 * WAL + synchronous FULL: a power cut in the middle of a sale leaves either the
 * whole sale or none of it.
 */
export function openSqlite(file: string, keyHex: string | null, options: { copy?: boolean } = {}): Database {
  // a backup copy must already exist and is kept as one self-contained file (no write-ahead log beside it)
  const sqlite = new Sqlite(file, { fileMustExist: !!options.copy })
  try {
    if (keyHex !== null) {
      if (!KEY.test(keyHex)) throw new Error('bad database key format')
      sqlite.pragma(`cipher = 'sqlcipher'`)
      sqlite.pragma('legacy = 4')
      sqlite.pragma(`key = "x'${keyHex}'"`)
    }
    try {
      sqlite.prepare('select count(*) from sqlite_master').get()
    } catch (e) {
      if ((e as { code?: string }).code === 'SQLITE_NOTADB') throw new WrongKeyError()
      throw e
    }
    if (options.copy) {
      sqlite.pragma('journal_mode = DELETE')
      return sqlite
    }
    if (file !== ':memory:') sqlite.pragma('journal_mode = WAL')
    sqlite.pragma('synchronous = FULL')
    sqlite.pragma('foreign_keys = ON')
    sqlite.pragma('busy_timeout = 5000')
    return sqlite
  } catch (e) {
    sqlite.close()
    throw e
  }
}

export const drizzleOf = (sqlite: Database): Db => drizzle({ client: sqlite, schema })
