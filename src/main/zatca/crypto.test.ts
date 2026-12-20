import { createECDH, createHash, createPublicKey, generateKeyPairSync, sign, verify, X509Certificate } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { buildCsr, certificateMatchesKey, publicKeyInfo, readCertificate, signatureDer, signSha256 } from './csr'
import { bits, context, integer, oid, parseDer, printable, readInteger, readOid, readText, seq, set, tlv as derTlv, utf8 } from './der'
import { newPrivateKey, publicKeyOf, signDigest, verifyDigest } from './secp256k1'

/**
 * The curve arithmetic written for the app is checked against OpenSSL here
 * (the tests run in Node, whose crypto knows secp256k1; Electron's does not).
 */
const sha = (data: string) => createHash('sha256').update(data).digest()

describe('secp256k1', () => {
  it('derives the same public key as OpenSSL', () => {
    for (let i = 0; i < 5; i++) {
      const key = newPrivateKey()
      const ecdh = createECDH('secp256k1')
      ecdh.setPrivateKey(Buffer.from(key, 'hex'))
      expect(publicKeyOf(key).toString('hex')).toBe(ecdh.getPublicKey().toString('hex'))
    }
  })

  it('gives the known deterministic signature (RFC 6979)', () => {
    const key = '0000000000000000000000000000000000000000000000000000000000000001'
    const { r, s } = signDigest(sha('Satoshi Nakamoto'), key)
    expect(r.toString(16)).toBe('934b1ea10a4b3c1757e2b0c017d0b6143ce3c9a7e6a4a49860d7a6ab210ee3d8')
    expect(s.toString(16)).toBe('2442ce9d2b916064108014783e923ec36b49743e2ffa1c4496f01a512aafd9e5')
  })

  it('makes signatures OpenSSL accepts', () => {
    for (let i = 0; i < 5; i++) {
      const key = newPrivateKey()
      const publicKey = createPublicKey({ key: publicKeyInfo(publicKeyOf(key)), format: 'der', type: 'spki' })
      const data = Buffer.from(`invoice ${i} فاتورة`)
      expect(verify('sha256', data, publicKey, signSha256(data, key))).toBe(true)
      expect(verify('sha256', Buffer.from('another'), publicKey, signSha256(data, key))).toBe(false)
    }
  })

  it('accepts OpenSSL signatures and refuses changed ones', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'secp256k1' })
    const point = parseDer(publicKey.export({ type: 'spki', format: 'der' })).children[1].body.subarray(1)
    const data = Buffer.from('checked the other way round')
    const [r, s] = parseDer(sign('sha256', data, privateKey)).children.map(readInteger)
    expect(verifyDigest(sha(data.toString()), point, { r, s })).toBe(true)
    expect(verifyDigest(sha('something else'), point, { r, s })).toBe(false)
    expect(verifyDigest(sha(data.toString()), point, { r, s: s + 1n })).toBe(false)
  })
})

describe('DER', () => {
  it('writes and reads lengths, integers and object identifiers', () => {
    expect(integer(0n).toString('hex')).toBe('020100')
    expect(integer(128n).toString('hex')).toBe('02020080')
    expect(oid('1.2.840.10045.4.3.2').toString('hex')).toBe('06082a8648ce3d040302')
    expect(readOid(parseDer(oid('1.3.6.1.4.1.311.20.2')))).toBe('1.3.6.1.4.1.311.20.2')
    const long = utf8('ش'.repeat(200))
    expect(long.subarray(0, 4).toString('hex')).toBe('0c820190')
    expect(readText(parseDer(long))).toBe('ش'.repeat(200))
    expect(() => parseDer(Buffer.from('3003020100ff', 'hex'))).toThrow()
  })
})

const csrInput = {
  env: 'sandbox' as const,
  commonName: 'ShopManager-TEST',
  serialNumber: '1-ShopManager|2-1.1.0|3-ed22f1d8-e6a2-1118-9b58-d9a8f11e445f',
  vatNumber: '399999999900003',
  branchName: 'فرع الرياض',
  organizationName: 'بقالة التجربة',
  invoiceTypes: '0100',
  location: 'RRRD2929',
  industry: 'Retail'
}

