import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { and, asc, desc, eq, lt, ne } from 'drizzle-orm'
import type { AuditRow, SessionInfo, UserAccount } from '../../shared/api'
import { ROLE_CAPS, type Cap } from '../../shared/permissions'
import type { Role } from '../../shared/types'
import type { Db } from '../db/connection'
import * as t from '../db/schema'
import { audit, inTx, iso, newId, notFound, OpError, refuse, type Ctx, type Tx } from './context'

/**
 * Signing in (docs/BACKEND_PLAN.md phase 6, owner's decision 4): the owner
 * signs in with a password, cashiers and stock keepers with a PIN of 4 to 6
 * digits that the owner sets. Secrets are kept as one-way hashes only.
 * A shop with one owner and no password works without signing in, as before;
 * the first password or PIN turns signing in on. Adding anyone besides the
 * owner needs the owner's password first, so nobody can simply pick the
 * owner's name.
 */

/* ------------------------------ secrets ------------------------------ */

const PIN = /^\d{4,6}$/

export function hashSecret(secret: string): string {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('base64')}$${scryptSync(secret, salt, 32).toString('base64')}`
}

export function secretMatches(secret: string, stored: string | null): boolean {
  if (!stored) return false
  const [kind, salt, hash] = stored.split('$')
  if (kind !== 'scrypt' || !salt || !hash) return false
  const want = Buffer.from(hash, 'base64')
  const got = scryptSync(secret, Buffer.from(salt, 'base64'), want.length)
  return timingSafeEqual(want, got)
}

function checkPassword(p: string): void {
  if (p.length < 4) refuse('The password needs at least 4 characters')
  if (p.length > 100) refuse('The password is too long')
}
function checkPin(p: string): void {
  if (!PIN.test(p)) refuse('The PIN is 4 to 6 digits')
}

/* ------------------------------ reading ------------------------------ */

type UserRow = typeof t.users.$inferSelect

const accountOut = (u: UserRow): UserAccount => ({ id: u.id, name: u.name, role: u.role, active: u.active, hasPassword: !!u.passwordHash, hasPin: !!u.pinHash })

/** everyone, active or not, for the owner's «المستخدمون» page */
export const listUserAccounts = (db: Tx): UserAccount[] => db.select().from(t.users).orderBy(asc(t.users.createdAt)).all().map(accountOut)

/** signing in is on once anyone has a password or a PIN */
export function signInNeeded(db: Tx): boolean {
  return db
    .select({ p: t.users.passwordHash, n: t.users.pinHash })
    .from(t.users)
    .where(eq(t.users.active, true))
    .all()
    .some((u) => u.p || u.n)
}

export function ownerOf(db: Tx): UserRow {
  const owner = db
    .select()
    .from(t.users)
    .where(and(eq(t.users.role, 'owner'), eq(t.users.active, true)))
    .orderBy(asc(t.users.createdAt))
    .get()
  if (!owner) throw new OpError('not-ready', 'The shop has no owner account')
  return owner
}

/** who is working: the signed-in user, or the owner while signing in is off */
export function workingUser(db: Tx, sessionUserId: string | null): { id: string; role: Role } {
  if (!signInNeeded(db)) return ownerOf(db)
  if (!sessionUserId) throw new OpError('not-allowed', 'Sign in first')
  const u = db.select().from(t.users).where(eq(t.users.id, sessionUserId)).get()
  if (!u || !u.active) throw new OpError('not-allowed', 'Sign in first')
  return u
}

export const can = (role: Role, cap: Cap): boolean => ROLE_CAPS[role].includes(cap)

/** what the sign-in screen and the shell need: the shop's name, who can sign in, and who is working */
export function sessionInfo(db: Db, sessionUserId: string | null): SessionInfo {
  const org = db.select().from(t.organization).where(eq(t.organization.id, 1)).get()
  const needed = signInNeeded(db)
  const users = db
    .select()
    .from(t.users)
    .where(eq(t.users.active, true))
    .orderBy(asc(t.users.createdAt))
    .all()
  const current = needed ? users.find((u) => u.id === sessionUserId) : users.find((u) => u.role === 'owner')
  return {
    shop: { name: { ar: org?.nameAr ?? '', en: org?.nameEn ?? '' }, logo: org?.logo ?? undefined },
    users: users.map((u) => ({ id: u.id, name: u.name, role: u.role, secret: u.passwordHash ? 'password' : u.pinHash ? 'pin' : 'none' })),
    signInNeeded: needed,
    user: current ? { id: current.id, name: current.name, role: current.role } : null,
    setupDone: isSetUp(db)
  }
}

/**
 * A brand-new shop goes through the first-run steps once. One that already
 * carries a name or holds records was set up before those steps existed, and
 * is never asked again.
 */
export function isSetUp(db: Tx): boolean {
  if (db.select().from(t.meta).where(eq(t.meta.key, 'setup_done')).get()) return true
  if (db.select({ nameAr: t.organization.nameAr }).from(t.organization).where(eq(t.organization.id, 1)).get()?.nameAr.trim()) return true
  return !!db.select({ id: t.products.id }).from(t.products).get() || !!db.select({ id: t.contacts.id }).from(t.contacts).get() || !!db.select({ id: t.invoices.id }).from(t.invoices).get()
}

/* ------------------------------ signing in ------------------------------ */

const MAX_TRIES = 5
const WAIT_MS = 30_000
const tries = new Map<string, { count: number; until: number }>()

function guard(key: string, now: number): void {
  const t0 = tries.get(key)
  if (t0 && t0.until > now) throw new OpError('not-allowed', `Too many wrong tries. Wait ${Math.ceil((t0.until - now) / 1000)} seconds`)
}
function wrong(key: string, now: number): never {
  const t0 = tries.get(key) ?? { count: 0, until: 0 }
  t0.count++
  if (t0.count >= MAX_TRIES) {
    t0.count = 0
    t0.until = now + WAIT_MS
  }
  tries.set(key, t0)
  throw new OpError('not-allowed', 'The password or PIN is not right')
}

/** checks the password or PIN of one user; gives back who signed in */
export function signIn(ctx: Pick<Ctx, 'db' | 'now'>, input: { userId: string; secret: string }): { id: string; role: Role } {
  const now = ctx.now().getTime()
  guard(input.userId, now)
  const u = ctx.db.select().from(t.users).where(eq(t.users.id, input.userId)).get()
  if (!u || !u.active) throw new OpError('not-allowed', 'This user cannot sign in')
  const hasSecret = !!u.passwordHash || !!u.pinHash
  // someone without a secret can only come in while nobody at all has one
  if (!hasSecret && signInNeeded(ctx.db)) throw new OpError('not-allowed', 'This user has no password or PIN yet. The owner sets it in Settings')
  if (hasSecret && !secretMatches(input.secret, u.passwordHash) && !secretMatches(input.secret, u.pinHash)) wrong(input.userId, now)
  tries.delete(input.userId)
  ctx.db.insert(t.auditLog).values({ id: newId(), at: iso(ctx.now()), userId: u.id, action: 'session.sign-in', target: u.id }).run()
  return u
}

/** the manager's word at the till: any owner's password or PIN */
export function managerApproves(ctx: Pick<Ctx, 'db' | 'now'>, secret: string): { id: string; name: string } {
  const now = ctx.now().getTime()
  guard('approve', now)
  const owners = ctx.db
    .select()
    .from(t.users)
    .where(and(eq(t.users.role, 'owner'), eq(t.users.active, true)))
    .all()
  const by = owners.find((o) => secretMatches(secret, o.passwordHash) || secretMatches(secret, o.pinHash))
  if (!by) wrong('approve', now)
  tries.delete('approve')
  return { id: by!.id, name: by!.name }
}

/* ------------------------------ managing users ------------------------------ */

const cleanName = (name: string) => {
  const n = name.trim()
  if (!n) refuse('The user needs a name')
  return n
}

function ownersWithPassword(tx: Tx, exceptId?: string): number {
  return tx
    .select()
    .from(t.users)
    .where(and(eq(t.users.role, 'owner'), eq(t.users.active, true)))
    .all()
    .filter((u) => u.id !== exceptId && !!u.passwordHash).length
}

export function addUser(ctx: Ctx, input: { name: string; role: Role; pin?: string; password?: string }): UserAccount {
  return inTx(ctx, (tx) => {
    const name = cleanName(input.name)
    if (input.password) checkPassword(input.password)
    if (input.pin) checkPin(input.pin)
    if (input.role === 'owner') {
      if (!input.password) refuse('An owner signs in with a password')
    } else {
      if (!input.pin) refuse('Give the user a PIN of 4 to 6 digits')
      // otherwise anyone could pick the owner's name on the sign-in screen
      if (!ownersWithPassword(tx)) refuse('Set the owner’s password first, then add users')
    }
    const id = newId()
    tx.insert(t.users)
      .values({ id, name, role: input.role, passwordHash: input.password ? hashSecret(input.password) : null, pinHash: input.pin ? hashSecret(input.pin) : null, active: true, createdAt: iso(ctx.now()), createdBy: ctx.userId })
      .run()
    audit(tx, ctx, 'user.add', id, { after: { name, role: input.role } })
    return accountOut(tx.select().from(t.users).where(eq(t.users.id, id)).get()!)
  })
}

export interface UserPatch {
  name?: string
  role?: Role
  active?: boolean
  /** null takes the PIN away */
  pin?: string | null
  /** null takes the password away (only while the owner is the only user) */
  password?: string | null
}

export function updateUser(ctx: Ctx, input: { id: string; patch: UserPatch }): UserAccount {
  return inTx(ctx, (tx) => {
    const old = tx.select().from(t.users).where(eq(t.users.id, input.id)).get() ?? notFound('The user')
    const p = input.patch
    const role = p.role ?? old.role
    const active = p.active ?? old.active
    const others = tx
      .select()
      .from(t.users)
      .where(and(eq(t.users.active, true), ne(t.users.id, old.id)))
      .all()
    // the shop always keeps an owner who can come in
    if (old.role === 'owner' && old.active && (role !== 'owner' || !active) && !others.some((u) => u.role === 'owner')) refuse('The shop needs at least one owner')
    if (old.id === ctx.userId && !active) refuse('You cannot stop your own account')
    let passwordHash = old.passwordHash
    let pinHash = old.pinHash
    if (p.password !== undefined) {
      if (p.password === null) passwordHash = null
      else {
        checkPassword(p.password)
        passwordHash = hashSecret(p.password)
      }
    }
    if (p.pin !== undefined) {
      if (p.pin === null) pinHash = null
      else {
        checkPin(p.pin)
        pinHash = hashSecret(p.pin)
      }
    }
    if (active && role === 'owner' && !passwordHash && others.length) refuse('The owner keeps a password while the shop has other users')
    // ZATCA does not accept a program that opens without signing in
    if (old.role === 'owner' && !passwordHash && old.passwordHash && tx.select({ id: t.zatcaDevice.id }).from(t.zatcaDevice).get() && !ownersWithPassword(tx, old.id)) refuse('The owner keeps a password while the shop is connected to ZATCA')
    if (active && role !== 'owner' && !pinHash && !passwordHash) refuse('Give the user a PIN of 4 to 6 digits')
    if (active && role !== 'owner' && !ownersWithPassword(tx, old.id)) refuse('Set the owner’s password first, then add users')
    tx.update(t.users)
      .set({ name: p.name !== undefined ? cleanName(p.name) : old.name, role, active, passwordHash, pinHash, updatedAt: iso(ctx.now()) })
      .where(eq(t.users.id, old.id))
      .run()
    const changed = [p.name !== undefined && 'name', p.role && 'role', p.active !== undefined && (p.active ? 'resumed' : 'stopped'), p.password !== undefined && 'password', p.pin !== undefined && 'pin'].filter(Boolean).join(', ')
    audit(tx, ctx, 'user.edit', old.id, { detail: changed })
    return accountOut(tx.select().from(t.users).where(eq(t.users.id, old.id)).get()!)
  })
}

/* ------------------------------ the audit log ------------------------------ */

/** the log of sensitive operations, newest first, a page at a time (owner only) */
export function auditList(ctx: Ctx, input: { before?: string; limit?: number }): AuditRow[] {
  const names = new Map(ctx.db.select({ id: t.users.id, name: t.users.name }).from(t.users).all().map((u) => [u.id, u.name]))
  return ctx.db
    .select()
    .from(t.auditLog)
    .where(input.before ? lt(t.auditLog.at, input.before) : undefined)
    .orderBy(desc(t.auditLog.at), desc(t.auditLog.id))
    .limit(Math.min(input.limit ?? 200, 500))
    .all()
    .map((a) => ({ id: a.id, at: a.at, user: a.userId ? (names.get(a.userId) ?? '') : '', action: a.action, target: a.target ?? undefined, detail: a.detail ?? undefined }))
}
