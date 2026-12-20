import type { Database } from 'better-sqlite3'
import { drizzleOf, openSqlite, type Db } from '../db/connection'
import { migrate } from '../db/migrate'
import { seedNewShop } from '../db/seed'
import type { Ctx } from './context'

/**
 * A brand-new shop in memory with a clock the test moves by hand.
 * Used by the operation tests only.
 */
export interface TestShop {
  sqlite: Database
  db: Db
  ctx: Ctx
  ownerId: string
  later: (minutes: number) => string
  setClock: (at: string) => void
}

export function testShop(start = '2026-11-04T08:00:00.000Z'): TestShop {
  const sqlite = openSqlite(':memory:', null)
  migrate(sqlite)
  const db = drizzleOf(sqlite)
  const { ownerId } = seedNewShop(db, start)
  let clock = new Date(start).getTime()
  const ctx: Ctx = { db, userId: ownerId, now: () => new Date(clock) }
  return {
    sqlite,
    db,
    ctx,
    ownerId,
    /** moves the clock forward by minutes */
    later: (minutes: number) => {
      clock += minutes * 60_000
      return new Date(clock).toISOString()
    },
    setClock: (at: string) => {
      clock = new Date(at).getTime()
    }
  }
}
