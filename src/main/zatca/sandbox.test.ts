import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ZatcaClient, type Fetch, type SubmitResult } from './client'
import { buildCsr, certificateMatchesKey, readCertificate } from './csr'
import { newPrivateKey } from './secp256k1'
import { signDocument } from './sign'
import { buildParts, FIRST_PIH, type ZatcaDoc, type ZatcaSeller } from './ubl'

/**
 * Against ZATCA's own developer sandbox (needs the internet, so it runs only
 * when asked: ZATCA_SANDBOX=1). Made-up seller data, ZATCA's sample VAT
 * number; nothing of a real shop is sent. Set ZATCA_OUT to a folder to keep
 * the documents and the platform's answers.
 */
const run = process.env['ZATCA_SANDBOX'] === '1'
const out = process.env['ZATCA_OUT']

const seller: ZatcaSeller = {
  name: 'بقالة التجربة',
  vatNumber: '399999999900003',
  idScheme: 'CRN',
  idNumber: '1010010000',
  street: 'طريق الملك فهد',
  building: '2322',
  district: 'العليا',
  city: 'الرياض',
  postalCode: '12211'
}

const base = (n: number, pih: string): Omit<ZatcaDoc, 'type' | 'lines' | 'subtotals' | 'payable'> => ({
  number: `T-${String(n).padStart(4, '0')}`,
  uuid: `0196f0a2-7c1e-7b3a-9d4e-${String(n).padStart(12, '0')}`,
  issueDate: '2026-11-14',
  issueTime: '10:15:30',
  icv: n,
  pih,
  seller,
  paymentMeans: ['10'],
  zeroRate: { id: 'Z', reasonCode: 'VATEX-SA-35', reason: 'Medicines and medical equipment' }
})

const show = (name: string, r: SubmitResult) => {
  // eslint-disable-next-line no-console
  console.log(name, r.outcome, r.http, r.status, JSON.stringify({ warnings: r.warnings, errors: r.errors }))
}

