import { asc, eq } from 'drizzle-orm'
import type { User } from '../../shared/types'
import * as t from '../db/schema'
import type { Ctx } from './context'

/**
 * The people who use the app, for names on invoices, closings and reports.
 * Signing in, passwords and PINs come in phase 6; until then every operation
 * is done as the shop's owner (ctx.userId).
 */
export function getUsers(ctx: Ctx): { users: User[]; actingUserId: string } {
  const db = ctx.db
  const staff = new Map(
    db
      .select({ id: t.employees.id, userId: t.employees.userId })
      .from(t.employees)
      .all()
      .filter((e) => e.userId)
      .map((e) => [e.userId!, e.id])
  )
  const users = db
    .select()
    .from(t.users)
    .where(eq(t.users.active, true))
    .orderBy(asc(t.users.createdAt))
    .all()
    .map((u): User => ({ id: u.id, name: u.name, role: u.role, employeeId: staff.get(u.id) }))
  return { users, actingUserId: ctx.userId }
}
