/// <reference types="vite/client" />
import type { Database } from 'better-sqlite3'

/**
 * Numbered schema upgrades. The SQL files in ./migrations are generated from
 * schema.ts by drizzle-kit (plus hand-written ones such as the protection
 * triggers) and built into the app, so a shop's database upgrades itself when
 * the app is updated. The applied version is kept in PRAGMA user_version.
 */
const files = import.meta.glob<string>('./migrations/*.sql', { query: '?raw', import: 'default', eager: true })

export interface Migration {
  version: number
  name: string
  sql: string
}

export const MIGRATIONS: Migration[] = Object.keys(files)
  .sort()
  .map((path, i) => ({ version: i + 1, name: path.split('/').pop()!.replace(/\.sql$/, ''), sql: files[path] }))

export const LATEST_VERSION = MIGRATIONS.length

export class NewerDatabaseError extends Error {
  constructor(
    readonly found: number,
    readonly known: number
  ) {
    super(`The shop's database (version ${found}) is newer than this app (version ${known}). Update the app.`)
  }
}

export const schemaVersion = (sqlite: Database) => sqlite.pragma('user_version', { simple: true }) as number

/**
 * Applies every migration this database has not seen, each in its own
 * transaction. `beforeUpgrade` runs first when an existing shop is upgraded
 * (it takes a backup copy). Foreign keys are checked before each commit.
 */
export function migrate(sqlite: Database, beforeUpgrade?: (from: number, to: number) => void): { from: number; to: number } {
  const from = schemaVersion(sqlite)
  if (from > LATEST_VERSION) throw new NewerDatabaseError(from, LATEST_VERSION)
  const pending = MIGRATIONS.filter((m) => m.version > from)
  if (!pending.length) return { from, to: from }
  if (from > 0) beforeUpgrade?.(from, LATEST_VERSION)

  // table rebuilds in later migrations need foreign keys off; they are checked by hand before commit
  sqlite.pragma('foreign_keys = OFF')
  try {
    for (const m of pending) {
      sqlite.transaction(() => {
        for (const statement of m.sql.split('--> statement-breakpoint')) if (statement.trim()) sqlite.exec(statement)
        const broken = sqlite.pragma('foreign_key_check') as unknown[]
        if (broken.length) throw new Error(`migration ${m.name} leaves ${broken.length} broken references`)
        sqlite.pragma(`user_version = ${m.version}`)
      })()
    }
  } finally {
    sqlite.pragma('foreign_keys = ON')
  }
  return { from, to: LATEST_VERSION }
}
