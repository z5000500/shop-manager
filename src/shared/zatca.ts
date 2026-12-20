/**
 * What the screens and the main process share about the link with ZATCA's
 * Fatoora platform (e-invoicing, integration phase): the shop's tax address
 * and device details, what is still missing before connecting, and the state
 * of the link.
 */

/** sandbox: ZATCA's open developer test, no account; simulation: the taxpayer's own test; production: the real link */
export type ZatcaEnv = 'sandbox' | 'simulation' | 'production'

/** which register the seller's other number comes from (BR-KSA-08) */
export const SELLER_ID_SCHEMES = ['CRN', 'MOM', 'MLS', '700', 'SAG', 'OTH'] as const
export type SellerIdScheme = (typeof SELLER_ID_SCHEMES)[number]

/** how a 0% item is reported; ZATCA wants the reason from its own list */
export interface ZeroRate {
  id: 'Z' | 'E' | 'O'
  reasonCode: string
  reason: string
}

/** ZATCA's reasons for a 0% rate that a shop may need (XML Implementation Standard, VAT exemption codes) */
export const ZERO_RATE_REASONS: { id: ZeroRate['id']; code: string; ar: string; en: string }[] = [
  { id: 'Z', code: 'VATEX-SA-35', ar: 'أدوية ومعدات طبية (نسبة صفرية)', en: 'Medicines and medical equipment' },
  { id: 'Z', code: 'VATEX-SA-36', ar: 'معادن مؤهلة (نسبة صفرية)', en: 'Qualifying metals' },
  { id: 'Z', code: 'VATEX-SA-32', ar: 'تصدير سلع (نسبة صفرية)', en: 'Export of goods' },
  { id: 'Z', code: 'VATEX-SA-EDU', ar: 'تعليم أهلي للمواطنين (نسبة صفرية)', en: 'Private education to citizen' },
  { id: 'Z', code: 'VATEX-SA-HEA', ar: 'رعاية صحية أهلية للمواطنين (نسبة صفرية)', en: 'Private healthcare to citizen' },
  { id: 'E', code: 'VATEX-SA-29', ar: 'خدمات مالية (معفاة)', en: 'Financial services mentioned in Article 29 of the VAT Regulations' },
  { id: 'E', code: 'VATEX-SA-30', ar: 'عقار سكني (معفى)', en: 'Real estate transactions mentioned in Article 30 of the VAT Regulations' },
  { id: 'O', code: 'VATEX-SA-OOS', ar: 'خارج نطاق الضريبة', en: 'Not subject to VAT' }
]

/** saved as the setting «zatca»: what an e-invoice and the device's certificate need beyond the shop card */
export interface ZatcaProfile {
  idScheme: SellerIdScheme
  /** the number in that register; empty = the commercial registration number on the shop card */
  idNumber: string
  street: string
  /** 4 digits */
  building: string
  district: string
  city: string
  /** 5 digits */
  postalCode: string
  /** the national address's secondary number, 4 digits; optional */
  additionalNumber: string
  /** the branch as ZATCA knows it; for a member of a VAT group, its 10-digit TIN */
  branchName: string
  /** what the business does, e.g. «تموينات» */
  industry: string
  /** the branch's short national address (e.g. RRRD2929), or its address in words */
  location: string
  zeroRate: ZeroRate
}

export const EMPTY_PROFILE: ZatcaProfile = {
  idScheme: 'CRN',
  idNumber: '',
  street: '',
  building: '',
  district: '',
  city: '',
  postalCode: '',
  additionalNumber: '',
  branchName: '',
  industry: '',
  location: '',
  zeroRate: { id: 'Z', reasonCode: 'VATEX-SA-35', reason: 'Medicines and medical equipment' }
}

