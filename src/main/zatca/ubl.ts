/**
 * A tax document as ZATCA's XML Implementation Standard wants it (UBL 2.1):
 * a simplified tax invoice, or the credit / debit note of one.
 *
 * The text written here is already in canonical form (C14N 1.1): attributes
 * in order, no short empty tags, the same escaping. So the invoice hash is
 * simply SHA-256 of this text with the three parts the standard leaves out
 * (the signature block, cac:Signature and the QR reference), and nothing has
 * to be parsed or re-written to compute it (src/main/zatca/sign.ts).
 *
 * Amounts are whole halalas, quantities whole thousandths, rates basis points.
 */

export type DocType = 'invoice' | 'credit' | 'debit'

/** UN/CEFACT 1001 document type codes */
const TYPE_CODE: Record<DocType, string> = { invoice: '388', credit: '381', debit: '383' }

/** "02" = simplified; the five flags after it: third party, nominal, export, summary, self-billed */
const SIMPLIFIED = '0200000'

export type SellerIdScheme = 'CRN' | 'MOM' | 'MLS' | '700' | 'SAG' | 'OTH'

export interface ZatcaSeller {
  /** the taxpayer's name as registered for VAT */
  name: string
  vatNumber: string
  idScheme: SellerIdScheme
  idNumber: string
  street: string
  /** 4 digits */
  building: string
  district: string
  city: string
  /** 5 digits */
  postalCode: string
  /** the secondary number of the national address, 4 digits; optional */
  additionalNumber?: string
}

export interface ZatcaBuyer {
  name?: string
  vatNumber?: string
}

/** how a VAT rate is reported: S for a positive rate; a 0% rate needs ZATCA's reason */
export interface TaxCategory {
  id: 'S' | 'Z' | 'E' | 'O'
  reasonCode?: string
  reason?: string
}

export interface ZatcaLine {
  name: string
  qty: number
  /** UN/ECE Recommendation 20 unit code */
  unitCode: string
  rate: number
  /** before VAT (BT-131) */
  net: number
  /** VAT of the line (KSA-11); net + tax is the line amount with VAT (KSA-12) */
  tax: number
}

/** VAT breakdown of the document for one rate (BG-23) */
export interface ZatcaSubtotal {
  rate: number
  taxable: number
  tax: number
  /** document-level discount of this rate, before VAT; 0 when none */
  allowance: number
}

export interface ZatcaDoc {
  type: DocType
  number: string
  uuid: string
  /** "YYYY-MM-DD" and "HH:MM:SS", the shop's local time */
  issueDate: string
  issueTime: string
  /** the invoice counter: never reset, never reused */
  icv: number
  /** hash of the document issued before this one */
  pih: string
  seller: ZatcaSeller
  buyer?: ZatcaBuyer
  lines: ZatcaLine[]
  subtotals: ZatcaSubtotal[]
  /** what the customer pays or gets back, VAT included */
  payable: number
  /** UN/ECE 4461 payment means codes */
  paymentMeans: string[]
  /** credit and debit notes: the invoice they belong to, and why */
  reference?: string
  reason?: string
  zeroRate: TaxCategory
}

/** the hash a device's first document points back to: base64 of the hex SHA-256 of "0" (standard §2.3.3) */
export const FIRST_PIH = 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ=='

export const PAYMENT_CODE = { cash: '10', credit: '30', transfer: '42', mada: '48' } as const

/* ------------------------------ writing XML ------------------------------ */

interface Xml {
  name: string
  attrs: [string, string][]
  text?: string
  kids: Xml[]
}
type Kid = Xml | null | undefined | false

/** characters XML 1.0 cannot carry are dropped; line breaks and tabs become spaces */
// eslint-disable-next-line no-control-regex
const clean = (s: string): string => s.replace(/[\u0000-\u001f\u007f￾￿]/g, ' ').replace(/\s+/g, ' ').trim()
const escText = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escAttr = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

