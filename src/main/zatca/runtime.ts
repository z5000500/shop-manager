import { app, net } from 'electron'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ZatcaDocStatus, ZatcaEnv, ZatcaState } from '../../shared/zatca'
import { database, paths } from '../db/app'
import { lockText, unlockText, writeFileSafely } from '../db/key'
import { OpError, refuse, type Ctx, type Tx } from '../services/context'
import { zip } from '../services/xlsx'
import { ZatcaApiError, ZatcaClient, type Fetch } from './client'
import { connectDevice, continueChain, deviceRow, disconnectDevice, reportPending, retryRejected, signerFor, stampDocument, stampMissing, stateOf, xmlBetween, xmlOf, type DocKind, type Secrets, type Signer } from './service'

/**
 * The ZATCA link inside the desktop app: where the stamping key lives, the
 * network, and the timer that keeps sending what waits.
 *
 * The private key and the API secret are kept in data/zatca.key, locked by
 * Windows for this user (like the database key) and never written to the
 * database, so no backup carries them: ZATCA forbids exporting the stamping
 * key. A shop restored on another computer connects again with a new code.
 */

const keyFile = () => join(paths().root, 'data', 'zatca.key')
const chainFile = () => join(paths().root, 'data', 'zatca-chain.json')

let secrets: Secrets | null = null
let signer: Signer | null = null
let lastError: ZatcaState['lastError'] = null
let busy: Promise<void> | null = null
let kickTimer: NodeJS.Timeout | null = null
let interval: NodeJS.Timeout | null = null
let chainSaved = -1

function loadSecrets(): Secrets | null {
  try {
    if (!existsSync(keyFile())) return null
    const file = JSON.parse(readFileSync(keyFile(), 'utf8')) as { version: number; dpapi: string }
    const s = JSON.parse(unlockText(file.dpapi)) as Secrets
    return typeof s.privateKey === 'string' && typeof s.secret === 'string' ? s : null
  } catch (e) {
    console.error('[zatca] the stamping key could not be read', e)
    return null
  }
}

function saveSecrets(s: Secrets): void {
  writeFileSafely(keyFile(), JSON.stringify({ version: 1, dpapi: lockText(JSON.stringify(s)) }))
  // read back before it is relied on, like the database key
  const back = loadSecrets()
  if (!back || back.privateKey !== s.privateKey) throw new Error('The stamping key could not be saved on this computer')
}

function readChain(): { icv: number; hash: string } | null {
  try {
    const c = JSON.parse(readFileSync(chainFile(), 'utf8')) as { icv: number; hash: string }
    return Number.isInteger(c.icv) && typeof c.hash === 'string' ? c : null
  } catch {
    return null
  }
}

/** the last stamped counter and hash, kept beside the key so a restored database cannot take the counter back */
function saveChain(): void {
  try {
    const device = deviceRow(database().db)
    if (!device || device.lastIcv === chainSaved) return
    writeFileSync(chainFile(), JSON.stringify({ icv: device.lastIcv, hash: device.lastHash }))
    chainSaved = device.lastIcv
  } catch (e) {
    console.error('[zatca] the chain file could not be written', e)
  }
}

const fetchImpl: Fetch = async (url, init) => {
  const res = await net.fetch(url, init)
  return { status: res.status, text: () => res.text() }
}

const clientFor = (env: ZatcaEnv) => new ZatcaClient(env, fetchImpl, 'ar')

/** operations the app runs by itself (stamping what was missed, sending) are recorded under whoever connected the shop */
function ownCtx(): Ctx {
  const { db } = database()
  return { db, userId: deviceRow(db)?.connectedBy ?? '', now: () => new Date() }
}

/** called when the database opens, and again after a restore or an erase */
export function startZatca(): void {
  try {
    const { db } = database()
    secrets = loadSecrets()
    signer = signerFor(db, secrets)
    chainSaved = -1
    lastError = null
    if (signer && continueChain(ownCtx(), readChain())) signer = signerFor(db, secrets)
    saveChain()
  } catch (e) {
    signer = null
    console.error('[zatca] could not start', e)
  }
  if (!interval) interval = setInterval(() => void sendNow(), 3 * 60_000)
  kick(20_000)
}

/** a new, empty shop: the erased shop's key is of no use to it */
export function forgetZatca(): void {
  rmSync(keyFile(), { force: true })
  rmSync(chainFile(), { force: true })
  startZatca()
}

/**
 * Stamps a document inside the transaction that issues it. A failure here
 * never stops a sale: the document stays without a stamp, the reason is
 * shown in Settings, and it is stamped on the next try.
 */