/** fills what an older or partial saved profile lacks */
export function profileOf(saved: unknown): ZatcaProfile {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<ZatcaProfile>
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  const zero = (s.zeroRate && typeof s.zeroRate === 'object' ? s.zeroRate : {}) as Partial<ZeroRate>
  const known = ZERO_RATE_REASONS.find((r) => r.code === zero.reasonCode)
  return {
    idScheme: SELLER_ID_SCHEMES.includes(s.idScheme as SellerIdScheme) ? (s.idScheme as SellerIdScheme) : 'CRN',
    idNumber: text(s.idNumber),
    street: text(s.street),
    building: text(s.building),
    district: text(s.district),
    city: text(s.city),
    postalCode: text(s.postalCode),
    additionalNumber: text(s.additionalNumber),
    branchName: text(s.branchName),
    industry: text(s.industry),
    location: text(s.location),
    zeroRate: known ? { id: known.id, reasonCode: known.code, reason: text(zero.reason) || known.en } : EMPTY_PROFILE.zeroRate
  }
}

export const isVatNumber = (v: string): boolean => /^3\d{13}3$/.test(v)

/** what is still missing or wrong before the shop can connect; empty when ready */
export const ZATCA_PROBLEMS = ['name', 'vat', 'id', 'street', 'building', 'district', 'city', 'postal', 'additional', 'branch', 'industry', 'location'] as const
export type ZatcaProblem = (typeof ZATCA_PROBLEMS)[number]

export function profileProblems(card: { name: { ar: string }; vatNumber: string; crNumber?: string | null }, p: ZatcaProfile): ZatcaProblem[] {
  const out: ZatcaProblem[] = []
  const id = (p.idNumber || card.crNumber || '').trim()
  if (!card.name.ar.trim()) out.push('name')
  if (!isVatNumber(card.vatNumber.trim())) out.push('vat')
  if (!/^[A-Za-z0-9]{1,30}$/.test(id)) out.push('id')
  if (!p.street.trim()) out.push('street')
  if (!/^\d{4}$/.test(p.building.trim())) out.push('building')
  if (!p.district.trim()) out.push('district')
  if (!p.city.trim()) out.push('city')
  if (!/^\d{5}$/.test(p.postalCode.trim())) out.push('postal')
  if (p.additionalNumber.trim() && !/^\d{4}$/.test(p.additionalNumber.trim())) out.push('additional')
  // a member of a VAT group (11th digit 1) names its branch by its 10-digit TIN
  const group = card.vatNumber.trim()[10] === '1'
  if (!p.branchName.trim() || (group && !/^\d{10}$/.test(p.branchName.trim()))) out.push('branch')
  if (!p.industry.trim()) out.push('industry')
  if (!p.location.trim()) out.push('location')
  return out
}

export type ZatcaDocStatus = 'pending' | 'reported' | 'warning' | 'rejected'

export interface ZatcaMessage {
  level: 'warning' | 'error'
  code: string
  message: string
}

/** one stamped document and what the platform said about it */
export interface ZatcaDocRow {
  uuid: string
  kind: 'invoice' | 'credit-note'
  docId: string
  number: string
  issuedAt: string
  status: ZatcaDocStatus
  attempts: number
  lastTryAt: string | null
  reportedAt: string | null
  messages: ZatcaMessage[]
  /** why the last try could not reach a decision (no internet, the platform is down) */
  problem: string | null
}

export interface ZatcaDeviceInfo {
  env: ZatcaEnv
  serial: string
  commonName: string
  connectedAt: string
  /** when the certificate ends; the shop reconnects before that */
  notAfter: string
}

export interface ZatcaState {
  profile: ZatcaProfile
  problems: ZatcaProblem[]
  /** null while the shop is not connected */
  device: ZatcaDeviceInfo | null
  /** the shop's data says it is connected, but this computer does not hold the stamping key (data restored from another computer) */
  keyMissing: boolean
  counts: { pending: number; reported: number; warning: number; rejected: number; unstamped: number }
  /** when the oldest document still waiting was issued: ZATCA wants it within 24 hours */
  oldestPendingAt: string | null
  lastSentAt: string | null
  /** the last time sending failed, and why */
  lastError: { at: string; kind: 'network' | 'auth' | 'server' | 'refused' | 'stamp'; message: string } | null
  /** the owner has a password: ZATCA does not allow a solution anyone can open */
  ownerHasPassword: boolean
}

/** hours a simplified invoice may wait before it is reported */
export const REPORT_WITHIN_HOURS = 24
