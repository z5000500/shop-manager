import type { ZatcaEnv } from './csr'

/**
 * The Fatoora platform's e-invoicing API (version V2): asking for the
 * device's certificates, the compliance checks, and reporting documents.
 * Nothing here knows about the shop's database; the caller passes what to send.
 */

export const BASE_URL: Record<ZatcaEnv, string> = {
  sandbox: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal',
  simulation: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation',
  production: 'https://gw-fatoora.zatca.gov.sa/e-invoicing/core'
}

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; text: () => Promise<string> }>

/** the certificate as the API hands it over, with the secret that goes with it */
export interface Credentials {
  /** binarySecurityToken: base64 of the certificate's base64 text */
  token: string
  secret: string
}

export interface IssuedCsid extends Credentials {
  requestId: string
}

export interface ZatcaMessage {
  code: string
  message: string
  category?: string
}

export interface SubmitResult {
  /** what happened to the document */
  outcome: 'accepted' | 'accepted-with-warnings' | 'rejected' | 'already-reported'
  /** the HTTP status, kept for the record */
  http: number
  /** REPORTED / NOT_REPORTED, as the platform says */
  status: string
  warnings: ZatcaMessage[]
  errors: ZatcaMessage[]
}

/** the platform could not be reached, or answered with something that is not a decision about the document */
export class ZatcaApiError extends Error {
  constructor(
    readonly kind: 'network' | 'auth' | 'otp' | 'server' | 'refused',
    message: string,
    readonly http = 0,
    readonly body = ''
  ) {
    super(message)
  }
}

interface Raw {
  status: number
  json: Record<string, unknown> | null
  text: string
}

export class ZatcaClient {
  constructor(
    private readonly env: ZatcaEnv,
    private readonly fetch: Fetch,
    private readonly language: 'ar' | 'en' = 'en',
    private readonly timeoutMs = 45_000
  ) {}