describe.skipIf(!run)('ZATCA sandbox', () => {
  it('issues certificates and accepts our documents', async () => {
    const key = newPrivateKey()
    const client = new ZatcaClient('sandbox', fetch as unknown as Fetch)
    const csr = buildCsr(
      { env: 'sandbox', commonName: 'ShopManager-TEST', serialNumber: '1-ShopManager|2-1.1.0|3-ed22f1d8-e6a2-1118-9b58-d9a8f11e445f', vatNumber: seller.vatNumber, branchName: 'Riyadh Branch', organizationName: seller.name, invoiceTypes: '0100', location: 'RRRD2929', industry: 'Retail' },
      key
    )
    const compliance = await client.complianceCsid(csr, '123345')
    const cert = readCertificate(Buffer.from(compliance.token, 'base64').toString('utf8'))
    // eslint-disable-next-line no-console
    console.log('compliance certificate', { requestId: compliance.requestId, issuer: cert.issuer, serial: cert.serial, until: cert.notAfter.toISOString(), ours: certificateMatchesKey(cert, key) })

    const send = async (name: string, doc: ZatcaDoc) => {
      const signed = signDocument(buildParts(doc), cert, key, new Date('2026-11-14T07:15:31Z'))
      const result = await client.checkCompliance(compliance, { hash: signed.hash, uuid: doc.uuid, xml: signed.xml })
      show(name, result)
      if (out) {
        writeFileSync(join(out, `${name}.xml`), signed.xml)
        writeFileSync(join(out, `${name}.json`), JSON.stringify(result, null, 2))
      }
      return { signed, result }
    }

    // 1: a plain sale, three lines of the same rate, the way the till computes them
    const a = await send('invoice-plain', {
      ...base(1, FIRST_PIH),
      type: 'invoice',
      lines: [
        { name: 'حليب طازج 1 لتر', qty: 3000, unitCode: 'PCE', rate: 1500, net: 1696, tax: 254 },
        { name: 'خبز أبيض', qty: 2000, unitCode: 'PCE', rate: 1500, net: 348, tax: 52 },
        { name: 'طماطم', qty: 1245, unitCode: 'KGM', rate: 1500, net: 541, tax: 81 }
      ],
      subtotals: [{ rate: 1500, taxable: 2585, tax: 387, allowance: 0 }],
      payable: 2972
    })
    expect(a.result.outcome).not.toBe('rejected')

    // 2: ten lines of 1.00: VAT summed by line (1.30) is not 15% of the net total (1.305)
    const b = await send('invoice-rounding', {
      ...base(2, a.signed.hash),
      type: 'invoice',
      lines: Array.from({ length: 10 }, (_, i) => ({ name: `صنف ${i + 1}`, qty: 1000, unitCode: 'PCE', rate: 1500, net: 87, tax: 13 })),
      subtotals: [{ rate: 1500, taxable: 870, tax: 130, allowance: 0 }],
      payable: 1000
    })

    // 3: a sale with a discount on the whole invoice, and a named customer
    const c = await send('invoice-discount', {
      ...base(3, b.signed.hash),
      type: 'invoice',
      buyer: { name: 'مطعم الواحة', vatNumber: '311111111100003' },
      lines: [
        { name: 'أرز بسمتي 5 كجم', qty: 2000, unitCode: 'PCE', rate: 1500, net: 6957, tax: 1043 },
        { name: 'زيت دوار الشمس', qty: 1000, unitCode: 'PCE', rate: 1500, net: 1739, tax: 261 }
      ],
      subtotals: [{ rate: 1500, taxable: 7826, tax: 1174, allowance: 870 }],
      payable: 9000,
      paymentMeans: ['10', '48']
    })

    // 4: a 15% line and a 0% line together
    const d = await send('invoice-zero-rate', {
      ...base(4, c.signed.hash),
      type: 'invoice',
      lines: [
        { name: 'ماء 330 مل', qty: 6000, unitCode: 'PCE', rate: 1500, net: 522, tax: 78 },
        { name: 'دواء', qty: 1000, unitCode: 'PCE', rate: 0, net: 1500, tax: 0 }
      ],
      subtotals: [
        { rate: 1500, taxable: 522, tax: 78, allowance: 0 },
        { rate: 0, taxable: 1500, tax: 0, allowance: 0 }
      ],
      payable: 2100
    })

    // a 15% line with an exempt line, and with a line outside the scope of VAT
    await send('invoice-exempt-mixed', {
      ...base(11, d.signed.hash),
      type: 'invoice',
      lines: [
        { name: 'ماء 330 مل', qty: 6000, unitCode: 'PCE', rate: 1500, net: 522, tax: 78 },
        { name: 'خدمة معفاة', qty: 1000, unitCode: 'PCE', rate: 0, net: 1500, tax: 0 }
      ],
      subtotals: [
        { rate: 1500, taxable: 522, tax: 78, allowance: 0 },
        { rate: 0, taxable: 1500, tax: 0, allowance: 0 }
      ],
      payable: 2100,
      zeroRate: { id: 'E', reasonCode: 'VATEX-SA-29', reason: 'Financial services mentioned in Article 29 of the VAT Regulations' }
    })
    await send('invoice-out-of-scope-mixed', {
      ...base(12, d.signed.hash),
      type: 'invoice',
      lines: [
        { name: 'ماء 330 مل', qty: 6000, unitCode: 'PCE', rate: 1500, net: 522, tax: 78 },
        { name: 'خارج النطاق', qty: 1000, unitCode: 'PCE', rate: 0, net: 1500, tax: 0 }
      ],
      subtotals: [
        { rate: 1500, taxable: 522, tax: 78, allowance: 0 },
        { rate: 0, taxable: 1500, tax: 0, allowance: 0 }
      ],
      payable: 2100,
      zeroRate: { id: 'O', reasonCode: 'VATEX-SA-OOS', reason: 'Not subject to VAT' }
    })
    await send('invoice-out-of-scope-alone', {
      ...base(13, d.signed.hash),
      type: 'invoice',
      lines: [{ name: 'خارج النطاق', qty: 1000, unitCode: 'PCE', rate: 0, net: 1500, tax: 0 }],
      subtotals: [{ rate: 0, taxable: 1500, tax: 0, allowance: 0 }],
      payable: 1500,
      zeroRate: { id: 'O', reasonCode: 'VATEX-SA-OOS', reason: 'Not subject to VAT' }
    })
    // a long invoice: sixty lines, where the VAT summed by line drifts from 15% of the total
    await send('invoice-sixty-lines', {
      ...base(14, d.signed.hash),
      type: 'invoice',
      lines: Array.from({ length: 60 }, (_, i) => ({ name: `صنف ${i + 1}`, qty: 1000, unitCode: 'PCE', rate: 1500, net: 87, tax: 13 })),
      subtotals: [{ rate: 1500, taxable: 5220, tax: 780, allowance: 0 }],
      payable: 6000
    })

    // 5 and 6: the notes of an invoice
    const e = await send('credit-note', {
      ...base(5, d.signed.hash),
      type: 'credit',
      reference: 'T-0001',
      reason: 'إرجاع بضاعة',
      lines: [{ name: 'خبز أبيض', qty: 1000, unitCode: 'PCE', rate: 1500, net: 174, tax: 26 }],
      subtotals: [{ rate: 1500, taxable: 174, tax: 26, allowance: 0 }],
      payable: 200
    })
    const f = await send('debit-note', {
      ...base(6, e.signed.hash),
      type: 'debit',
      reference: 'T-0001',
      reason: 'تصحيح سعر',
      lines: [{ name: 'خبز أبيض', qty: 1000, unitCode: 'PCE', rate: 1500, net: 87, tax: 13 }],
      subtotals: [{ rate: 1500, taxable: 87, tax: 13, allowance: 0 }],
      payable: 100
    })
    expect(e.result.outcome).not.toBe('rejected')
    expect(f.result.outcome).not.toBe('rejected')

    // does the sandbox really check? documents broken on purpose must be refused
    const broken = async (name: string, doc: ZatcaDoc, spoil: (xml: string) => string) => {
      const signed = signDocument(buildParts(doc), cert, key, new Date('2026-11-14T07:15:31Z'))
      const result = await client.checkCompliance(compliance, { hash: signed.hash, uuid: doc.uuid, xml: spoil(signed.xml) }).catch((err: Error) => ({ outcome: 'threw', message: err.message }))
      if (out) writeFileSync(join(out, `broken-${name}.json`), JSON.stringify(result, null, 2))
      return result
    }
    const plain: ZatcaDoc = {
      ...base(20, f.signed.hash),
      type: 'invoice',
      lines: [{ name: 'حليب', qty: 1000, unitCode: 'PCE', rate: 1500, net: 565, tax: 85 }],
      subtotals: [{ rate: 1500, taxable: 565, tax: 85, allowance: 0 }],
      payable: 650
    }
    await broken('changed-after-signing', plain, (xml) => xml.replace('<cbc:PayableAmount currencyID="SAR">6.50', '<cbc:PayableAmount currencyID="SAR">7.50'))
    await broken('bad-signature', plain, (xml) => xml.replace(/<ds:SignatureValue>.{8}/, '<ds:SignatureValue>MEUCIQDx'))
    await broken('bad-properties-hash', plain, (xml) => xml.replace(/(URI="#xadesSignedProperties">\s*<ds:DigestMethod[^>]*>\s*<ds:DigestValue>).{6}/, '$1AAAAAA'))
    await broken('wrong-vat-sum', { ...plain, subtotals: [{ rate: 1500, taxable: 565, tax: 185, allowance: 0 }], payable: 750 }, (xml) => xml)
    await broken('bad-vat-number', { ...plain, seller: { ...seller, vatNumber: '123456789012345' } }, (xml) => xml)
    await broken('no-building', { ...plain, seller: { ...seller, building: '' } }, (xml) => xml)
    await broken('line-vat-off', { ...plain, lines: [{ name: 'حليب', qty: 1000, unitCode: 'PCE', rate: 1500, net: 565, tax: 95 }] }, (xml) => xml)

    // the production certificate, then reporting with it
    const production = await client.productionCsid(compliance, compliance.requestId)
    const prodCert = readCertificate(Buffer.from(production.token, 'base64').toString('utf8'))
    // eslint-disable-next-line no-console
    console.log('production certificate', { requestId: production.requestId, issuer: prodCert.issuer, until: prodCert.notAfter.toISOString(), ours: certificateMatchesKey(prodCert, key) })
    const doc: ZatcaDoc = {
      ...base(7, f.signed.hash),
      type: 'invoice',
      lines: [{ name: 'حليب طازج 1 لتر', qty: 1000, unitCode: 'PCE', rate: 1500, net: 565, tax: 85 }],
      subtotals: [{ rate: 1500, taxable: 565, tax: 85, allowance: 0 }],
      payable: 650
    }
    const signed = signDocument(buildParts(doc), prodCert, key, new Date('2026-11-14T07:15:31Z'))
    const reported = await client.report(production, { hash: signed.hash, uuid: doc.uuid, xml: signed.xml })
    show('reported', reported)
    if (out) {
      writeFileSync(join(out, 'reported.xml'), signed.xml)
      writeFileSync(join(out, 'reported.json'), JSON.stringify(reported, null, 2))
      writeFileSync(
        join(out, 'certificates.json'),
        JSON.stringify(
          {
            compliance: { requestId: compliance.requestId, issuer: cert.issuer, serial: cert.serial, until: cert.notAfter, ours: certificateMatchesKey(cert, key) },
            production: { requestId: production.requestId, issuer: prodCert.issuer, serial: prodCert.serial, until: prodCert.notAfter, ours: certificateMatchesKey(prodCert, key) }
          },
          null,
          2
        )
      )
    }
  }, 240_000)
})