export function stamper(): Ctx['stamp'] {
  const s = signer
  if (!s) return undefined
  return (tx: Tx, kind: DocKind, id: string) => {
    try {
      tx.transaction((inner) => stampDocument(inner, new Date(), s, kind, id))
    } catch (e) {
      lastError = { at: new Date().toISOString(), kind: 'stamp', message: (e as Error).message }
      console.error('[zatca] stamping failed', e)
    }
  }
}

/** after an operation that may have issued documents: keep the chain, and send soon */
export function afterDocuments(): void {
  if (!signer) return
  setImmediate(saveChain)
  kick(1500)
}

function kick(ms: number): void {
  if (kickTimer) clearTimeout(kickTimer)
  kickTimer = setTimeout(() => void sendNow(), ms)
}

/** stamps what was missed and sends what waits; one run at a time */
export function sendNow(): Promise<void> {
  if (busy) return busy
  const s = signer
  if (!s) return Promise.resolve()
  busy = (async () => {
    try {
      const ctx = ownCtx()
      const missed = stampMissing(ctx, s)
      if (missed.stamped) saveChain()
      // a long queue (a day without internet) goes in rounds until it is empty or the platform cannot be reached
      let r = await reportPending(ctx, clientFor(s.env), s)
      for (let round = 0; round < 40 && !r.error && r.sent === 60; round++) r = await reportPending(ctx, clientFor(s.env), s)
      const at = new Date().toISOString()
      if (r.error) lastError = { at, kind: r.error.kind === 'otp' ? 'refused' : r.error.kind, message: r.error.message }
      else if (missed.error) lastError = { at, kind: 'stamp', message: missed.error }
      else lastError = null
    } catch (e) {
      if ((e as { code?: string }).code !== 'not-ready') console.error('[zatca] sending failed', e)
    } finally {
      busy = null
    }
  })()
  return busy
}

export function zatcaState(): ZatcaState {
  return stateOf(database().db, signer, lastError)
}

export async function connectZatca(ctx: Ctx, input: { env: ZatcaEnv; otp: string }): Promise<ZatcaState> {
  await busy
  let fresh: Secrets
  try {
    fresh = await connectDevice(ctx, clientFor(input.env), { ...input, appVersion: app.getVersion() })
  } catch (e) {
    if (e instanceof ZatcaApiError) throw new OpError(e.kind === 'network' ? 'failed' : 'conflict', e.message)
    throw e
  }
  try {
    saveSecrets(fresh)
  } catch (e) {
    // a device without its key cannot stamp: take the registration back rather than leave it half done
    disconnectDevice(ctx)
    throw e
  }
  secrets = fresh
  signer = signerFor(ctx.db, secrets)
  if (signer && continueChain(ctx, readChain())) signer = signerFor(ctx.db, secrets)
  lastError = null
  saveChain()
  kick(1000)
  return zatcaState()
}

export async function disconnectZatca(ctx: Ctx): Promise<ZatcaState> {
  await busy
  const state = zatcaState()
  if (state.device?.env === 'production' && !state.keyMissing && (state.counts.pending || state.counts.unstamped)) refuse('Send the waiting documents to ZATCA first, then disconnect')
  disconnectDevice(ctx)
  rmSync(keyFile(), { force: true })
  secrets = null
  signer = null
  lastError = null
  return zatcaState()
}

/** «أرسل الآن»: optionally puts rejected documents back in the queue first */
export async function sendZatca(ctx: Ctx, input: { retry?: string } | undefined): Promise<ZatcaState> {
  if (input?.retry) retryRejected(ctx, { uuid: input.retry === 'all' ? undefined : input.retry })
  await sendNow()
  return zatcaState()
}

/** the shop's real invoices were reported to ZATCA: its data may not be erased from inside the program */
export function eraseAllowed(): void {
  const device = deviceRow(database().db)
  if (device?.env === 'production') refuse('This shop reports its invoices to ZATCA: its data cannot be erased from the program')
}

export function writeXml(input: { kind: DocKind; id: string }, file: (number: string) => Promise<string | null>): Promise<{ file: string } | null> {
  const doc = xmlOf(database().db, input)
  if (!doc) return Promise.resolve(refuse('This document has no ZATCA stamp'))
  return file(doc.number).then((path) => {
    if (!path) return null
    writeFileSync(path, doc.xml, 'utf8')
    return { file: path }
  })
}

export async function writeXmlArchive(input: { from: string; to: string }, file: () => Promise<string | null>): Promise<{ file: string; count: number } | null> {
  const docs = xmlBetween(database().db, input)
  if (!docs.length) refuse('No stamped documents in this period')
  const path = await file()
  if (!path) return null
  writeFileSync(path, zip(docs.map((d) => ({ name: d.name, data: d.xml }))))
  return { file: path, count: docs.length }
}

export type { ZatcaDocStatus }