  private async post(path: string, body: unknown, headers: Record<string, string>): Promise<Raw> {
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), this.timeoutMs)
    try {
      const res = await this.fetch(`${BASE_URL[this.env]}${path}`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'Accept-Version': 'V2', 'Accept-Language': this.language, ...headers },
        body: JSON.stringify(body),
        signal: stop.signal
      })
      const text = await res.text()
      let json: Record<string, unknown> | null = null
      try {
        const parsed: unknown = JSON.parse(text)
        if (parsed && typeof parsed === 'object') json = parsed as Record<string, unknown>
      } catch {
        // not JSON: a gateway page; kept as text
      }
      return { status: res.status, json, text }
    } catch (e) {
      throw new ZatcaApiError('network', (e as Error).name === 'AbortError' ? 'The Fatoora platform did not answer in time' : `The Fatoora platform could not be reached: ${(e as Error).message}`)
    } finally {
      clearTimeout(timer)
    }
  }

  private static basic(c: Credentials): Record<string, string> {
    return { Authorization: `Basic ${Buffer.from(`${c.token}:${c.secret}`).toString('base64')}` }
  }

  /** what the platform wrote when it refused, in one line */
  private static reason(r: Raw): string {
    const j = r.json
    const errors = (j?.['errors'] ?? j?.['validationResults']) as unknown
    if (Array.isArray(errors) && errors.length) return errors.map((e) => (typeof e === 'string' ? e : `${(e as ZatcaMessage).code ?? ''} ${(e as ZatcaMessage).message ?? ''}`.trim())).join(' · ')
    const message = j?.['message'] ?? j?.['dispositionMessage'] ?? j?.['error']
    return typeof message === 'string' && message ? message : r.text.slice(0, 300)
  }

  private static csid(r: Raw, what: string): IssuedCsid {
    const token = r.json?.['binarySecurityToken']
    const secret = r.json?.['secret']
    const requestId = r.json?.['requestID']
    if (r.status === 200 && typeof token === 'string' && typeof secret === 'string' && token && secret) return { token, secret, requestId: String(requestId ?? '') }
    const reason = ZatcaClient.reason(r)
    if (r.status === 401) throw new ZatcaApiError('auth', `The Fatoora platform did not accept the device's credentials: ${reason}`, r.status, r.text)
    if (r.status >= 500) throw new ZatcaApiError('server', `The Fatoora platform has a problem right now (${r.status}): ${reason}`, r.status, r.text)
    if (/otp/i.test(reason)) throw new ZatcaApiError('otp', `The one-time code was not accepted: ${reason}`, r.status, r.text)
    throw new ZatcaApiError('refused', `${what} was refused (${r.status}): ${reason}`, r.status, r.text)
  }

  /** step 1 of onboarding: the compliance certificate, for a one-time code from the Fatoora portal */
  async complianceCsid(csrPem: string, otp: string): Promise<IssuedCsid> {
    return ZatcaClient.csid(await this.post('/compliance', { csr: Buffer.from(csrPem).toString('base64') }, { OTP: otp }), 'The certificate request')
  }

  /** step 3: the production certificate, once the compliance checks passed */
  async productionCsid(compliance: Credentials, complianceRequestId: string): Promise<IssuedCsid> {
    return ZatcaClient.csid(await this.post('/production/csids', { compliance_request_id: complianceRequestId }, ZatcaClient.basic(compliance)), 'The production certificate')
  }

  private static messages(list: unknown): ZatcaMessage[] {
    if (!Array.isArray(list)) return []
    return list.map((m) => ({ code: String((m as ZatcaMessage).code ?? ''), message: String((m as ZatcaMessage).message ?? ''), category: (m as ZatcaMessage).category }))
  }

  private static decision(r: Raw): SubmitResult {
    const v = (r.json?.['validationResults'] ?? {}) as Record<string, unknown>
    const warnings = ZatcaClient.messages(v['warningMessages'])
    const errors = ZatcaClient.messages(v['errorMessages'])
    const status = String(r.json?.['reportingStatus'] ?? r.json?.['clearanceStatus'] ?? '')
    if (r.status === 200 || r.status === 202) {
      if (errors.length || /^NOT_/.test(status)) return { outcome: 'rejected', http: r.status, status, warnings, errors }
      return { outcome: r.status === 202 || warnings.length ? 'accepted-with-warnings' : 'accepted', http: r.status, status, warnings, errors }
    }
    if (r.status === 409) return { outcome: 'already-reported', http: r.status, status, warnings, errors }
    if (r.status === 400 && r.json && (errors.length || 'validationResults' in r.json)) return { outcome: 'rejected', http: r.status, status, warnings, errors }
    const reason = ZatcaClient.reason(r)
    if (r.status === 401 || r.status === 403) throw new ZatcaApiError('auth', `The Fatoora platform did not accept the device's certificate: ${reason}`, r.status, r.text)
    if (r.status >= 500 || r.status === 429) throw new ZatcaApiError('server', `The Fatoora platform has a problem right now (${r.status}): ${reason}`, r.status, r.text)
    throw new ZatcaApiError('refused', `The platform refused the request (${r.status}): ${reason}`, r.status, r.text)
  }

  private static document(doc: { hash: string; uuid: string; xml: string }) {
    return { invoiceHash: doc.hash, uuid: doc.uuid, invoice: Buffer.from(doc.xml, 'utf8').toString('base64') }
  }

  /** step 2: a sample document checked against every rule, with the compliance certificate */
  async checkCompliance(compliance: Credentials, doc: { hash: string; uuid: string; xml: string }): Promise<SubmitResult> {
    return ZatcaClient.decision(await this.post('/compliance/invoices', ZatcaClient.document(doc), ZatcaClient.basic(compliance)))
  }

  /** reports a simplified invoice or its note; ZATCA wants it within 24 hours of issuing */
  async report(production: Credentials, doc: { hash: string; uuid: string; xml: string }): Promise<SubmitResult> {
    return ZatcaClient.decision(await this.post('/invoices/reporting/single', ZatcaClient.document(doc), { ...ZatcaClient.basic(production), 'Clearance-Status': '0' }))
  }
}
