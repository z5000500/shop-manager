import { deflateSync, inflateSync } from 'node:zlib'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { splitGross } from '../../shared/money'
import { profileOf, profileProblems, type ZatcaDocRow, type ZatcaDocStatus, type ZatcaEnv, type ZatcaMessage, type ZatcaProblem, type ZatcaProfile, type ZatcaState } from '../../shared/zatca'
import * as t from '../db/schema'
import { audit, iso, newId, OpError, organizationOf, refuse, type Ctx, type Tx } from '../services/context'
import { ZatcaApiError, type Credentials, type SubmitResult, type ZatcaClient } from './client'
import { buildCsr, certificateMatchesKey, readCertificate, type CertificateInfo } from './csr'
import { newPrivateKey } from './secp256k1'
import { signDocument } from './sign'
import { buildParts, FIRST_PIH, PAYMENT_CODE, type ZatcaDoc, type ZatcaLine, type ZatcaSeller, type ZatcaSubtotal } from './ubl'

/**
 * The link with ZATCA over the shop's database: connecting the device,
 * stamping every invoice and credit note as it is issued, and reporting the
 * stamped documents to the Fatoora platform. Electron is not needed here; the
 * app wrapper (runtime.ts) brings the key file, the network and the timers.
 */

/** what must never leave this computer: the stamping key and the API secret */
export interface Secrets {
  privateKey: string
  secret: string
}

/** everything needed to stamp: the secrets, with the certificate already read */
export interface Signer {
  env: ZatcaEnv
  secrets: Secrets
  certificate: CertificateInfo
  token: string
}

export type DocKind = 'invoice' | 'credit-note'

/* ------------------------------ reading ------------------------------ */

export function profileNow(tx: Tx): ZatcaProfile {
  return profileOf(tx.select().from(t.settings).where(eq(t.settings.key, 'zatca')).get()?.value)
}

export const deviceRow = (tx: Tx) => tx.select().from(t.zatcaDevice).where(eq(t.zatcaDevice.id, 1)).get()

function sellerOf(tx: Tx): ZatcaSeller {
  const org = organizationOf(tx)
  const p = profileNow(tx)
  return {
    name: org.nameAr.trim() || org.nameEn.trim(),
    vatNumber: org.vatNumber.trim(),
    idScheme: p.idScheme,
    idNumber: (p.idNumber || org.crNumber || '').trim(),
    street: p.street,
    building: p.building.trim(),
    district: p.district,
    city: p.city,
    postalCode: p.postalCode.trim(),
    additionalNumber: p.additionalNumber.trim() || undefined
  }
}

/** the signer for the device saved in the database, or why this computer cannot stamp */
export function signerFor(tx: Tx, secrets: Secrets | null): Signer | null {
  const device = deviceRow(tx)
  if (!device || !secrets) return null
  const certificate = readCertificate(device.certificate)
  // the sandbox hands every developer the same sample certificate; a real one must belong to this device's key
  if (device.env !== 'sandbox' && !certificateMatchesKey(certificate, secrets.privateKey)) return null
  return { env: device.env, secrets, certificate, token: device.token }
}

/* ------------------------ a sale as a tax document ------------------------ */