const el = (name: string, attrs: Record<string, string> | null, ...kids: Kid[]): Xml => ({
  name,
  attrs: Object.entries(attrs ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  kids: kids.filter((k): k is Xml => !!k)
})
const text = (name: string, value: string, attrs: Record<string, string> | null = null): Xml => ({ ...el(name, attrs), text: clean(value) })

function write(node: Xml, depth: number): string {
  const open = `<${node.name}${node.attrs.map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('')}>`
  if (node.text !== undefined) return `${open}${escText(node.text)}</${node.name}>`
  if (!node.kids.length) return `${open}</${node.name}>`
  const pad = `\n${'    '.repeat(depth)}`
  return `${open}${node.kids.map((k) => `${pad}    ${write(k, depth + 1)}`).join('')}${pad}</${node.name}>`
}

/* ------------------------------ numbers ------------------------------ */

export const money = (halalas: number): string => (halalas / 100).toFixed(2)
const amount = (name: string, halalas: number): Xml => text(name, money(halalas), { currencyID: 'SAR' })
const percent = (rate: number): string => (rate / 100).toFixed(2)
const quantity = (milli: number): string => String(milli / 1000)

/** price before VAT of one unit, with enough decimals that quantity × price gives the line amount back */
function unitPrice(net: number, qty: number): string {
  const s = ((net * 10) / qty).toFixed(6).replace(/0+$/, '')
  const [whole, frac = ''] = s.split('.')
  return `${whole}.${frac.padEnd(2, '0')}`
}

/* ------------------------------ the parts ------------------------------ */

const categoryOf = (rate: number, zero: TaxCategory): TaxCategory => (rate > 0 ? { id: 'S' } : zero)

const taxScheme = (coded: boolean): Xml => el('cac:TaxScheme', null, text('cbc:ID', 'VAT', coded ? { schemeAgencyID: '6', schemeID: 'UN/ECE 5153' } : null))

/** the VAT category of a document-level amount; the reason is given only in the VAT breakdown */
function taxCategory(rate: number, zero: TaxCategory, withReason: boolean): Xml {
  const c = categoryOf(rate, zero)
  return el(
    'cac:TaxCategory',
    null,
    text('cbc:ID', c.id, { schemeAgencyID: '6', schemeID: 'UN/ECE 5305' }),
    text('cbc:Percent', percent(rate)),
    withReason && c.id !== 'S' && c.reasonCode ? text('cbc:TaxExemptionReasonCode', c.reasonCode) : null,
    withReason && c.id !== 'S' && c.reason ? text('cbc:TaxExemptionReason', c.reason) : null,
    taxScheme(true)
  )
}

function supplier(s: ZatcaSeller): Xml {
  return el(
    'cac:AccountingSupplierParty',
    null,
    el(
      'cac:Party',
      null,
      el('cac:PartyIdentification', null, text('cbc:ID', s.idNumber, { schemeID: s.idScheme })),
      el(
        'cac:PostalAddress',
        null,
        text('cbc:StreetName', s.street),
        text('cbc:BuildingNumber', s.building),
        s.additionalNumber ? text('cbc:PlotIdentification', s.additionalNumber) : null,
        text('cbc:CitySubdivisionName', s.district),
        text('cbc:CityName', s.city),
        text('cbc:PostalZone', s.postalCode),
        el('cac:Country', null, text('cbc:IdentificationCode', 'SA'))
      ),
      el('cac:PartyTaxScheme', null, text('cbc:CompanyID', s.vatNumber), el('cac:TaxScheme', null, text('cbc:ID', 'VAT'))),
      el('cac:PartyLegalEntity', null, text('cbc:RegistrationName', s.name))
    )
  )
}

/** a simplified invoice may name its buyer; a VAT number is written only when it has ZATCA's shape */
function customer(b: ZatcaBuyer | undefined): Xml {
  const name = b?.name ? clean(b.name) : ''
  const vat = b?.vatNumber && /^3\d{13}3$/.test(b.vatNumber) ? b.vatNumber : ''
  if (!name) return el('cac:AccountingCustomerParty', null)
  return el(
    'cac:AccountingCustomerParty',
    null,
    el(
      'cac:Party',
      null,
      vat ? el('cac:PartyTaxScheme', null, text('cbc:CompanyID', vat), el('cac:TaxScheme', null, text('cbc:ID', 'VAT'))) : null,
      el('cac:PartyLegalEntity', null, text('cbc:RegistrationName', name))
    )
  )
}

function line(l: ZatcaLine, index: number, zero: TaxCategory): Xml {
  return el(
    'cac:InvoiceLine',
    null,
    text('cbc:ID', String(index + 1)),
    text('cbc:InvoicedQuantity', quantity(l.qty), { unitCode: l.unitCode }),
    amount('cbc:LineExtensionAmount', l.net),
    el('cac:TaxTotal', null, amount('cbc:TaxAmount', l.tax), amount('cbc:RoundingAmount', l.net + l.tax)),
    el(
      'cac:Item',
      null,
      text('cbc:Name', l.name || '-'),
      el('cac:ClassifiedTaxCategory', null, text('cbc:ID', categoryOf(l.rate, zero).id), text('cbc:Percent', percent(l.rate)), taxScheme(false))
    ),
    el('cac:Price', null, text('cbc:PriceAmount', unitPrice(l.net, l.qty), { currencyID: 'SAR' }))
  )
}

export interface DocParts {
  /** the root's opening tag */
  head: string
  /** the parts before the QR reference, in order */
  before: string[]
  /** the parts after cac:Signature, in order */
  after: string[]
  /** what the QR code repeats from the document */
  qr: { seller: string; vatNumber: string; timestamp: string; total: string; vat: string }
}

const HEAD =
  '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">'

/** every part of the document except the three the signer adds (signature block, QR, cac:Signature) */
export function buildParts(doc: ZatcaDoc): DocParts {
  if (!doc.lines.length) throw new Error('A tax document needs at least one line')
  const isNote = doc.type !== 'invoice'
  if (isNote && (!doc.reference || !doc.reason?.trim())) throw new Error('A credit or debit note names its invoice and its reason')

  const lineTotal = doc.lines.reduce((s, l) => s + l.net, 0)
  const allowances = doc.subtotals.reduce((s, t) => s + t.allowance, 0)
  const taxExclusive = lineTotal - allowances
  const vat = doc.subtotals.reduce((s, t) => s + t.tax, 0)
  const taxInclusive = taxExclusive + vat
  const rounding = doc.payable - taxInclusive
  if (taxExclusive !== doc.subtotals.reduce((s, t) => s + t.taxable, 0)) throw new Error('The VAT breakdown does not add up to the lines')

  const means = (doc.paymentMeans.length ? doc.paymentMeans : [PAYMENT_CODE.cash]).map((code) =>
    el('cac:PaymentMeans', null, text('cbc:PaymentMeansCode', code), isNote ? text('cbc:InstructionNote', doc.reason!) : null)
  )

  const before: Xml[] = [
    text('cbc:ProfileID', 'reporting:1.0'),
    text('cbc:ID', doc.number),
    text('cbc:UUID', doc.uuid),
    text('cbc:IssueDate', doc.issueDate),
    text('cbc:IssueTime', doc.issueTime),
    text('cbc:InvoiceTypeCode', TYPE_CODE[doc.type], { name: SIMPLIFIED }),
    text('cbc:DocumentCurrencyCode', 'SAR'),
    text('cbc:TaxCurrencyCode', 'SAR'),
    ...(isNote ? [el('cac:BillingReference', null, el('cac:InvoiceDocumentReference', null, text('cbc:ID', doc.reference!)))] : []),
    el('cac:AdditionalDocumentReference', null, text('cbc:ID', 'ICV'), text('cbc:UUID', String(doc.icv))),
    el('cac:AdditionalDocumentReference', null, text('cbc:ID', 'PIH'), el('cac:Attachment', null, text('cbc:EmbeddedDocumentBinaryObject', doc.pih, { mimeCode: 'text/plain' })))
  ]

  const after: Xml[] = [
    supplier(doc.seller),
    customer(doc.buyer),
    ...means,
    ...doc.subtotals
      .filter((t) => t.allowance > 0)
      .map((t) => el('cac:AllowanceCharge', null, text('cbc:ChargeIndicator', 'false'), text('cbc:AllowanceChargeReason', 'discount'), amount('cbc:Amount', t.allowance), taxCategory(t.rate, doc.zeroRate, false))),
    // the VAT total in the accounting currency (BT-111), then the breakdown (BG-23)
    el('cac:TaxTotal', null, amount('cbc:TaxAmount', vat)),
    el(
      'cac:TaxTotal',
      null,
      amount('cbc:TaxAmount', vat),
      ...doc.subtotals.map((t) => el('cac:TaxSubtotal', null, amount('cbc:TaxableAmount', t.taxable), amount('cbc:TaxAmount', t.tax), taxCategory(t.rate, doc.zeroRate, true)))
    ),
    el(
      'cac:LegalMonetaryTotal',
      null,
      amount('cbc:LineExtensionAmount', lineTotal),
      amount('cbc:TaxExclusiveAmount', taxExclusive),
      amount('cbc:TaxInclusiveAmount', taxInclusive),
      amount('cbc:AllowanceTotalAmount', allowances),
      amount('cbc:PrepaidAmount', 0),
      rounding !== 0 ? amount('cbc:PayableRoundingAmount', rounding) : null,
      amount('cbc:PayableAmount', doc.payable)
    ),
    ...doc.lines.map((l, i) => line(l, i, doc.zeroRate))
  ]

  return {
    head: HEAD,
    before: before.map((x) => write(x, 1)),
    after: after.map((x) => write(x, 1)),
    qr: { seller: clean(doc.seller.name), vatNumber: doc.seller.vatNumber, timestamp: `${doc.issueDate}T${doc.issueTime}`, total: money(taxInclusive), vat: money(vat) }
  }
}
