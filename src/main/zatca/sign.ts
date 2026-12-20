import { createHash } from 'node:crypto'
import { signSha256, type CertificateInfo } from './csr'
import type { DocParts } from './ubl'

/**
 * The cryptographic stamp of a simplified tax invoice (ZATCA Security
 * Features Implementation Standards): the invoice hash, its ECDSA signature
 * by this device's key, the XAdES signature block, and the QR code with its
 * nine fields. The layout of the signature block follows ZATCA's own SDK
 * samples to the space: the validator hashes the signed properties as they
 * are written.
 */

const sha256 = (data: string | Uint8Array): Buffer => createHash('sha256').update(data).digest()

/** ZATCA's "hash" of a text: base64 of the hexadecimal SHA-256 */
export const hexHash = (text: string): string => Buffer.from(sha256(text).toString('hex')).toString('base64')

const XADES = 'http://uri.etsi.org/01903/v1.3.2#'
const DS = 'http://www.w3.org/2000/09/xmldsig#'
const SHA256_URI = 'http://www.w3.org/2001/04/xmlenc#sha256'

export interface SignedProps {
  signingTime: string
  certificateHash: string
  issuer: string
  serial: string
}

/**
 * The signed properties, twice: as they sit in the document (namespaces come
 * from the elements around them) and as they are hashed (each namespace
 * written where it is first used). Same text, same spaces.
 */
export function signedProperties(p: SignedProps, forHash: boolean): string {
  const ds = forHash ? ` xmlns:ds="${DS}"` : ''
  const pad = (n: number) => ' '.repeat(n)
  return [
    `<xades:SignedProperties${forHash ? ` xmlns:xades="${XADES}"` : ''} Id="xadesSignedProperties">`,
    `${pad(36)}<xades:SignedSignatureProperties>`,
    `${pad(40)}<xades:SigningTime>${p.signingTime}</xades:SigningTime>`,
    `${pad(40)}<xades:SigningCertificate>`,
    `${pad(44)}<xades:Cert>`,
    `${pad(48)}<xades:CertDigest>`,
    `${pad(52)}<ds:DigestMethod${ds} Algorithm="${SHA256_URI}"/>`,
    `${pad(52)}<ds:DigestValue${ds}>${p.certificateHash}</ds:DigestValue>`,
    `${pad(48)}</xades:CertDigest>`,
    `${pad(48)}<xades:IssuerSerial>`,
    `${pad(52)}<ds:X509IssuerName${ds}>${p.issuer}</ds:X509IssuerName>`,
    `${pad(52)}<ds:X509SerialNumber${ds}>${p.serial}</ds:X509SerialNumber>`,
    `${pad(48)}</xades:IssuerSerial>`,
    `${pad(44)}</xades:Cert>`,
    `${pad(40)}</xades:SigningCertificate>`,
    `${pad(36)}</xades:SignedSignatureProperties>`,
    `${pad(32)}</xades:SignedProperties>`
  ].join('\n')
}

function signatureBlock(v: { invoiceHash: string; propsHash: string; signature: string; certificate: string; props: string }): string {
  return `<ext:UBLExtensions>
    <ext:UBLExtension>
        <ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:enveloped:xades</ext:ExtensionURI>
        <ext:ExtensionContent>
            <sig:UBLDocumentSignatures xmlns:sig="urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2" xmlns:sac="urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2" xmlns:sbc="urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2">
                <sac:SignatureInformation>
                    <cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID>
                    <sbc:ReferencedSignatureID>urn:oasis:names:specification:ubl:signature:Invoice</sbc:ReferencedSignatureID>
                    <ds:Signature xmlns:ds="${DS}" Id="signature">
                        <ds:SignedInfo>
                            <ds:CanonicalizationMethod Algorithm="http://www.w3.org/2006/12/xml-c14n11"/>
                            <ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"/>
                            <ds:Reference Id="invoiceSignedData" URI="">
                                <ds:Transforms>
                                    <ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">
                                        <ds:XPath>not(//ancestor-or-self::ext:UBLExtensions)</ds:XPath>
                                    </ds:Transform>
                                    <ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">
                                        <ds:XPath>not(//ancestor-or-self::cac:Signature)</ds:XPath>
                                    </ds:Transform>
                                    <ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">
                                        <ds:XPath>not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])</ds:XPath>
                                    </ds:Transform>
                                    <ds:Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"/>
                                </ds:Transforms>
                                <ds:DigestMethod Algorithm="${SHA256_URI}"/>
                                <ds:DigestValue>${v.invoiceHash}</ds:DigestValue>
                            </ds:Reference>
                            <ds:Reference Type="http://www.w3.org/2000/09/xmldsig#SignatureProperties" URI="#xadesSignedProperties">
                                <ds:DigestMethod Algorithm="${SHA256_URI}"/>
                                <ds:DigestValue>${v.propsHash}</ds:DigestValue>
                            </ds:Reference>
                        </ds:SignedInfo>
                        <ds:SignatureValue>${v.signature}</ds:SignatureValue>
                        <ds:KeyInfo>
                            <ds:X509Data>
                                <ds:X509Certificate>${v.certificate}</ds:X509Certificate>
                            </ds:X509Data>
                        </ds:KeyInfo>
                        <ds:Object>
                            <xades:QualifyingProperties xmlns:xades="${XADES}" Target="signature">
                                ${v.props}
                            </xades:QualifyingProperties>
                        </ds:Object>
                    </ds:Signature>
                </sac:SignatureInformation>
            </sig:UBLDocumentSignatures>
        </ext:ExtensionContent>
    </ext:UBLExtension>
</ext:UBLExtensions>`
}