const two = (n: number) => String(n).padStart(2, '0')
/** the shop's own clock, as the document shows it */
const localDate = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
const localTime = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`

/** UN/ECE Recommendation 20 codes for the units a shop sells by */
function unitCode(saleType: 'piece' | 'weight', symbol: string | null): string {
  if (saleType === 'piece') return 'PCE'
  const s = (symbol ?? '').trim().toLowerCase()
  if (/^(لتر|ل|l|ltr|liter|litre)$/.test(s)) return 'LTR'
  if (/^(مل|ml)$/.test(s)) return 'MLT'
  if (/^(جم|جرام|غ|g|gm|gram)$/.test(s)) return 'GRM'
  if (/^(م|متر|m)$/.test(s)) return 'MTR'
  return 'KGM'
}

const methodCodes = (methods: string[]): string[] => [...new Set(methods.map((m) => PAYMENT_CODE[m as keyof typeof PAYMENT_CODE] ?? PAYMENT_CODE.cash))]

/** groups lines by VAT rate into the document's VAT breakdown */
function breakdown(parts: { rate: number; taxable: number; tax: number; lineNet: number }[]): ZatcaSubtotal[] {
  const by = new Map<number, ZatcaSubtotal & { lineNet: number }>()
  for (const p of parts) {
    const s = by.get(p.rate) ?? { rate: p.rate, taxable: 0, tax: 0, allowance: 0, lineNet: 0 }
    by.set(p.rate, { ...s, taxable: s.taxable + p.taxable, tax: s.tax + p.tax, lineNet: s.lineNet + p.lineNet })
  }
  // the invoice discount, before VAT: what the lines' own amounts are above the taxable amount
  return [...by.values()].sort((a, b) => b.rate - a.rate).map(({ lineNet, ...s }) => ({ ...s, allowance: lineNet - s.taxable }))
}

type Common = Pick<ZatcaDoc, 'seller' | 'zeroRate' | 'icv' | 'pih'>

function invoiceDoc(tx: Tx, id: string, common: Common): ZatcaDoc {
  const inv = tx.select().from(t.invoices).where(eq(t.invoices.id, id)).get()
  if (!inv) throw new Error('The invoice to stamp was not found')
  const lines = tx.select().from(t.invoiceLines).where(eq(t.invoiceLines.invoiceId, id)).orderBy(asc(t.invoiceLines.position)).all()
  const payments = tx.select().from(t.invoicePayments).where(eq(t.invoicePayments.invoiceId, id)).all()
  const issued = new Date(inv.issuedAt)
  // each line as the shelf shows it; the invoice discount is one allowance on the document
  const priced = lines.map((l) => ({ l, shelf: splitGross(l.gross, l.taxRate) }))
  const docLines: ZatcaLine[] = priced.map(({ l, shelf }) => ({ name: l.nameAr || l.nameEn, qty: l.qty, unitCode: unitCode(l.saleType, l.symbolEn ?? l.symbolAr), rate: l.taxRate, net: shelf.net, tax: shelf.tax }))
  return {
    ...common,
    type: 'invoice',
    number: inv.number,
    uuid: inv.uuid,
    issueDate: localDate(issued),
    issueTime: localTime(issued),
    buyer: buyerOf(tx, inv.customerAccountId),
    lines: docLines,
    subtotals: breakdown(priced.map(({ l, shelf }) => ({ rate: l.taxRate, taxable: l.net, tax: l.tax, lineNet: shelf.net }))),
    payable: inv.total,
    paymentMeans: methodCodes(payments.map((p) => p.method))
  }
}

function buyerOf(tx: Tx, accountId: string | null): ZatcaDoc['buyer'] {
  if (!accountId) return undefined
  const account = tx.select({ contactId: t.accounts.contactId }).from(t.accounts).where(eq(t.accounts.id, accountId)).get()
  const contact = account ? tx.select().from(t.contacts).where(eq(t.contacts.id, account.contactId)).get() : undefined
  return contact ? { name: contact.name, vatNumber: contact.vatNumber ?? undefined } : undefined
}

function creditNoteDoc(tx: Tx, id: string, common: Common): ZatcaDoc {
  const note = tx.select().from(t.creditNotes).where(eq(t.creditNotes.id, id)).get()
  if (!note) throw new Error('The credit note to stamp was not found')
  const inv = tx.select().from(t.invoices).where(eq(t.invoices.id, note.invoiceId)).get()!
  const invLines = tx.select().from(t.invoiceLines).where(eq(t.invoiceLines.invoiceId, inv.id)).all()
  const lines = tx.select().from(t.creditNoteLines).where(eq(t.creditNoteLines.creditNoteId, id)).orderBy(asc(t.creditNoteLines.lineIndex)).all()
  const refunds = tx.select().from(t.creditNoteRefunds).where(eq(t.creditNoteRefunds.creditNoteId, id)).all()
  const at = new Date(note.at)
  const joined = lines.map((l) => ({ l, of: invLines.find((x) => x.position === l.lineIndex)! }))
  return {
    ...common,
    type: 'credit',
    number: note.number,
    uuid: note.uuid,
    issueDate: localDate(at),
    issueTime: localTime(at),
    buyer: buyerOf(tx, inv.customerAccountId),
    reference: inv.number,
    reason: note.reason,
    // what is given back is already after the invoice's discount: no allowance on a note
    lines: joined.map(({ l, of }) => ({ name: of.nameAr || of.nameEn, qty: l.qty, unitCode: unitCode(of.saleType, of.symbolEn ?? of.symbolAr), rate: of.taxRate, net: l.net, tax: l.tax })),
    subtotals: breakdown(joined.map(({ l, of }) => ({ rate: of.taxRate, taxable: l.net, tax: l.tax, lineNet: l.net }))),
    payable: note.total,
    paymentMeans: methodCodes(refunds.map((r) => r.method))
  }
}

/* ------------------------------ stamping ------------------------------ */

/**
 * Stamps one issued document: builds its XML, signs it with this device's
 * key, and saves it with its hash and QR code, waiting to be reported. The
 * hash becomes the one the next document points back to.
 */
export function stampDocument(tx: Tx, now: Date, signer: Signer, kind: DocKind, id: string): void {
  const device = deviceRow(tx)
  if (!device) throw new Error('The shop is not connected to ZATCA')
  const counter = (kind === 'invoice' ? tx.select({ c: t.invoices.counter }).from(t.invoices).where(eq(t.invoices.id, id)).get() : tx.select({ c: t.creditNotes.counter }).from(t.creditNotes).where(eq(t.creditNotes.id, id)).get())?.c
  if (counter === undefined) throw new Error('The document to stamp was not found')
  const common: Common = { seller: sellerOf(tx), zeroRate: profileNow(tx).zeroRate, icv: counter, pih: device.lastHash }
  const doc = kind === 'invoice' ? invoiceDoc(tx, id, common) : creditNoteDoc(tx, id, common)
  const signed = signDocument(buildParts(doc), signer.certificate, signer.secrets.privateKey, now)
  tx.insert(t.zatcaDocuments)
    .values({
      uuid: doc.uuid,
      kind,
      docId: id,
      number: doc.number,
      env: device.env,
      icv: doc.icv,
      hash: signed.hash,
      pih: doc.pih,
      qr: signed.qr,
      xml: deflateSync(Buffer.from(signed.xml, 'utf8')),
      issuedAt: `${doc.issueDate}T${doc.issueTime}`,
      stampedAt: iso(now),
      status: 'pending'
    })
    .run()
  tx.update(t.zatcaDevice)
    .set({ lastHash: signed.hash, lastIcv: Math.max(device.lastIcv, doc.icv) })
    .where(eq(t.zatcaDevice.id, 1))
    .run()
}

/** documents issued since the shop connected that have no stamp yet (a stamp that failed, or data restored), oldest first */
export function unstamped(tx: Tx, limit = 200): { kind: DocKind; id: string; counter: number }[] {
  const device = deviceRow(tx)
  if (!device) return []
  const invoices = tx
    .select({ id: t.invoices.id, counter: t.invoices.counter })
    .from(t.invoices)
    .where(sql`${t.invoices.counter} >= ${device.firstCounter} and not exists (select 1 from ${t.zatcaDocuments} where ${t.zatcaDocuments.kind} = 'invoice' and ${t.zatcaDocuments.docId} = ${t.invoices.id})`)
    .orderBy(asc(t.invoices.counter))
    .limit(limit)
    .all()
  const notes = tx
    .select({ id: t.creditNotes.id, counter: t.creditNotes.counter })
    .from(t.creditNotes)
    .where(sql`${t.creditNotes.counter} >= ${device.firstCounter} and not exists (select 1 from ${t.zatcaDocuments} where ${t.zatcaDocuments.kind} = 'credit-note' and ${t.zatcaDocuments.docId} = ${t.creditNotes.id})`)
    .orderBy(asc(t.creditNotes.counter))
    .limit(limit)
    .all()
  return [...invoices.map((r) => ({ kind: 'invoice' as const, ...r })), ...notes.map((r) => ({ kind: 'credit-note' as const, ...r }))].sort((a, b) => a.counter - b.counter).slice(0, limit)
}

/** stamps what was left without a stamp, each in its own transaction; returns how many, and the first failure */
export function stampMissing(ctx: Ctx, signer: Signer, limit = 200): { stamped: number; error: string | null } {
  let stamped = 0
  for (const d of unstamped(ctx.db, limit)) {
    try {
      ctx.db.transaction((tx) => stampDocument(tx, ctx.now(), signer, d.kind, d.id))
      stamped++
    } catch (e) {
      return { stamped, error: (e as Error).message }
    }
  }
  return { stamped, error: null }
}

/* ------------------------------ reporting ------------------------------ */

const answer = (r: SubmitResult): string => JSON.stringify({ http: r.http, status: r.status, warnings: r.warnings, errors: r.errors })

const statusAfter = (r: SubmitResult): ZatcaDocStatus => (r.outcome === 'rejected' ? 'rejected' : r.outcome === 'accepted-with-warnings' ? 'warning' : 'reported')

/**
 * Sends the documents that wait, oldest first. A document the platform
 * decided on (accepted, accepted with warnings, rejected) is marked and the
 * next one goes; when the platform cannot be reached the run stops and the
 * rest wait for the next try.
 */
export async function reportPending(ctx: Ctx, client: ZatcaClient, signer: Signer, limit = 60): Promise<{ sent: number; error: ZatcaApiError | null }> {
  const credentials: Credentials = { token: signer.token, secret: signer.secrets.secret }
  const waiting = ctx.db
    .select({ uuid: t.zatcaDocuments.uuid, hash: t.zatcaDocuments.hash, xml: t.zatcaDocuments.xml })
    .from(t.zatcaDocuments)
    .where(and(eq(t.zatcaDocuments.status, 'pending'), eq(t.zatcaDocuments.env, signer.env)))
    .orderBy(asc(t.zatcaDocuments.icv))
    .limit(limit)
    .all()
  let sent = 0
  for (const doc of waiting) {
    const tried = iso(ctx.now())
    try {
      const result = await client.report(credentials, { hash: doc.hash, uuid: doc.uuid, xml: inflateSync(doc.xml).toString('utf8') })
      const status = statusAfter(result)
      ctx.db
        .update(t.zatcaDocuments)
        .set({ status, attempts: sql`${t.zatcaDocuments.attempts} + 1`, lastTryAt: tried, reportedAt: status === 'rejected' ? null : tried, response: answer(result) })
        .where(eq(t.zatcaDocuments.uuid, doc.uuid))
        .run()
      sent++
    } catch (e) {
      const error = e instanceof ZatcaApiError ? e : new ZatcaApiError('network', (e as Error).message)
      ctx.db
        .update(t.zatcaDocuments)
        .set({ attempts: sql`${t.zatcaDocuments.attempts} + 1`, lastTryAt: tried, response: JSON.stringify({ problem: error.message, kind: error.kind, http: error.http }) })
        .where(eq(t.zatcaDocuments.uuid, doc.uuid))
        .run()
      return { sent, error }
    }
  }
  return { sent, error: null }
}

/** a rejected document goes back in the queue: the owner fixed what was wrong (or wants to try again) */
export function retryRejected(ctx: Ctx, input: { uuid?: string }): number {
  const where = input.uuid ? and(eq(t.zatcaDocuments.status, 'rejected'), eq(t.zatcaDocuments.uuid, input.uuid)) : eq(t.zatcaDocuments.status, 'rejected')
  return ctx.db.update(t.zatcaDocuments).set({ status: 'pending' }).where(where).run().changes
}

/* ------------------------------ the state ------------------------------ */

function messagesOf(response: string | null): { messages: ZatcaMessage[]; problem: string | null } {
  if (!response) return { messages: [], problem: null }
  try {
    const r = JSON.parse(response) as { warnings?: { code: string; message: string }[]; errors?: { code: string; message: string }[]; problem?: string }
    return {
      messages: [...(r.errors ?? []).map((m) => ({ level: 'error' as const, code: m.code, message: m.message })), ...(r.warnings ?? []).map((m) => ({ level: 'warning' as const, code: m.code, message: m.message }))],
      problem: r.problem ?? null
    }
  } catch {
    return { messages: [], problem: response }
  }
}

export function listDocuments(ctx: Ctx, input: { status?: ZatcaDocStatus; limit?: number }): ZatcaDocRow[] {
  const rows = ctx.db
    .select({ uuid: t.zatcaDocuments.uuid, kind: t.zatcaDocuments.kind, docId: t.zatcaDocuments.docId, number: t.zatcaDocuments.number, issuedAt: t.zatcaDocuments.issuedAt, status: t.zatcaDocuments.status, attempts: t.zatcaDocuments.attempts, lastTryAt: t.zatcaDocuments.lastTryAt, reportedAt: t.zatcaDocuments.reportedAt, response: t.zatcaDocuments.response })
    .from(t.zatcaDocuments)
    .where(input.status ? eq(t.zatcaDocuments.status, input.status) : undefined)
    .orderBy(desc(t.zatcaDocuments.icv))
    .limit(input.limit ?? 100)
    .all()
  return rows.map(({ response, ...r }) => ({ ...r, ...messagesOf(response) }))
}

/** the status of the documents on screen, by the invoice's or credit note's own id */
export function statusesOf(tx: Tx, docIds: string[]): Record<string, ZatcaDocStatus> {
  const out: Record<string, ZatcaDocStatus> = {}
  for (let i = 0; i < docIds.length; i += 5000) {
    for (const r of tx.select({ docId: t.zatcaDocuments.docId, status: t.zatcaDocuments.status }).from(t.zatcaDocuments).where(inArray(t.zatcaDocuments.docId, docIds.slice(i, i + 5000))).all()) out[r.docId] = r.status
  }
  return out
}

/** the stamped QR code of a document; null for one issued before the shop connected */
export function qrOf(tx: Tx, input: { kind: DocKind; id: string }): string | null {
  return tx.select({ qr: t.zatcaDocuments.qr }).from(t.zatcaDocuments).where(and(eq(t.zatcaDocuments.kind, input.kind), eq(t.zatcaDocuments.docId, input.id))).get()?.qr ?? null
}

/** the signed XML of a document, as issued */
export function xmlOf(tx: Tx, input: { kind: DocKind; id: string }): { number: string; xml: string } | null {
  const row = tx.select({ number: t.zatcaDocuments.number, xml: t.zatcaDocuments.xml }).from(t.zatcaDocuments).where(and(eq(t.zatcaDocuments.kind, input.kind), eq(t.zatcaDocuments.docId, input.id))).get()
  return row ? { number: row.number, xml: inflateSync(row.xml).toString('utf8') } : null
}

/** the signed XML of every document issued in a period, for the archive */
export function xmlBetween(tx: Tx, input: { from: string; to: string }): { name: string; xml: Buffer }[] {
  return tx
    .select({ number: t.zatcaDocuments.number, issuedAt: t.zatcaDocuments.issuedAt, xml: t.zatcaDocuments.xml })
    .from(t.zatcaDocuments)
    .where(sql`${t.zatcaDocuments.issuedAt} >= ${input.from} and ${t.zatcaDocuments.issuedAt} < ${input.to}`)
    .orderBy(asc(t.zatcaDocuments.icv))
    .all()
    .map((r) => ({ name: `${r.issuedAt.slice(0, 10)}_${r.number}.xml`, xml: inflateSync(r.xml) }))
}

export function ownerHasPassword(tx: Tx): boolean {
  return tx.select({ hash: t.users.passwordHash }).from(t.users).where(and(eq(t.users.role, 'owner'), eq(t.users.active, true))).all().some((u) => !!u.hash)
}

export function problemsNow(tx: Tx): ZatcaProblem[] {
  const org = organizationOf(tx)
  return profileProblems({ name: { ar: org.nameAr }, vatNumber: org.vatNumber, crNumber: org.crNumber }, profileNow(tx))
}

export function stateOf(tx: Tx, signer: Signer | null, lastError: ZatcaState['lastError']): ZatcaState {
  const device = deviceRow(tx)
  const counts = { pending: 0, reported: 0, warning: 0, rejected: 0, unstamped: 0 }
  let oldestPendingAt: string | null = null
  let lastSentAt: string | null = null
  if (device) {
    for (const r of tx.select({ status: t.zatcaDocuments.status, n: sql<number>`count(*)` }).from(t.zatcaDocuments).where(eq(t.zatcaDocuments.env, device.env)).groupBy(t.zatcaDocuments.status).all()) counts[r.status] = r.n
    counts.unstamped = unstamped(tx, 1000).length
    oldestPendingAt =
      tx.select({ at: sql<string | null>`min(${t.zatcaDocuments.stampedAt})` }).from(t.zatcaDocuments).where(and(eq(t.zatcaDocuments.status, 'pending'), eq(t.zatcaDocuments.env, device.env))).get()?.at ?? null
    lastSentAt = tx.select({ at: sql<string | null>`max(${t.zatcaDocuments.reportedAt})` }).from(t.zatcaDocuments).where(eq(t.zatcaDocuments.env, device.env)).get()?.at ?? null
  }
  return {
    profile: profileNow(tx),
    problems: problemsNow(tx),
    device: device ? { env: device.env, serial: device.serial, commonName: device.commonName, connectedAt: device.connectedAt, notAfter: device.notAfter } : null,
    keyMissing: !!device && !signer,
    counts,
    oldestPendingAt,
    lastSentAt,
    lastError,
    ownerHasPassword: ownerHasPassword(tx)
  }
}

/* ------------------------------ connecting ------------------------------ */

const SOLUTION = 'ShopManager'

/** the three sample documents ZATCA checks before it trusts a device that issues simplified invoices */
function complianceSamples(seller: ZatcaSeller, zeroRate: ZatcaDoc['zeroRate'], now: Date): ZatcaDoc[] {
  const base = (n: number): Omit<ZatcaDoc, 'type' | 'pih'> => ({
    number: `CHECK-${n}`,
    uuid: newId(),
    issueDate: localDate(now),
    issueTime: localTime(now),
    icv: n,
    seller,
    lines: [{ name: 'صنف للتحقق', qty: 1000, unitCode: 'PCE', rate: 1500, net: 1000, tax: 150 }],
    subtotals: [{ rate: 1500, taxable: 1000, tax: 150, allowance: 0 }],
    payable: 1150,
    paymentMeans: [PAYMENT_CODE.cash],
    zeroRate
  })
  return [
    { ...base(1), type: 'invoice', pih: FIRST_PIH },
    { ...base(2), type: 'credit', pih: '', reference: 'CHECK-1', reason: 'إرجاع' },
    { ...base(3), type: 'debit', pih: '', reference: 'CHECK-1', reason: 'تصحيح' }
  ]
}

const explain = (r: SubmitResult): string => [...r.errors, ...r.warnings].map((m) => `${m.code}: ${m.message}`).join(' · ') || r.status

/**
 * Connects this device to ZATCA: a new key, the certificate request, the
 * compliance certificate for the one-time code, the compliance checks, then
 * the production certificate. Nothing is saved unless every step passed. The
 * caller keeps the returned secrets on this computer only.
 */
export async function connectDevice(ctx: Ctx, client: ZatcaClient, input: { env: ZatcaEnv; otp: string; appVersion: string }): Promise<Secrets> {
  const db = ctx.db
  const problems = problemsNow(db)
  if (problems.length) refuse(`The shop's tax details are not complete: ${problems.join(', ')}`)
  if (!ownerHasPassword(db)) refuse('Set a password for the owner first: ZATCA does not allow a program that opens without signing in')
  if (!/^\d{6}$/.test(input.otp.trim())) refuse('The one-time code is 6 digits')

  const org = organizationOf(db)
  const profile = profileNow(db)
  const seller = sellerOf(db)
  const old = deviceRow(db)
  const deviceId = db.select().from(t.meta).where(eq(t.meta.key, 'device_id')).get()?.value ?? newId()
  const serial = `1-${SOLUTION}|2-${input.appVersion}|3-${deviceId}`
  const commonName = `${SOLUTION}-${deviceId.slice(0, 8)}`
  const privateKey = newPrivateKey()
  const csr = buildCsr(
    { env: input.env, commonName, serialNumber: serial, vatNumber: org.vatNumber.trim(), branchName: profile.branchName.trim(), organizationName: seller.name, invoiceTypes: '0100', location: profile.location.trim(), industry: profile.industry.trim() },
    privateKey
  )

  const compliance = await client.complianceCsid(csr, input.otp.trim())
  const complianceCert = readCertificate(Buffer.from(compliance.token, 'base64').toString('utf8'))
  if (input.env !== 'sandbox' && !certificateMatchesKey(complianceCert, privateKey)) throw new OpError('failed', 'The certificate ZATCA sent does not belong to this device')

  let pih = FIRST_PIH
  for (const sample of complianceSamples(seller, profile.zeroRate, ctx.now())) {
    const signed = signDocument(buildParts({ ...sample, pih }), complianceCert, privateKey, ctx.now())
    const result = await client.checkCompliance(compliance, { hash: signed.hash, uuid: sample.uuid, xml: signed.xml })
    if (result.outcome === 'rejected') throw new OpError('conflict', `ZATCA's compliance check refused the sample ${sample.type}: ${explain(result)}`)
    pih = signed.hash
  }

  const production = await client.productionCsid(compliance, compliance.requestId)
  const cert = readCertificate(Buffer.from(production.token, 'base64').toString('utf8'))
  if (input.env !== 'sandbox' && !certificateMatchesKey(cert, privateKey)) throw new OpError('failed', 'The production certificate ZATCA sent does not belong to this device')

  db.transaction((tx) => {
    const next = tx.select({ next: t.sequences.next }).from(t.sequences).where(eq(t.sequences.name, 'zatca_counter')).get()?.next ?? 1
    // the same environment again (a renewal) keeps where stamping started; a new environment starts from here
    const sameEnv = old?.env === input.env
    const row = {
      env: input.env,
      serial,
      commonName,
      certificate: cert.base64,
      token: production.token,
      requestId: production.requestId || null,
      notAfter: iso(cert.notAfter),
      connectedAt: iso(ctx.now()),
      connectedBy: ctx.userId,
      firstCounter: sameEnv ? old.firstCounter : next,
      lastIcv: old?.lastIcv ?? 0,
      lastHash: old?.lastHash ?? FIRST_PIH
    }
    if (old) tx.update(t.zatcaDevice).set(row).where(eq(t.zatcaDevice.id, 1)).run()
    else tx.insert(t.zatcaDevice).values({ id: 1, ...row }).run()
    audit(tx, ctx, 'zatca.connect', input.env, { detail: `${commonName} · ${cert.serial}` })
  })
  return { privateKey, secret: production.secret }
}