describe('the certificate request', () => {
  it('is a signed PKCS#10 request that carries what ZATCA asks for', () => {
    const key = newPrivateKey()
    const pem = buildCsr(csrInput, key)
    expect(pem.startsWith('-----BEGIN CERTIFICATE REQUEST-----\n')).toBe(true)
    const der = Buffer.from(pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s/g, ''), 'base64')
    const [info, algorithm, signature] = parseDer(der).children
    expect(readOid(algorithm.children[0])).toBe('1.2.840.10045.4.3.2')
    // the request is signed by its own key
    const publicKey = createPublicKey({ key: publicKeyInfo(publicKeyOf(key)), format: 'der', type: 'spki' })
    expect(verify('sha256', info.raw, publicKey, signature.body.subarray(1))).toBe(true)

    const [version, subject, spki, attributes] = info.children
    expect(readInteger(version)).toBe(0n)
    expect(spki.raw.equals(publicKeyInfo(publicKeyOf(key)))).toBe(true)
    const names = Object.fromEntries(subject.children.map((rdn) => [readOid(rdn.children[0].children[0]), readText(rdn.children[0].children[1])]))
    expect(names).toEqual({ '2.5.4.6': 'SA', '2.5.4.11': 'فرع الرياض', '2.5.4.10': 'بقالة التجربة', '2.5.4.3': 'ShopManager-TEST' })

    const extensions = attributes.children[0].children[1].children[0].children
    const template = extensions.find((e) => readOid(e.children[0]) === '1.3.6.1.4.1.311.20.2')!
    expect(readText(parseDer(template.children[1].body))).toBe('TSTZATCA-Code-Signing')
    const san = extensions.find((e) => readOid(e.children[0]) === '2.5.29.17')!
    const directory = parseDer(san.children[1].body).children[0].children[0]
    const fields = Object.fromEntries(directory.children.map((rdn) => [readOid(rdn.children[0].children[0]), readText(rdn.children[0].children[1])]))
    expect(fields).toEqual({ '2.5.4.4': csrInput.serialNumber, '0.9.2342.19200300.100.1.1': '399999999900003', '2.5.4.12': '0100', '2.5.4.26': 'RRRD2929', '2.5.4.15': 'Retail' })
  })

  it('names the right certificate template for each environment', () => {
    const key = newPrivateKey()
    const template = (env: 'sandbox' | 'simulation' | 'production') => {
      const der = Buffer.from(buildCsr({ ...csrInput, env }, key).replace(/-----[A-Z ]+-----/g, '').replace(/\s/g, ''), 'base64')
      return der.toString('latin1').match(/[A-Z]*ZATCA-Code-Signing/)![0]
    }
    expect(template('sandbox')).toBe('TSTZATCA-Code-Signing')
    expect(template('simulation')).toBe('PREZATCA-Code-Signing')
    expect(template('production')).toBe('ZATCA-Code-Signing')
  })
})

/** a certificate shaped like ZATCA's, issued here for the test */
function testCertificate(key: string, serial: bigint): string {
  const name = (parts: [string, Buffer][]) => seq(...parts.map(([type, value]) => set(seq(oid(type), value))))
  const ia5 = (s: string) => derTlv(0x16, Buffer.from(s, 'latin1'))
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
  const time = (s: string) => derTlv(0x17, Buffer.from(s, 'latin1'))
  const tbs = seq(context(0, integer(2n)), integer(serial), seq(oid('1.2.840.10045.4.3.2')), issuer, seq(time('260101000000Z'), time('310101000000Z')), subject, publicKeyInfo(publicKeyOf(key)))
  return seq(tbs, seq(oid('1.2.840.10045.4.3.2')), bits(signSha256(tbs, key))).toString('base64')
}

describe('reading a certificate', () => {
  it('gives the issuer, serial, key and signature the stamp needs, like OpenSSL reads them', () => {
    const key = newPrivateKey()
    const serial = 0x2f00003a9c1d4e5f60718293a4b5c6d7e8f9n
    const base64 = testCertificate(key, serial)
    const cert = readCertificate(`-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----`)
    const x509 = new X509Certificate(Buffer.from(base64, 'base64'))

    expect(cert.base64).toBe(base64)
    expect(cert.issuer).toBe('CN=TSZEINVOICE-SubCA-1, DC=extgazt, DC=gov, DC=local')
    expect(cert.issuer).toBe(x509.issuer.split('\n').reverse().join(', '))
    expect(cert.serial).toBe(serial.toString(10))
    expect(BigInt(`0x${x509.serialNumber}`).toString(10)).toBe(cert.serial)
    expect(cert.publicKeyInfo.equals(x509.publicKey.export({ type: 'spki', format: 'der' }))).toBe(true)
    expect(cert.notAfter.toISOString()).toBe(new Date(x509.validTo).toISOString())
    expect(certificateMatchesKey(cert, key)).toBe(true)
    expect(certificateMatchesKey(cert, newPrivateKey())).toBe(false)
    // the signature read from the certificate is the issuer's signature of its body
    expect(x509.verify(x509.publicKey)).toBe(true)
    const [r, s] = parseDer(cert.signature).children.map(readInteger)
    expect(signatureDer({ r, s }).equals(cert.signature)).toBe(true)
  })

  it('refuses something that is not a certificate', () => {
    expect(() => readCertificate('aGVsbG8=')).toThrow()
  })
})