const QR_REFERENCE = (qr: string) => `<cac:AdditionalDocumentReference>
        <cbc:ID>QR</cbc:ID>
        <cac:Attachment>
            <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${qr}</cbc:EmbeddedDocumentBinaryObject>
        </cac:Attachment>
    </cac:AdditionalDocumentReference>`

const SIGNATURE_REFERENCE = `<cac:Signature>
        <cbc:ID>urn:oasis:names:specification:ubl:signature:Invoice</cbc:ID>
        <cbc:SignatureMethod>urn:oasis:names:specification:ubl:dsig:enveloped:xades</cbc:SignatureMethod>
    </cac:Signature>`

/** every top-level part starts on its own line, four spaces in */
const GAP = '\n    '

/**
 * The text the invoice hash is taken of: the document in canonical form
 * without the signature block, cac:Signature and the QR reference. The white
 * space that stood around the removed parts stays, as canonicalization keeps it.
 */
export function hashedText(parts: DocParts): string {
  return `${parts.head}${parts.before.map((x) => GAP + x).join('')}${GAP}${GAP}${parts.after.map((x) => GAP + x).join('')}\n</Invoice>`
}

/** tag, length, value: the QR code's fields in order from tag 1 */
export function tlv(values: (string | Uint8Array)[]): Buffer {
  return Buffer.concat(
    values.map((v, i) => {
      const bytes = typeof v === 'string' ? Buffer.from(v, 'utf8') : Buffer.from(v)
      if (bytes.length > 255) throw new Error(`QR field ${i + 1} is too long`)
      return Buffer.concat([Buffer.from([i + 1, bytes.length]), bytes])
    })
  )
}

/** the QR code of an invoice that has no stamp (phase 1): the first five fields */
export const basicQr = (q: DocParts['qr']): string => tlv([q.seller, q.vatNumber, q.timestamp, q.total, q.vat]).toString('base64')

export interface SignedDoc {
  /** the whole document, ready to send: UTF-8 XML */
  xml: string
  /** base64 SHA-256 of the canonical document: what the next document points back to */
  hash: string
  /** base64 of the QR code's fields */
  qr: string
}

/** "2026-11-14T09:30:00" in UTC, as XAdES writes the signing time */
const stamp = (d: Date): string => d.toISOString().slice(0, 19)

export function signDocument(parts: DocParts, certificate: CertificateInfo, privateHex: string, signedAt: Date): SignedDoc {
  const digest = sha256(hashedText(parts))
  const hash = digest.toString('base64')
  // ZATCA's stamp is the signature of the invoice hash itself (standard §2.3.4), not of ds:SignedInfo
  const signature = signSha256(digest, privateHex).toString('base64')
  const qr = tlv([parts.qr.seller, parts.qr.vatNumber, parts.qr.timestamp, parts.qr.total, parts.qr.vat, hash, signature, certificate.publicKeyInfo, certificate.signature]).toString('base64')

  const props: SignedProps = { signingTime: stamp(signedAt), certificateHash: hexHash(certificate.base64), issuer: certificate.issuer, serial: certificate.serial }
  const block = signatureBlock({ invoiceHash: hash, propsHash: hexHash(signedProperties(props, true)), signature, certificate: certificate.base64, props: signedProperties(props, false) })

  const body = [...parts.before, QR_REFERENCE(qr), SIGNATURE_REFERENCE, ...parts.after].map((x) => GAP + x).join('')
  return { xml: `<?xml version="1.0" encoding="UTF-8"?>\n${parts.head}${block}${body}\n</Invoice>`, hash, qr }
}

/** reads a QR code's fields back: tests, and showing what a code holds */
export function readTlv(base64: string): Buffer[] {
  const b = Buffer.from(base64, 'base64')
  const out: Buffer[] = []
  for (let p = 0; p + 2 <= b.length; ) {
    const len = b[p + 1]
    out[b[p] - 1] = b.subarray(p + 2, p + 2 + len)
    p += 2 + len
  }
  return out
}
