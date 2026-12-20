import { createHash } from 'node:crypto'
import { bits, context, integer, octets, oid, parseDer, printable, readInteger, readOid, readText, readTime, seq, set, utf8, type DerNode } from './der'
import { publicKeyOf, signDigest } from './secp256k1'

/**
 * The device's identity with ZATCA (Security Features Implementation
 * Standards §2.2 and the Fatoora portal manual): a secp256k1 key pair, the
 * certificate request (CSR) that carries the shop's VAT number and this
 * device's serial, and reading the certificate ZATCA sends back (the CSID).
 */

export type ZatcaEnv = 'sandbox' | 'simulation' | 'production'

/** which certificate template ZATCA issues from, per environment */
const TEMPLATE: Record<ZatcaEnv, string> = { sandbox: 'TSTZATCA-Code-Signing', simulation: 'PREZATCA-Code-Signing', production: 'ZATCA-Code-Signing' }

const OID = {
  ecPublicKey: '1.2.840.10045.2.1',
  secp256k1: '1.3.132.0.10',
  ecdsaSha256: '1.2.840.10045.4.3.2',
  extensionRequest: '1.2.840.113549.1.9.14',
  certificateTemplateName: '1.3.6.1.4.1.311.20.2',
  subjectAltName: '2.5.29.17',
  commonName: '2.5.4.3',
  surname: '2.5.4.4',
  country: '2.5.4.6',
  organization: '2.5.4.10',
  organizationalUnit: '2.5.4.11',
  title: '2.5.4.12',
  businessCategory: '2.5.4.15',
  registeredAddress: '2.5.4.26',
  userId: '0.9.2342.19200300.100.1.1'
}

/** short names for the parts of an issuer name, as ZATCA writes them */
const NAME_KEYS: Record<string, string> = {
  '2.5.4.3': 'CN',
  '2.5.4.6': 'C',
  '2.5.4.7': 'L',
  '2.5.4.8': 'ST',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.5': 'SERIALNUMBER',
  '0.9.2342.19200300.100.1.25': 'DC',
  '0.9.2342.19200300.100.1.1': 'UID',
  '1.2.840.113549.1.9.1': 'E'
}

export interface CsrInput {
  env: ZatcaEnv
  /** free text that names this device at the taxpayer, e.g. "ShopManager-POS1" */
  commonName: string
  /** "1-Solution|2-Version|3-Serial" */
  serialNumber: string
  /** the shop's VAT registration number: 15 digits, first and last are 3 */
  vatNumber: string
  /** branch name; for a VAT group member, its 10-digit TIN */
  branchName: string
  /** the taxpayer's legal name */
  organizationName: string
  /** which documents this device issues: T S 0 0, e.g. "0100" = simplified only */
  invoiceTypes: string
  /** branch address (the short national address, or free text) */
  location: string
  /** what the business does, e.g. "Retail" */
  industry: string
}

const attr = (type: string, value: Uint8Array) => set(seq(oid(type), value))

/** SubjectPublicKeyInfo for a secp256k1 public point (88 bytes) */
export const publicKeyInfo = (publicKey: Uint8Array): Buffer => seq(seq(oid(OID.ecPublicKey), oid(OID.secp256k1)), bits(publicKey))

/** an ECDSA signature as DER: SEQUENCE { r, s } */
export const signatureDer = (sig: { r: bigint; s: bigint }): Buffer => seq(integer(sig.r), integer(sig.s))

/** signs data the way ZATCA expects everywhere: ECDSA over SHA-256, DER-encoded */
export const signSha256 = (data: Uint8Array, privateHex: string): Buffer => signatureDer(signDigest(createHash('sha256').update(data).digest(), privateHex))

const pem = (label: string, der: Uint8Array): string => `-----BEGIN ${label}-----\n${Buffer.from(der).toString('base64').replace(/(.{64})/g, '$1\n').trimEnd()}\n-----END ${label}-----\n`

/** the certificate request, as PEM text */
export function buildCsr(input: CsrInput, privateHex: string): string {
  const subject = seq(
    attr(OID.country, printable('SA')),
    attr(OID.organizationalUnit, utf8(input.branchName)),
    attr(OID.organization, utf8(input.organizationName)),
    attr(OID.commonName, utf8(input.commonName))
  )
  const directoryName = seq(
    attr(OID.surname, utf8(input.serialNumber)),
    attr(OID.userId, utf8(input.vatNumber)),
    attr(OID.title, utf8(input.invoiceTypes)),
    attr(OID.registeredAddress, utf8(input.location)),
    attr(OID.businessCategory, utf8(input.industry))
  )
  const extensions = seq(
    seq(oid(OID.certificateTemplateName), octets(printable(TEMPLATE[input.env]))),
    // subjectAltName = GeneralNames { [4] directoryName }
    seq(oid(OID.subjectAltName), octets(seq(context(4, directoryName))))
  )
  const info = seq(integer(0n), subject, publicKeyInfo(publicKeyOf(privateHex)), context(0, seq(oid(OID.extensionRequest), set(extensions))))
  const request = seq(info, seq(oid(OID.ecdsaSha256)), bits(signSha256(info, privateHex)))
  return pem('CERTIFICATE REQUEST', request)
}

/* --------------------------- the certificate --------------------------- */

export interface CertificateInfo {
  /** the certificate as ZATCA sends it: base64 of its DER bytes, one line */
  base64: string
  /** "CN=…, DC=…, DC=…": most specific part first, as ZATCA's samples write it */
  issuer: string
  /** the serial number in decimal */
  serial: string
  /** SubjectPublicKeyInfo, DER: tag 8 of the QR code */
  publicKeyInfo: Buffer
  /** the public point itself: 04, x, y */
  publicKey: Buffer
  /** the issuer's signature on the certificate, DER: tag 9 of the QR code */
  signature: Buffer
  notBefore: Date
  notAfter: Date
}

function nameText(name: DerNode): string {
  const parts = name.children.map((rdn) =>
    rdn.children
      .map((a) => {
        const type = readOid(a.children[0])
        return `${NAME_KEYS[type] ?? type}=${readText(a.children[1])}`
      })
      .join('+')
  )
  return parts.reverse().join(', ')
}

/** reads the certificate ZATCA issued; accepts PEM, or the bare base64 body */
export function readCertificate(text: string): CertificateInfo {
  const base64 = text.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '')
  const cert = parseDer(Buffer.from(base64, 'base64'))
  const [tbs, , signature] = cert.children
  if (cert.tag !== 0x30 || !tbs || !signature || signature.tag !== 0x03) throw new Error('This is not a certificate')
  const fields = tbs.children[0]?.tag === 0xa0 ? tbs.children.slice(1) : tbs.children
  const [serial, , issuer, validity, , spki] = fields
  if (!serial || !issuer || !validity || !spki) throw new Error('This is not a certificate')
  const point = spki.children[1]
  if (!point || point.tag !== 0x03) throw new Error('The certificate has no public key')
  return {
    base64,
    issuer: nameText(issuer),
    serial: readInteger(serial).toString(10),
    publicKeyInfo: Buffer.from(spki.raw),
    publicKey: Buffer.from(point.body.subarray(1)),
    signature: Buffer.from(signature.body.subarray(1)),
    notBefore: readTime(validity.children[0]),
    notAfter: readTime(validity.children[1])
  }
}

/** true when the certificate belongs to this private key */
export const certificateMatchesKey = (cert: CertificateInfo, privateHex: string): boolean => cert.publicKey.equals(publicKeyOf(privateHex))