/** takes the device off: nothing is stamped or sent after this; the stamped documents stay */
export function disconnectDevice(ctx: Ctx): void {
  ctx.db.transaction((tx) => {
    const device = deviceRow(tx)
    if (!device) return
    tx.delete(t.zatcaDevice).where(eq(t.zatcaDevice.id, 1)).run()
    audit(tx, ctx, 'zatca.disconnect', device.env, { detail: device.commonName })
  })
}

/**
 * The counter never goes back: when the database was restored from an older
 * copy, the chain kept beside the key on this computer is ahead of it, and
 * the counter and the last hash continue from there.
 */
export function continueChain(ctx: Ctx, chain: { icv: number; hash: string } | null): boolean {
  if (!chain) return false
  return ctx.db.transaction((tx) => {
    const device = deviceRow(tx)
    if (!device || chain.icv <= device.lastIcv) return false
    tx.update(t.zatcaDevice).set({ lastIcv: chain.icv, lastHash: chain.hash }).where(eq(t.zatcaDevice.id, 1)).run()
    const next = tx.select({ next: t.sequences.next }).from(t.sequences).where(eq(t.sequences.name, 'zatca_counter')).get()?.next ?? 1
    if (next <= chain.icv) tx.update(t.sequences).set({ next: chain.icv + 1 }).where(eq(t.sequences.name, 'zatca_counter')).run()
    audit(tx, ctx, 'zatca.chain', String(chain.icv), { detail: 'the invoice counter continues after the data was restored' })
    return true
  })
}
