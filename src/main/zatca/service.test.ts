import { createHash, createPublicKey, verify } from 'node:crypto'
import { inflateSync } from 'node:zlib'
import { asc, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { EMPTY_PROFILE, profileProblems } from '../../shared/zatca'
import * as t from '../db/schema'
import { addAccount } from '../services/accounts'
import { updateUser } from '../services/auth'
import { addCategory, saveProduct } from '../services/catalog'
import { cancelInvoice, replaceInvoice, returnItems, sell } from '../services/sales'
import { openShift } from '../services/shifts'
import { saveSetting, saveShopCard } from '../services/shop'
import { testShop } from '../services/testing'
import { ZatcaApiError } from './client'
import { readCertificate } from './csr'
import { connectDevice, continueChain, deviceRow, disconnectDevice, listDocuments, qrOf, reportPending, retryRejected, signerFor, stampDocument, stampMissing, stateOf, statusesOf, unstamped, xmlBetween, xmlOf, type Secrets, type Signer } from './service'
import { readTlv } from './sign'
import { fakePlatform } from './testing'
import { FIRST_PIH } from './ubl'

const profile = { ...EMPTY_PROFILE, street: 'طريق الملك فهد', building: '2322', district: 'العليا', city: 'الرياض', postalCode: '12211', branchName: 'الفرع الرئيسي', industry: 'تموينات', location: 'RRRD2929' }

/** a shop with its tax details, an owner password, two products and an open shift */
function shop() {
  const s = testShop('2026-11-14T07:00:00.000Z')
  saveShopCard(s.ctx, { name: { ar: 'بقالة التجربة', en: 'Test Grocery' }, vatNumber: '399999999900003', crNumber: '1010010000' })
  saveSetting(s.ctx, { key: 'zatca', value: profile })
  updateUser(s.ctx, { id: s.ownerId, patch: { password: 'owner-1234' } })
  const c = addCategory(s.ctx, { name: { ar: 'ألبان', en: 'Dairy' } })
  const unit = { name: { ar: 'حبة', en: 'Piece' }, saleType: 'piece' as const, factor: 1, price: 650, minPrice: 100, cost: 500 }
  const milk = saveProduct(s.ctx, { name: { ar: 'حليب طازج <1 لتر> & قشطة', en: 'Milk' }, categoryId: c.id, taxRate: 1500, stock: 100_000, active: true, units: [unit] }).product
  const bread = saveProduct(s.ctx, { name: { ar: 'خبز', en: 'Bread' }, categoryId: c.id, taxRate: 1500, stock: 100_000, active: true, units: [{ ...unit, price: 100 }] }).product
  const medicine = saveProduct(s.ctx, { name: { ar: 'دواء', en: 'Medicine' }, categoryId: c.id, taxRate: 0, stock: 100_000, active: true, units: [{ ...unit, price: 1500 }] }).product
  openShift(s.ctx, { openingFloat: 10_000 })
  const line = (p: typeof milk, qty = 1000) => ({ productId: p.id, unitId: p.units[0].id, qty, unitPrice: p.units[0].price })
  return { ...s, milk, bread, medicine, line }
}

/** connects the shop through the stand-in platform and returns what the app would keep */
async function connected(env: 'simulation' | 'production' = 'simulation') {
  const s = shop()
  const platform = fakePlatform()
  const secrets: Secrets = await connectDevice(s.ctx, platform.client, { env, otp: '123456', appVersion: '1.1.0' })
  const signer: Signer = signerFor(s.db, secrets)!
  // what the app does on every operation: stamp inside the transaction
  s.ctx.stamp = (tx, kind, id) => stampDocument(tx, s.ctx.now(), signer, kind, id)
  const docs = () => s.db.select().from(t.zatcaDocuments).orderBy(asc(t.zatcaDocuments.icv)).all()
  const xml = (uuid: string) => inflateSync(s.db.select().from(t.zatcaDocuments).where(eq(t.zatcaDocuments.uuid, uuid)).get()!.xml).toString('utf8')
  return { ...s, platform, secrets, signer, docs, xml }
}

/** the invoice hash worked out from the finished file alone, the way ZATCA does it */
function hashOfFile(xml: string): string {
  const body = xml
    .replace(/^<\?xml[^>]*\?>\n/, '')
    .replace(/<ext:UBLExtensions>[\s\S]*<\/ext:UBLExtensions>/, '')
    .replace(/<cac:AdditionalDocumentReference>\s*<cbc:ID>QR<\/cbc:ID>[\s\S]*?<\/cac:AdditionalDocumentReference>/, '')
    .replace(/<cac:Signature>[\s\S]*?<\/cac:Signature>/, '')
  return createHash('sha256').update(body).digest('base64')
}

const pick = (xml: string, tag: string) => new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`).exec(xml)?.[1]

describe('connecting to ZATCA', () => {
  it('needs the tax details and an owner password first', async () => {
    const s = testShop()
    const platform = fakePlatform()
    await expect(connectDevice(s.ctx, platform.client, { env: 'simulation', otp: '123456', appVersion: '1.1.0' })).rejects.toThrow(/tax details/)
    saveShopCard(s.ctx, { name: { ar: 'بقالة', en: 'Shop' }, vatNumber: '399999999900003', crNumber: '1010010000' })
    saveSetting(s.ctx, { key: 'zatca', value: profile })
    await expect(connectDevice(s.ctx, platform.client, { env: 'simulation', otp: '123456', appVersion: '1.1.0' })).rejects.toThrow(/password/)
    updateUser(s.ctx, { id: s.ownerId, patch: { password: 'owner-1234' } })
    await expect(connectDevice(s.ctx, platform.client, { env: 'simulation', otp: '12', appVersion: '1.1.0' })).rejects.toThrow(/6 digits/)
    expect(platform.calls).toEqual([])
    expect(deviceRow(s.db)).toBeUndefined()
  })

  it('says what is missing in the tax details', () => {
    expect(profileProblems({ name: { ar: '' }, vatNumber: '123', crNumber: null }, EMPTY_PROFILE)).toEqual(['name', 'vat', 'id', 'street', 'building', 'district', 'city', 'postal', 'branch', 'industry', 'location'])
    expect(profileProblems({ name: { ar: 'بقالة' }, vatNumber: '399999999900003', crNumber: '1010010000' }, profile)).toEqual([])
    // a member of a VAT group names its branch by its 10-digit number
    expect(profileProblems({ name: { ar: 'بقالة' }, vatNumber: '399999999910003', crNumber: '1010010000' }, profile)).toEqual(['branch'])
  })

  it('asks for the certificate, passes the three checks, and saves the device without its key', async () => {
    const s = await connected()
    expect(s.platform.calls.map((c) => c.what)).toEqual(['compliance', 'check', 'check', 'check', 'production:C1'])
    expect(s.platform.calls[0].otp).toBe('123456')
    // the samples are an invoice, a credit note and a debit note, chained
    expect(s.platform.calls.slice(1, 4).map((c) => pick(c.xml!, 'cbc:InvoiceTypeCode'))).toEqual(['388', '381', '383'])
    expect(s.platform.calls[2].xml).toContain(s.platform.calls[1].hash!)
    const device = deviceRow(s.db)!
    expect(device).toMatchObject({ env: 'simulation', firstCounter: 1, lastIcv: 0, lastHash: FIRST_PIH, requestId: 'P1' })
    expect(device.serial).toMatch(/^1-ShopManager\|2-1\.1\.0\|3-[0-9a-f-]{36}$/)
    // nothing secret is in the database, so no backup can carry it
    const everything = JSON.stringify(s.sqlite.prepare('select * from zatca_device').all()) + JSON.stringify(s.sqlite.prepare('select key, value from settings').all())
    expect(everything).not.toContain(s.secrets.privateKey)
    expect(everything).not.toContain(s.secrets.secret)
    expect(s.db.select().from(t.auditLog).where(eq(t.auditLog.action, 'zatca.connect')).all()).toHaveLength(1)
  })

  it('the owner keeps a password while the shop is connected', async () => {
    const s = await connected()
    expect(() => updateUser(s.ctx, { id: s.ownerId, patch: { password: null } })).toThrow(/connected to ZATCA/)
    disconnectDevice(s.ctx)
    expect(() => updateUser(s.ctx, { id: s.ownerId, patch: { password: null } })).not.toThrow()
  })

  it('a certificate for another key is of no use: this computer cannot stamp', async () => {
    const s = await connected()
    expect(signerFor(s.db, { privateKey: 'a'.repeat(63) + '1', secret: 'x' })).toBeNull()
    expect(signerFor(s.db, null)).toBeNull()
    expect(stateOf(s.db, null, null)).toMatchObject({ keyMissing: true, device: { env: 'simulation' } })
  })
})

describe('stamping', () => {
  it('every sale gets a signed XML, a hash, a QR code, and waits to be reported', async () => {
    const s = await connected()
    const inv = sell(s.ctx, { lines: [s.line(s.milk, 3000), s.line(s.bread, 2000)], discount: 0, payments: [{ method: 'cash', amount: 2150 }] })
    const [doc] = s.docs()
    expect(doc).toMatchObject({ kind: 'invoice', docId: inv.id, number: '000001', icv: 1, pih: FIRST_PIH, status: 'pending', env: 'simulation' })
    const xml = s.xml(doc.uuid)
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<Invoice xmlns=')).toBe(true)
    expect(pick(xml, 'cbc:InvoiceTypeCode')).toBe('388')
    expect(xml).toContain('<cbc:InvoiceTypeCode name="0200000">388</cbc:InvoiceTypeCode>')
    expect(xml).toContain('<cbc:CompanyID>399999999900003</cbc:CompanyID>')
    expect(xml).toContain('<cbc:ID schemeID="CRN">1010010000</cbc:ID>')
    // text that XML needs escaped is escaped
    expect(xml).toContain('<cbc:Name>حليب طازج &lt;1 لتر&gt; &amp; قشطة</cbc:Name>')
    // the totals are the till's totals
    expect(xml).toContain('<cbc:TaxInclusiveAmount currencyID="SAR">21.50</cbc:TaxInclusiveAmount>')
    expect(xml).toContain('<cbc:PayableAmount currencyID="SAR">21.50</cbc:PayableAmount>')
    expect(xml).toContain(`<cbc:TaxExclusiveAmount currencyID="SAR">${(inv.net / 100).toFixed(2)}</cbc:TaxExclusiveAmount>`)
    expect(xml).not.toContain('PayableRoundingAmount')

    // the hash in the file is the hash of the file, and the chain moved on
    expect(hashOfFile(xml)).toBe(doc.hash)
    expect(deviceRow(s.db)).toMatchObject({ lastIcv: 1, lastHash: doc.hash })

    // the stamp: this device's signature of the hash, checked by OpenSSL with the certificate's key
    const signature = Buffer.from(pick(xml, 'ds:SignatureValue')!, 'base64')
    const key = createPublicKey({ key: s.signer.certificate.publicKeyInfo, format: 'der', type: 'spki' })
    expect(verify('sha256', Buffer.from(doc.hash, 'base64'), key, signature)).toBe(true)
    expect(pick(xml, 'ds:X509Certificate')).toBe(s.signer.certificate.base64)
    expect(readCertificate(pick(xml, 'ds:X509Certificate')!).serial).toBe(pick(xml, 'ds:X509SerialNumber'))

    // the QR code: nine fields, the same in the file and in the database
    const qr = readTlv(doc.qr)
    expect(qr).toHaveLength(9)
    expect(qr.slice(0, 5).map((b) => b.toString('utf8'))).toEqual(['بقالة التجربة', '399999999900003', `${pick(xml, 'cbc:IssueDate')}T${pick(xml, 'cbc:IssueTime')}`, '21.50', (inv.tax / 100).toFixed(2)])
    expect(qr[5].toString()).toBe(doc.hash)
    expect(qr[6].toString()).toBe(signature.toString('base64'))
    expect(qr[7].equals(s.signer.certificate.publicKeyInfo)).toBe(true)
    expect(qr[8].equals(s.signer.certificate.signature)).toBe(true)
    expect(xml).toContain(`<cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${doc.qr}</cbc:EmbeddedDocumentBinaryObject>`)
    expect(qrOf(s.db, { kind: 'invoice', id: inv.id })).toBe(doc.qr)
    expect(xmlOf(s.db, { kind: 'invoice', id: inv.id })).toEqual({ number: '000001', xml })
  })

  it('each document points back to the one before it', async () => {
    const s = await connected()
    const a = sell(s.ctx, { lines: [s.line(s.milk)], discount: 0, payments: [{ method: 'cash', amount: 650 }] })
    s.later(5)
    const note = returnItems(s.ctx, { invoiceId: a.id, picks: [{ index: 0, qty: 1000, restock: 'sellable' }], refund: [{ method: 'cash', amount: 650 }], reason: 'تالف' })
    s.later(5)
    const b = sell(s.ctx, { lines: [s.line(s.bread)], discount: 0, payments: [{ method: 'mada', amount: 100 }] })
    const docs = s.docs()
    expect(docs.map((d) => [d.kind, d.docId, d.icv])).toEqual([
      ['invoice', a.id, 1],
      ['credit-note', note.id, 2],
      ['invoice', b.id, 3]
    ])
    expect(docs[1].pih).toBe(docs[0].hash)
    expect(docs[2].pih).toBe(docs[1].hash)
    for (const d of docs) expect(hashOfFile(s.xml(d.uuid))).toBe(d.hash)

    // the credit note names its invoice and its reason, and how the money went back
    const xml = s.xml(docs[1].uuid)
    expect(pick(xml, 'cbc:InvoiceTypeCode')).toBe('381')
    expect(xml).toMatch(/<cac:BillingReference>\s*<cac:InvoiceDocumentReference>\s*<cbc:ID>000001<\/cbc:ID>/)
    expect(xml).toContain('<cbc:InstructionNote>تالف</cbc:InstructionNote>')
    expect(xml).toContain('<cbc:PayableAmount currencyID="SAR">6.50</cbc:PayableAmount>')
    // card payments carry their own code
    expect(s.xml(docs[2].uuid)).toContain('<cbc:PaymentMeansCode>48</cbc:PaymentMeansCode>')
  })

  it('an invoice discount is one allowance before VAT, and the document still adds up to what was paid', async () => {
    const s = await connected()
    const customer = addAccount(s.ctx, { account: { type: 'debtor', currency: 'SAR' }, newContact: { name: 'مطعم الواحة', kind: 'company', categoryId: 'customers', vatNumber: '311111111100003' } })
    const inv = sell(s.ctx, { lines: [s.line(s.milk, 10_000), s.line(s.bread, 7000)], discount: 700, customerAccountId: customer.id, payments: [{ method: 'credit', amount: 6500 }] })
    const xml = s.xml(s.docs()[0].uuid)
    const sar = (tag: string) => Math.round(Number(new RegExp(`<cbc:${tag} currencyID="SAR">([0-9.]+)<`).exec(xml)![1]) * 100)
    const lineNets = [...xml.matchAll(/<cac:InvoiceLine>[\s\S]*?<cbc:LineExtensionAmount currencyID="SAR">([0-9.]+)</g)].map((m) => Math.round(Number(m[1]) * 100))
    const allowance = Math.round(Number(/<cac:AllowanceCharge>[\s\S]*?<cbc:Amount currencyID="SAR">([0-9.]+)</.exec(xml)![1]) * 100)
    // BR-CO-10, BR-CO-13, BR-CO-15, BR-CO-16: the sums ZATCA checks
    expect(sar('LineExtensionAmount')).toBe(lineNets.reduce((a, b) => a + b, 0))
    expect(sar('AllowanceTotalAmount')).toBe(allowance)
    expect(sar('TaxExclusiveAmount')).toBe(sar('LineExtensionAmount') - allowance)
    expect(sar('TaxExclusiveAmount')).toBe(inv.net)
    expect(sar('TaxInclusiveAmount')).toBe(inv.total)
    expect(sar('PayableAmount')).toBe(7200 - 700)
    expect(allowance).toBeGreaterThan(0)
    // the customer is named; a sale on credit carries its own payment code
    expect(xml).toContain('<cbc:RegistrationName>مطعم الواحة</cbc:RegistrationName>')
    expect(xml).toContain('<cbc:CompanyID>311111111100003</cbc:CompanyID>')
    expect(xml).toContain('<cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>')
  })

  it('a 0% item is reported with the reason chosen in Settings, beside the 15% items', async () => {
    const s = await connected()
    sell(s.ctx, { lines: [s.line(s.milk), s.line(s.medicine)], discount: 0, payments: [{ method: 'cash', amount: 2150 }] })
    const xml = s.xml(s.docs()[0].uuid)
    expect(xml).toContain('<cbc:TaxExemptionReasonCode>VATEX-SA-35</cbc:TaxExemptionReasonCode>')
    expect([...xml.matchAll(/<cac:TaxSubtotal>/g)]).toHaveLength(2)
    expect(xml).toMatch(/<cac:ClassifiedTaxCategory>\s*<cbc:ID>Z<\/cbc:ID>\s*<cbc:Percent>0.00<\/cbc:Percent>/)
  })

  it('an edited invoice is a credit note, then the new invoice, in that order', async () => {
    const s = await connected()
    const a = sell(s.ctx, { lines: [s.line(s.milk)], discount: 0, payments: [{ method: 'cash', amount: 650 }] })
    const b = replaceInvoice(s.ctx, { originalId: a.id, draft: { lines: [s.line(s.milk, 2000)], discount: 0, payments: [{ method: 'cash', amount: 1300 }] }, reason: 'تعديل الكمية' })
    const c = cancelInvoice(s.ctx, { invoiceId: b.id, reason: 'إلغاء' })
    expect(s.docs().map((d) => [d.kind, d.icv])).toEqual([
      ['invoice', 1],
      ['credit-note', 2],
      ['invoice', 3],
      ['credit-note', 4]
    ])
    expect(s.docs()[3].docId).toBe(c.id)
    expect(unstamped(s.db)).toEqual([])
  })

  it('a stamp that fails never stops the sale; the document is stamped on the next try', async () => {
    const s = await connected()
    const stamp = s.ctx.stamp!
    // what the app's wrapper does: catch, and leave the document for later
    s.ctx.stamp = () => undefined
    const a = sell(s.ctx, { lines: [s.line(s.milk)], discount: 0, payments: [{ method: 'cash', amount: 650 }] })
    s.ctx.stamp = stamp
    const b = sell(s.ctx, { lines: [s.line(s.bread)], discount: 0, payments: [{ method: 'cash', amount: 100 }] })
    expect(s.docs().map((d) => d.docId)).toEqual([b.id])
    expect(unstamped(s.db)).toEqual([{ kind: 'invoice', id: a.id, counter: 1 }])
    expect(stateOf(s.db, s.signer, null).counts).toMatchObject({ pending: 1, unstamped: 1 })
    expect(stampMissing(s.ctx, s.signer)).toEqual({ stamped: 1, error: null })
    const docs = s.docs()
    expect(docs.map((d) => d.docId)).toEqual([a.id, b.id])
    // stamped late: it points back to the last document stamped before it
    expect(docs[0].pih).toBe(docs[1].hash)
    expect(unstamped(s.db)).toEqual([])
  })

  it('invoices issued before the shop connected are left as they are', async () => {
    const s = shop()
    const before = sell(s.ctx, { lines: [s.line(s.milk)], discount: 0, payments: [{ method: 'cash', amount: 650 }] })
    const platform = fakePlatform()
    const secrets = await connectDevice(s.ctx, platform.client, { env: 'production', otp: '123456', appVersion: '1.1.0' })
    const signer = signerFor(s.db, secrets)!
    expect(deviceRow(s.db)).toMatchObject({ firstCounter: 2 })
    expect(unstamped(s.db)).toEqual([])
    expect(qrOf(s.db, { kind: 'invoice', id: before.id })).toBeNull()
    s.ctx.stamp = (tx, kind, id) => stampDocument(tx, s.ctx.now(), signer, kind, id)
    sell(s.ctx, { lines: [s.line(s.milk)], discount: 0, payments: [{ method: 'cash', amount: 650 }] })
    expect(s.db.select().from(t.zatcaDocuments).all().map((d) => d.icv)).toEqual([2])
  })

  it('a stamped document is never changed or deleted', async () => {
    const s = await connected()
    sell(s.ctx, { lines: [s.line(s.milk)], discount: 0, payments: [{ method: 'cash', amount: 650 }] })
    expect(() => s.sqlite.prepare('delete from zatca_documents').run()).toThrow(/never deleted/)
    expect(() => s.sqlite.prepare("update zatca_documents set hash = 'x'").run()).toThrow(/never altered/)
    expect(() => s.sqlite.prepare("update zatca_documents set xml = x'00'").run()).toThrow(/never altered/)
    expect(() => s.sqlite.prepare("update zatca_documents set status = 'reported'").run()).not.toThrow()
  })
})

describe('reporting', () => {
  it('sends what waits, oldest first, and keeps what the platform answered', async () => {
    const s = await connected()
    const a = sell(s.ctx, { lines: [s.line(s.milk)], discount: 0, payments: [{ method: 'cash', amount: 650 }] })
    const b = sell(s.ctx, { lines: [s.line(s.bread)], discount: 0, payments: [{ method: 'cash', amount: 100 }] })
    const c = sell(s.ctx, { lines: [s.line(s.bread)], discount: 0, payments: [{ method: 'cash', amount: 100 }] })
    s.platform.calls.length = 0
    s.platform.answers.push(
      { outcome: 'accepted', http: 200, status: 'REPORTED', warnings: [], errors: [] },
      { outcome: 'accepted-with-warnings', http: 202, status: 'REPORTED', warnings: [{ code: 'BR-KSA-37', message: 'building number' }], errors: [] },
      { outcome: 'rejected', http: 400, status: 'NOT_REPORTED', warnings: [], errors: [{ code: 'BR-KSA-40', message: 'VAT number' }] }
    )
    s.later(1)
    expect(await reportPending(s.ctx, s.platform.client, s.signer)).toEqual({ sent: 3, error: null })
    expect(s.platform.calls.map((x) => x.uuid)).toEqual(s.docs().map((d) => d.uuid))
    // what is sent is the stored document and its hash
    expect(s.platform.calls[0]).toMatchObject({ what: 'report', hash: s.docs()[0].hash, xml: s.xml(s.docs()[0].uuid) })
    expect(statusesOf(s.db, [a.id, b.id, c.id])).toEqual({ [a.id]: 'reported', [b.id]: 'warning', [c.id]: 'rejected' })
    const rows = listDocuments(s.ctx, {})
    expect(rows.map((r) => [r.number, r.status, r.attempts, r.messages])).toEqual([
      ['000003', 'rejected', 1, [{ level: 'error', code: 'BR-KSA-40', message: 'VAT number' }]],
      ['000002', 'warning', 1, [{ level: 'warning', code: 'BR-KSA-37', message: 'building number' }]],
      ['000001', 'reported', 1, []]
    ])
    expect(rows[0].reportedAt).toBeNull()
    expect(rows[2].reportedAt).not.toBeNull()
    expect(stateOf(s.db, s.signer, null)).toMatchObject({ counts: { pending: 0, reported: 1, warning: 1, rejected: 1, unstamped: 0 }, oldestPendingAt: null, keyMissing: false })

    // a rejected document goes back in the queue when the owner asks
    expect(retryRejected(s.ctx, {})).toBe(1)
    expect(await reportPending(s.ctx, s.platform.client, s.signer)).toEqual({ sent: 1, error: null })
    expect(statusesOf(s.db, [c.id])).toEqual({ [c.id]: 'reported' })
    expect(await reportPending(s.ctx, s.platform.client, s.signer)).toEqual({ sent: 0, error: null })
  })

  it('with no internet the documents wait, and go when it is back', async () => {
    const s = await connected()
    sell(s.ctx, { lines: [s.line(s.milk)], discount: 0, payments: [{ method: 'cash', amount: 650 }] })
    sell(s.ctx, { lines: [s.line(s.bread)], discount: 0, payments: [{ method: 'cash', amount: 100 }] })
    s.platform.calls.length = 0
    s.platform.answers.push(new ZatcaApiError('network', 'The Fatoora platform could not be reached'))
    const r = await reportPending(s.ctx, s.platform.client, s.signer)
    expect(r.sent).toBe(0)
    expect(r.error?.kind).toBe('network')
    // it stopped at the first one: the second was not tried
    expect(s.platform.calls).toHaveLength(1)
    const state = stateOf(s.db, s.signer, null)
    expect(state.counts.pending).toBe(2)
    expect(state.oldestPendingAt).not.toBeNull()
    expect(listDocuments(s.ctx, { status: 'pending' }).map((d) => [d.attempts, d.problem])).toEqual([
      [0, null],
      [1, 'The Fatoora platform could not be reached']
    ])
    expect(await reportPending(s.ctx, s.platform.client, s.signer)).toEqual({ sent: 2, error: null })
  })

  it('the archive gives the signed files of a period', async () => {
    const s = await connected()
    sell(s.ctx, { lines: [s.line(s.milk)], discount: 0, payments: [{ method: 'cash', amount: 650 }] })
    const day = s.docs()[0].issuedAt.slice(0, 10)
    const files = xmlBetween(s.db, { from: `${day}T00:00:00`, to: `${day}T23:59:60` })
    expect(files.map((f) => f.name)).toEqual([`${day}_000001.xml`])
    expect(files[0].xml.toString('utf8')).toBe(s.xml(s.docs()[0].uuid))
    expect(xmlBetween(s.db, { from: '2020-01-01', to: '2020-02-01' })).toEqual([])
  })
})

describe('the counter never goes back', () => {
  it('continues from the chain kept on this computer when the data is older', async () => {
    const s = await connected()
    sell(s.ctx, { lines: [s.line(s.milk)], discount: 0, payments: [{ method: 'cash', amount: 650 }] })
    // nothing to do when the data is as new as the chain
    expect(continueChain(s.ctx, { icv: 1, hash: 'same' })).toBe(false)
    expect(continueChain(s.ctx, null)).toBe(false)
    // the database was restored from before invoices 2 to 7
    expect(continueChain(s.ctx, { icv: 7, hash: 'aGFzaC1vZi03' })).toBe(true)
    expect(deviceRow(s.db)).toMatchObject({ lastIcv: 7, lastHash: 'aGFzaC1vZi03' })
    const next = sell(s.ctx, { lines: [s.line(s.bread)], discount: 0, payments: [{ method: 'cash', amount: 100 }] })
    const doc = s.docs().find((d) => d.docId === next.id)!
    expect(doc).toMatchObject({ icv: 8, pih: 'aGFzaC1vZi03' })
  })

  it('connecting again in the same environment keeps the chain; a new environment starts stamping from there', async () => {
    const s = await connected('simulation')
    sell(s.ctx, { lines: [s.line(s.milk)], discount: 0, payments: [{ method: 'cash', amount: 650 }] })
    const hash = s.docs()[0].hash
    await connectDevice(s.ctx, s.platform.client, { env: 'simulation', otp: '654321', appVersion: '1.1.0' })
    expect(deviceRow(s.db)).toMatchObject({ env: 'simulation', firstCounter: 1, lastIcv: 1, lastHash: hash })
    await connectDevice(s.ctx, s.platform.client, { env: 'production', otp: '654321', appVersion: '1.1.0' })
    expect(deviceRow(s.db)).toMatchObject({ env: 'production', firstCounter: 2, lastIcv: 1, lastHash: hash })
    // what was stamped in the trial is not sent to the real platform
    expect(stateOf(s.db, null, null).counts.pending).toBe(0)
  })
})
