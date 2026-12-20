import { publicKeyInfo, signSha256 } from './csr'
import { bits, context, integer, oid, parseDer, printable, seq, set, tlv, utf8 } from './der'
import type { Credentials, IssuedCsid, SubmitResult, ZatcaClient } from './client'
import { newPrivateKey } from './secp256k1'

/**
 * A stand-in for the Fatoora platform, for tests only: it issues a
 * certificate for whatever key a certificate request carries, and answers
 * reported documents the way the test tells it to.
 */

const name = (parts: [string, Buffer][]) => seq(...parts.map(([type, value]) => set(seq(oid(type), value))))
const ia5 = (s: string) => tlv(0x16, Buffer.from(s, 'latin1'))
const time = (s: string) => tlv(0x17, Buffer.from(s, 'latin1'))

/** a certificate shaped like ZATCA's for a public key (the bytes of a SubjectPublicKeyInfo), signed by a test authority */
export function testCertificate(subjectKeyInfo: Uint8Array, serial = 0x2f00003a9c1d4e5f60718293a4b5c6d7e8f9n, authorityKey = newPrivateKey()): string {
  const issuer = name([
    ['0.9.2342.19200300.100.1.25', ia5('local')],
    ['0.9.2342.19200300.100.1.25', ia5('gov')],
    ['0.9.2342.19200300.100.1.25', ia5('extgazt')],
    ['2.5.4.3', printable('TSZEINVOICE-SubCA-1')]
  ])
  const subject = name([
    ['2.5.4.6', printable('SA')],
    ['2.5.4.3', utf8('ShopManager-TEST')]
  ])
  const tbs = seq(context(0, integer(2n)), integer(serial), seq(oid('1.2.840.10045.4.3.2')), issuer, seq(time('260101000000Z'), time('310101000000Z')), subject, subjectKeyInfo)
  return seq(tbs, seq(oid('1.2.840.10045.4.3.2')), bits(signSha256(tbs, authorityKey))).toString('base64')
}

/** the key a certificate request was made for */
export function keyInfoOfCsr(pem: string): Buffer {
  const der = Buffer.from(pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s/g, ''), 'base64')
  return Buffer.from(parseDer(der).children[0].children[2].raw)
}

export const certificateFor = (privateKey: string, publicKeyOf: (k: string) => Buffer) => testCertificate(publicKeyInfo(publicKeyOf(privateKey)))

export interface FakePlatform {
  client: ZatcaClient
  /** every call made, in order */
  calls: { what: string; otp?: string; uuid?: string; xml?: string; hash?: string }[]
  /** what the next reported documents get; when empty, documents are accepted */
  answers: (SubmitResult | Error)[]
}

const accepted: SubmitResult = { outcome: 'accepted', http: 200, status: 'REPORTED', warnings: [], errors: [] }

export function fakePlatform(): FakePlatform {
  const calls: FakePlatform['calls'] = []
  const answers: FakePlatform['answers'] = []
  const issue = (csrOrNothing: Buffer | null, id: string): IssuedCsid => ({ token: Buffer.from(testCertificate(csrOrNothing!)).toString('base64'), secret: `secret-${id}`, requestId: id })
  let lastKey: Buffer | null = null
  const client = {
    async complianceCsid(csrPem: string, otp: string): Promise<IssuedCsid> {
      calls.push({ what: 'compliance', otp })
      lastKey = keyInfoOfCsr(csrPem)
      return issue(lastKey, 'C1')
    },
    async productionCsid(_c: Credentials, requestId: string): Promise<IssuedCsid> {
      calls.push({ what: `production:${requestId}` })
      return issue(lastKey, 'P1')
    },
    async checkCompliance(_c: Credentials, doc: { hash: string; uuid: string; xml: string }): Promise<SubmitResult> {
      calls.push({ what: 'check', ...doc })
      return accepted
    },
    async report(_c: Credentials, doc: { hash: string; uuid: string; xml: string }): Promise<SubmitResult> {
      calls.push({ what: 'report', ...doc })
      const next = answers.shift()
      if (next instanceof Error) throw next
      return next ?? accepted
    }
  }
  return { client: client as unknown as ZatcaClient, calls, answers }
}
