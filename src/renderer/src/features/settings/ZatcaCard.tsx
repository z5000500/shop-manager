import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, CircleAlert, FileArchive, Link2, Send, Unplug } from 'lucide-react'
import { EMPTY_PROFILE, profileProblems, REPORT_WITHIN_HOURS, SELLER_ID_SCHEMES, ZERO_RATE_REASONS, type ZatcaDocRow, type ZatcaDocStatus, type ZatcaEnv, type ZatcaProblem, type ZatcaProfile, type ZatcaState } from '../../../../shared/zatca'
import { cn } from '@/lib/cn'
import { normalizeArabic } from '@/lib/arabic'
import { call, errorText } from '@/lib/bridge'
import { fmtShortDate, fmtTime } from '@/lib/format'
import { useI18n } from '@/lib/i18n'
import { defineMessages, useMessages } from '@/lib/i18n/messages'
import { useSettings } from '@/store/settings'
import { useShop } from '@/store/shop'
import { useZatca } from '@/store/zatca'
import { Badge, type Tone } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, TextInput, inputClass } from '@/components/ui/Input'
import { Segmented } from '@/components/ui/Segmented'
import { toast } from '@/components/ui/Toast'

const ZM = defineMessages({
  title: ['الربط مع منصة فاتورة (زاتكا)', 'Link with the Fatoora platform (ZATCA)'],
  intro: [
    'بعد الربط يختم البرنامج كل فاتورة مبسطة وكل إشعار دائن بختم إلكتروني، ويحفظ ملفها XML، ويرسلها إلى منصة «فاتورة» خلال 24 ساعة، كما تشترط هيئة الزكاة والضريبة والجمارك في مرحلة الربط والتكامل. البيع لا يتوقف إن انقطع الإنترنت: الفواتير تنتظر ثم تُرسل وحدها.',
    'Once linked, the program stamps every simplified invoice and credit note, keeps its XML file, and reports it to the Fatoora platform within 24 hours, as ZATCA requires in the integration phase. Selling never stops when the internet is down: invoices wait, then go by themselves.'
  ],
  notLinked: ['غير مربوط', 'Not linked'],
  need: ['قبل الربط', 'Before linking'],
  needProfile: ['البيانات الضريبية مكتملة', 'The tax details are complete'],
  needProfileMissing: ['أكمل البيانات الضريبية في الأسفل: {list}', 'Complete the tax details below: {list}'],
  needPassword: ['للمالك كلمة مرور', 'The owner has a password'],
  needPasswordMissing: ['ضع كلمة مرور للمالك من «المستخدمون والصلاحيات»: الهيئة لا تقبل برنامجًا يفتح بدون دخول', 'Set the owner’s password in “Users and permissions”: ZATCA does not accept a program that opens without signing in'],
  link: ['ربط هذا الجهاز', 'Link this device'],
  relink: ['إعادة الربط', 'Link again'],
  unlink: ['فصل الربط', 'Unlink'],
  sendNow: ['أرسل الآن', 'Send now'],
  sending: ['جارٍ الإرسال…', 'Sending…'],
  exportXml: ['تصدير ملفات XML', 'Export XML files'],
  'env.production': ['الربط الفعلي', 'Production'],
  'env.simulation': ['المحاكاة', 'Simulation'],
  'env.sandbox': ['تجربة بدون حساب', 'Trial without an account'],
  'envHint.production': ['فواتيرك تُرسل إلى الهيئة فعليًا. الرمز من بوابة فاتورة ← «ربط حل فاتورة جديد».', 'Your invoices really go to ZATCA. The code comes from the Fatoora portal → “Onboard new solution”.'],
  'envHint.simulation': ['تجربة بحسابك في بوابة فاتورة (بوابة المحاكاة). ما يُرسل لا أثر ضريبي له.', 'A trial with your own account in the Fatoora simulation portal. Nothing sent has any tax effect.'],
  'envHint.sandbox': ['بوابة المطوّرين لدى الهيئة: لا تحتاج حسابًا. اكتب 123345. للتعرّف على الخطوات فقط.', 'ZATCA’s developer sandbox: no account needed. Type 123345. Only to see how it goes.'],
  status: ['الحالة', 'Status'],
  linked: ['مربوط', 'Linked'],
  device: ['اسم الجهاز لدى الهيئة', 'Device name at ZATCA'],
  since: ['تاريخ الربط', 'Linked on'],
  until: ['الشهادة صالحة حتى', 'Certificate valid until'],
  lastSent: ['آخر إرسال', 'Last sent'],
  never: ['لم يُرسل شيء بعد', 'Nothing sent yet'],
  'c.reported': ['أُرسلت', 'Reported'],
  'c.pending': ['تنتظر الإرسال', 'Waiting'],
  'c.warning': ['قُبلت بملاحظات', 'Accepted with notes'],
  'c.rejected': ['مرفوضة', 'Rejected'],
  'c.unstamped': ['بدون ختم', 'Not stamped'],
  late: ['أقدم فاتورة منتظرة صدرت قبل {hours} ساعة. المهلة {limit} ساعة: تأكد من الإنترنت واضغط «أرسل الآن».', 'The oldest waiting invoice was issued {hours} hours ago. The limit is {limit} hours: check the internet and press “Send now”.'],
  keyMissing: [
    'بيانات المحل تقول إنه مربوط، لكن مفتاح الختم ليس على هذا الجهاز (البيانات مستعادة من جهاز آخر، أو أُعيد تثبيت ويندوز). الفواتير الآن تصدر بدون ختم. اضغط «إعادة الربط» برمز جديد من بوابة فاتورة، وبعدها تُختم وتُرسل الفواتير التي صدرت.',
    'The shop’s data says it is linked, but the stamping key is not on this computer (data restored from another computer, or Windows was reinstalled). Invoices are now issued without a stamp. Press “Link again” with a new code from the Fatoora portal; the invoices issued meanwhile are then stamped and sent.'
  ],
  expiring: ['شهادة الجهاز تنتهي خلال {days} يومًا. اضغط «إعادة الربط» برمز جديد قبل انتهائها.', 'The device’s certificate ends in {days} days. Press “Link again” with a new code before it does.'],
  expired: ['انتهت شهادة الجهاز. اضغط «إعادة الربط» برمز جديد.', 'The device’s certificate has ended. Press “Link again” with a new code.'],
  'err.network': ['تعذّر الوصول إلى منصة فاتورة. الفواتير تنتظر وتُرسل وحدها حين يعود الإنترنت.', 'The Fatoora platform could not be reached. Invoices wait and go by themselves when the internet is back.'],
  'err.server': ['منصة فاتورة لا تستجيب الآن. يعيد البرنامج المحاولة كل بضع دقائق.', 'The Fatoora platform is not answering now. The program tries again every few minutes.'],
  'err.auth': ['لم تقبل المنصة شهادة هذا الجهاز. اضغط «إعادة الربط» برمز جديد.', 'The platform did not accept this device’s certificate. Press “Link again” with a new code.'],
  'err.refused': ['رفضت المنصة الطلب: {why}', 'The platform refused the request: {why}'],
  'err.stamp': ['تعذّر ختم فاتورة: {why}. البيع محفوظ، ويُعاد الختم في المحاولة التالية.', 'An invoice could not be stamped: {why}. The sale is saved, and the stamp is tried again next time.'],
  sent: ['تم الإرسال', 'Sent'],
  nothing: ['لا شيء ينتظر الإرسال', 'Nothing is waiting'],

  cTitle: ['ربط الجهاز بمنصة فاتورة', 'Link the device to Fatoora'],
  cEnv: ['نوع الربط', 'Kind of link'],
  cHow: ['من أين الرمز؟', 'Where is the code from?'],
  cHow1: ['افتح بوابة فاتورة fatoora.zatca.gov.sa وادخل بحساب المنشأة.', 'Open the Fatoora portal fatoora.zatca.gov.sa and sign in with the establishment’s account.'],
  cHow2: ['اختر «ربط حل فاتورة جديد» (Onboard new solution unit/device).', 'Choose “Onboard new solution unit/device”.'],
  cHow3: ['اكتب عدد الأجهزة 1، ثم انسخ الرمز المكوّن من ستة أرقام. الرمز صالح ساعة واحدة.', 'Type 1 for the number of devices, then copy the six-digit code. It is valid for one hour.'],
  cOtp: ['الرمز المؤقت (6 أرقام)', 'One-time code (6 digits)'],
  cGo: ['ربط', 'Link'],
  cBusy: ['جارٍ الربط… طلب الشهادة، ثم فحص ثلاث فواتير تجريبية، ثم الشهادة النهائية', 'Linking… the certificate request, then three sample invoices, then the final certificate'],
  cDone: ['تم ربط الجهاز بمنصة فاتورة', 'The device is linked to Fatoora'],
  cRelinkNote: ['إعادة الربط تصدر شهادة جديدة لهذا الجهاز. الفواتير السابقة تبقى كما هي.', 'Linking again issues a new certificate for this device. Earlier invoices stay as they are.'],

  uTitle: ['فصل الربط مع منصة فاتورة', 'Unlink from Fatoora'],
  uBody: ['بعد الفصل تصدر الفواتير بدون ختم ولا تُرسل إلى الهيئة. الفواتير المختومة تبقى محفوظة. إن كان محلك ملزمًا بالربط فلا تفصل إلا لتنتقل إلى جهاز آخر.', 'After unlinking, invoices are issued without a stamp and are not sent to ZATCA. Stamped invoices stay saved. If your shop must be linked, unlink only to move to another computer.'],
  uWord: ['اكتب كلمة «متأكد» للفصل', 'Type the word “confirm” to unlink'],
  uGo: ['فصل الربط', 'Unlink'],
  uDone: ['فُصل الربط', 'Unlinked'],

  xTitle: ['تصدير ملفات XML', 'Export XML files'],
  xBody: ['ملف مضغوط فيه ملف XML الموقّع لكل فاتورة وإشعار في الفترة، كما أُرسل إلى الهيئة. احفظه مع سجلاتك.', 'One zip file with the signed XML of every invoice and note in the period, as sent to ZATCA. Keep it with your records.'],
  xFrom: ['من تاريخ', 'From'],
  xTo: ['إلى تاريخ', 'To'],
  xGo: ['تصدير', 'Export'],
  xDone: ['حُفظ {n} ملفًا', '{n} files saved'],

  pTitle: ['البيانات الضريبية للفاتورة الإلكترونية', 'Tax details for the e-invoice'],
  pHint: ['اسم المحل والرقم الضريبي والسجل التجاري تؤخذ من «بيانات المحل». العنوان هنا هو العنوان الوطني للمحل كما هو مسجل لدى الهيئة، ويُكتب في كل فاتورة.', 'The shop’s name, VAT number and commercial registration come from “Shop details”. The address here is the shop’s national address as registered with ZATCA; it is written in every invoice.'],
  idScheme: ['نوع رقم المنشأة', 'Kind of establishment number'],
  'scheme.CRN': ['السجل التجاري', 'Commercial registration'],
  'scheme.MOM': ['رخصة البلدية (مومرا)', 'Municipality licence (MOMRAH)'],
  'scheme.MLS': ['رخصة الموارد البشرية', 'MHRSD licence'],
  'scheme.700': ['الرقم الموحد 700', '700 number'],
  'scheme.SAG': ['رخصة وزارة الاستثمار', 'MISA licence'],
  'scheme.OTH': ['رقم آخر', 'Other number'],
  idNumber: ['رقم المنشأة', 'Establishment number'],
  idNumberHint: ['فارغ = رقم السجل في «بيانات المحل»', 'Empty = the registration number in “Shop details”'],
  building: ['رقم المبنى', 'Building number'],
  street: ['الشارع', 'Street'],
  district: ['الحي', 'District'],
  city: ['المدينة', 'City'],
  postal: ['الرمز البريدي', 'Postal code'],
  additional: ['الرقم الإضافي (اختياري)', 'Additional number (optional)'],
  branch: ['اسم الفرع', 'Branch name'],
  branchHint: ['مثل: الفرع الرئيسي', 'For example: Main branch'],
  branchGroup: ['منشأتك ضمن مجموعة ضريبية: اكتب الرقم المميز للفرع (10 أرقام)', 'Your establishment is in a VAT group: type the branch’s 10-digit TIN'],
  industry: ['نشاط المنشأة', 'Business activity'],
  industryHint: ['مثل: تموينات', 'For example: Grocery'],
  location: ['عنوان الفرع المختصر', 'Branch short address'],
  locationHint: ['العنوان الوطني المختصر، مثل RRRD2929', 'The short national address, like RRRD2929'],
  zero: ['الأصناف بنسبة ضريبة 0٪', 'Items at a 0% VAT rate'],
  zeroHint: ['الهيئة تطلب سبب النسبة الصفرية. يُكتب في فاتورة أي صنف ضريبته 0٪.', 'ZATCA asks for the reason of a 0% rate. It is written in the invoice of any item at 0%.'],
  digits4: ['4 أرقام', '4 digits'],
  digits5: ['5 أرقام', '5 digits'],
  required: ['مطلوب', 'Required'],
  save: ['حفظ', 'Save'],
  saved: ['حُفظت البيانات الضريبية', 'Tax details saved'],
  certNote: ['اسم الفرع والنشاط والعنوان المختصر تدخل في شهادة الجهاز: تغييرها يظهر لدى الهيئة بعد «إعادة الربط».', 'The branch name, activity and short address go into the device’s certificate: a change shows at ZATCA after “Link again”.'],
  'f.name': ['اسم المحل', 'Shop name'],
  'f.vat': ['الرقم الضريبي', 'VAT number'],
  'f.id': ['رقم المنشأة', 'Establishment number'],
  'f.street': ['الشارع', 'Street'],
  'f.building': ['رقم المبنى', 'Building number'],
  'f.district': ['الحي', 'District'],
  'f.city': ['المدينة', 'City'],
  'f.postal': ['الرمز البريدي', 'Postal code'],
  'f.additional': ['الرقم الإضافي', 'Additional number'],
  'f.branch': ['اسم الفرع', 'Branch name'],
  'f.industry': ['نشاط المنشأة', 'Business activity'],
  'f.location': ['عنوان الفرع المختصر', 'Branch short address'],
  shopFirst: ['يُكمل من «بيانات المحل»: {list}', 'Completed in “Shop details”: {list}'],

  dTitle: ['الفواتير المرسلة إلى المنصة', 'Documents sent to the platform'],
  dNone: ['لا توجد فواتير هنا', 'No documents here'],
  dNumber: ['الرقم', 'Number'],
  dKind: ['النوع', 'Kind'],
  dDate: ['التاريخ', 'Date'],
  dStatus: ['الحالة', 'Status'],
  dSays: ['ما قالته المنصة', 'What the platform said'],
  dRetry: ['إعادة الإرسال', 'Send again'],
  dRetryAll: ['إعادة إرسال المرفوضة', 'Send the rejected again'],
  'k.invoice': ['فاتورة مبسطة', 'Simplified invoice'],
  'k.credit-note': ['إشعار دائن', 'Credit note'],
  'tab.rejected': ['المرفوضة', 'Rejected'],
  'tab.pending': ['المنتظرة', 'Waiting'],
  'tab.warning': ['بملاحظات', 'With notes'],
  'tab.all': ['الكل', 'All'],
  'st.pending': ['تنتظر', 'Waiting'],
  'st.reported': ['أُرسلت', 'Reported'],
  'st.warning': ['قُبلت بملاحظات', 'With notes'],
  'st.rejected': ['مرفوضة', 'Rejected'],
  dTries: ['{n} محاولات', '{n} tries'],
  dRejectedHint: ['الفاتورة المرفوضة لم تُسجَّل لدى الهيئة. اقرأ السبب، أصلح البيانات (غالبًا في البيانات الضريبية أعلاه)، ثم اضغط «إعادة الإرسال».', 'A rejected invoice was not recorded at ZATCA. Read the reason, fix the details (usually the tax details above), then press “Send again”.']
})

type CardProps = { title: string; children: ReactNode; aside?: ReactNode; footer?: ReactNode }
type CardFn = (p: CardProps) => ReactNode

const CONFIRM = ['متاكد', 'confirm']
const ENV_TONE: Record<ZatcaEnv, Tone> = { production: 'cash', simulation: 'mada', sandbox: 'warn' }
const STATUS_TONE: Record<ZatcaDocStatus, Tone> = { pending: 'neutral', reported: 'cash', warning: 'warn', rejected: 'owe' }

/** Settings → «الربط مع زاتكا» (owner only) */
export function ZatcaCards({ Card }: { Card: CardFn }) {
  const state = useZatca((s) => s.state)
  const refresh = useZatca((s) => s.refresh)
  useEffect(() => {
    void refresh().catch((e) => toast(errorText(e), 'warn'))
  }, [refresh])
  if (!state) return null
  return (
    <div className="grid gap-12">
      <StatusCard Card={Card} state={state} />
      <ProfileCard Card={Card} state={state} />
      {(state.device || state.counts.reported + state.counts.rejected + state.counts.warning + state.counts.pending > 0) && <DocumentsCard Card={Card} state={state} />}
    </div>
  )
}

function Note({ tone, children }: { tone: 'warn' | 'owe' | 'mada'; children: ReactNode }) {
  const tones = { warn: 'border-warn-line bg-warn-soft', owe: 'border-owe-line bg-owe-soft', mada: 'border-mada-line bg-mada-soft' }
  return <p className={cn('max-w-3xl border-s-4 px-4 py-3 text-[13px] leading-relaxed text-ink', tones[tone])}>{children}</p>
}

function StatusCard({ Card, state }: { Card: CardFn; state: ZatcaState }) {
  const m = useMessages(ZM)
  const { lang } = useI18n()
  const set = useZatca((s) => s.set)
  const [connecting, setConnecting] = useState(false)
  const [unlinking, setUnlinking] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [sending, setSending] = useState(false)
  const { device, counts } = state
  const ready = state.problems.length === 0 && state.ownerHasPassword
  const waiting = counts.pending + counts.unstamped

  const send = async () => {
    setSending(true)
    try {
      const next = await call('zatca.send', undefined)
      set(next)
      if (next.lastError) toast(errorLine(m, next.lastError), 'warn')
      else toast(waiting ? m('sent') : m('nothing'))
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      setSending(false)
    }
  }

  const lateHours = state.oldestPendingAt ? Math.floor((Date.now() - new Date(state.oldestPendingAt).getTime()) / 3_600_000) : 0
  const daysLeft = device ? Math.floor((new Date(device.notAfter).getTime() - Date.now()) / 86_400_000) : 0
  // one calendar here keeps the four facts on one line each
  const day = (iso: string) => fmtShortDate(iso, lang, 'g')

  return (
    <Card
      title={m('title')}
      aside={
        device ? (
          <Badge tone={state.keyMissing ? 'owe' : ENV_TONE[device.env]}>
            {m('linked')} · {m(`env.${device.env}`)}
          </Badge>
        ) : (
          <Badge>{m('notLinked')}</Badge>
        )
      }
    >
      <p className="max-w-3xl text-[13px] leading-relaxed text-ink-2">{m('intro')}</p>

      {!device && (
        <div className="mt-6 grid gap-4">
          <h3 className="text-[13px] font-semibold text-ink">{m('need')}</h3>
          <ul className="grid gap-2.5 text-[13px] leading-relaxed">
            <Need ok={state.problems.length === 0} yes={m('needProfile')} no={m('needProfileMissing', { list: state.problems.map((p) => m(`f.${p}`)).join('، ') })} />
            <Need ok={state.ownerHasPassword} yes={m('needPassword')} no={m('needPasswordMissing')} />
          </ul>
          <div>
            <Button variant="primary" icon={<Link2 className="size-4" />} disabled={!ready} onClick={() => setConnecting(true)}>
              {m('link')}
            </Button>
          </div>
        </div>
      )}

      {device && (
        <div className="mt-6 grid gap-6">
          {state.keyMissing && <Note tone="owe">{m('keyMissing')}</Note>}
          {!state.keyMissing && daysLeft < 0 && <Note tone="owe">{m('expired')}</Note>}
          {!state.keyMissing && daysLeft >= 0 && daysLeft <= 30 && <Note tone="warn">{m('expiring', { days: daysLeft })}</Note>}
          {lateHours >= REPORT_WITHIN_HOURS / 2 && <Note tone={lateHours >= REPORT_WITHIN_HOURS ? 'owe' : 'warn'}>{m('late', { hours: lateHours, limit: REPORT_WITHIN_HOURS })}</Note>}
          {state.lastError && <Note tone="warn">{errorLine(m, state.lastError)}</Note>}

          <dl className="grid max-w-3xl grid-cols-2 gap-x-8 gap-y-4 text-sm md:grid-cols-4">
            <Fact label={m('device')} value={<span className="num">{device.commonName}</span>} />
            <Fact label={m('since')} value={<span className="num">{day(device.connectedAt)}</span>} />
            <Fact label={m('until')} value={<span className="num">{day(device.notAfter)}</span>} />
            <Fact
              label={m('lastSent')}
              value={
                state.lastSentAt ? (
                  <span className="flex gap-2">
                    <span className="num">{day(state.lastSentAt)}</span>
                    <span>{fmtTime(state.lastSentAt, lang)}</span>
                  </span>
                ) : (
                  m('never')
                )
              }
            />
          </dl>

          <dl className="grid max-w-3xl grid-cols-2 gap-3 md:grid-cols-4">
            <Count label={m('c.reported')} n={counts.reported} />
            <Count label={m('c.pending')} n={waiting} tone={lateHours >= REPORT_WITHIN_HOURS ? 'owe' : undefined} />
            <Count label={m('c.warning')} n={counts.warning} tone={counts.warning ? 'warn' : undefined} />
            <Count label={m('c.rejected')} n={counts.rejected} tone={counts.rejected ? 'owe' : undefined} />
          </dl>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" icon={<Send className="size-4" />} disabled={sending || state.keyMissing} onClick={() => void send()}>
              {sending ? m('sending') : m('sendNow')}
            </Button>
            <Button icon={<FileArchive className="size-4" />} onClick={() => setExporting(true)}>
              {m('exportXml')}
            </Button>
            <Button icon={<Link2 className="size-4" />} disabled={!ready} onClick={() => setConnecting(true)}>
              {m('relink')}
            </Button>
            <Button variant="danger" icon={<Unplug className="size-4" />} onClick={() => setUnlinking(true)}>
              {m('unlink')}
            </Button>
          </div>
        </div>
      )}

      {connecting && <ConnectDialog again={!!device} current={device?.env} onClose={() => setConnecting(false)} />}
      {unlinking && <UnlinkDialog onClose={() => setUnlinking(false)} />}
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
    </Card>
  )
}

function errorLine(m: ReturnType<typeof useMessages<typeof ZM>>, e: NonNullable<ZatcaState['lastError']>): string {
  return m(`err.${e.kind}`, { why: e.message })
}

function Need({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className={cn('mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full', ok ? 'bg-cash-soft text-cash' : 'bg-warn-soft text-warn')}>{ok ? <Check className="size-3.5" strokeWidth={2.5} /> : <CircleAlert className="size-3.5" strokeWidth={2.25} />}</span>
      <span className={ok ? 'text-ink-2' : 'text-ink'}>{ok ? yes : no}</span>
    </li>
  )
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid content-start gap-1">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className="font-medium text-ink">{value}</dd>
    </div>
  )
}

function Count({ label, n, tone }: { label: string; n: number; tone?: 'owe' | 'warn' }) {
  return (
    <div className={cn('rounded-xl border px-4 py-3', tone === 'owe' ? 'border-owe-line bg-owe-soft' : tone === 'warn' ? 'border-warn-line bg-warn-soft' : 'border-rule-soft bg-field')}>
      <dt className="text-xs text-ink-2">{label}</dt>
      <dd className="num mt-1 text-2xl font-semibold text-ink">{n}</dd>
    </div>
  )
}

/** the one-time code from the Fatoora portal, and which platform to link to */
function ConnectDialog({ again, current, onClose }: { again: boolean; current?: ZatcaEnv; onClose: () => void }) {
  const m = useMessages(ZM)
  const { t } = useI18n()
  const set = useZatca((s) => s.set)
  const [env, setEnv] = useState<ZatcaEnv>(current ?? 'production')
  const [otp, setOtp] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const going = useRef(false)
  const ready = /^\d{6}$/.test(otp)

  const go = async () => {
    if (!ready || going.current) return
    going.current = true
    setBusy(true)
    setError('')
    try {
      set(await call('zatca.connect', { env, otp }))
      toast(m('cDone'))
      onClose()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
      going.current = false
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={m('cTitle')}
      width="max-w-xl"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!ready || busy} onClick={() => void go()}>
            {m('cGo')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <div className="grid gap-2">
          <span className="text-[13px] font-medium text-ink-2">{m('cEnv')}</span>
          <Segmented
            value={env}
            onChange={setEnv}
            className="w-full"
            options={[
              { value: 'production', label: m('env.production') },
              { value: 'simulation', label: m('env.simulation') },
              { value: 'sandbox', label: m('env.sandbox') }
            ]}
          />
          <p className="min-h-10 text-xs leading-5 text-ink-2">{m(`envHint.${env}`)}</p>
        </div>
        {env !== 'sandbox' && (
          <div className="grid gap-2 border-t border-rule-soft pt-4">
            <span className="text-[13px] font-semibold text-ink">{m('cHow')}</span>
            <ol className="grid list-decimal gap-1.5 ps-5 text-[13px] leading-relaxed text-ink-2">
              <li>{m('cHow1')}</li>
              <li>{m('cHow2')}</li>
              <li>{m('cHow3')}</li>
            </ol>
          </div>
        )}
        <Field label={m('cOtp')} htmlFor="zt-otp">
          <TextInput
            id="zt-otp"
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            maxLength={6}
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            onKeyDown={(e) => e.key === 'Enter' && void go()}
            className={cn('num max-w-44 text-center text-lg tracking-[0.3em]', error && 'border-owe')}
          />
        </Field>
        {again && <p className="text-xs leading-5 text-ink-3">{m('cRelinkNote')}</p>}
        {busy && <p className="text-[13px] leading-relaxed text-ink-2">{m('cBusy')}</p>}
        {error && (
          <p className="text-sm leading-relaxed text-owe" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function UnlinkDialog({ onClose }: { onClose: () => void }) {
  const m = useMessages(ZM)
  const { t } = useI18n()
  const set = useZatca((s) => s.set)
  const [word, setWord] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const ready = CONFIRM.includes(normalizeArabic(word).toLowerCase())
  const go = async () => {
    if (!ready || busy) return
    setBusy(true)
    try {
      set(await call('zatca.disconnect', { confirm: 'disconnect' }))
      toast(m('uDone'))
      onClose()
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={m('uTitle')}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" disabled={!ready || busy} onClick={() => void go()}>
            {m('uGo')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <p className="border-s-4 border-owe-line bg-owe-soft px-4 py-3 text-[13px] leading-relaxed text-ink">{m('uBody')}</p>
        <Field label={m('uWord')} htmlFor="zt-word">
          <TextInput id="zt-word" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" autoFocus />
        </Field>
        {error && (
          <p className="text-sm text-owe" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function ExportDialog({ onClose }: { onClose: () => void }) {
  const m = useMessages(ZM)
  const { t } = useI18n()
  const today = new Date()
  const [from, setFrom] = useState(isoDay(new Date(today.getFullYear(), today.getMonth(), 1)))
  const [to, setTo] = useState(isoDay(today))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const ready = !!from && !!to && from <= to
  const go = async () => {
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      const next = new Date(`${to}T00:00:00`)
      next.setDate(next.getDate() + 1)
      const r = await call('zatca.exportXml', { from: `${from}T00:00:00`, to: `${isoDay(next)}T00:00:00` })
      if (r) {
        toast(m('xDone', { n: r.count }))
        onClose()
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={m('xTitle')}
      description={m('xBody')}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!ready || busy} onClick={() => void go()}>
            {m('xGo')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <div className="grid grid-cols-2 gap-5">
          <Field label={m('xFrom')} htmlFor="zt-from">
            <TextInput id="zt-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={m('xTo')} htmlFor="zt-to">
            <TextInput id="zt-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        {error && (
          <p className="text-sm text-owe" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

/** the shop's national address and the device's details: saved with «حفظ» */
function ProfileCard({ Card, state }: { Card: CardFn; state: ZatcaState }) {
  const m = useMessages(ZM)
  const { lang } = useI18n()
  const org = useShop((s) => s.org)
  const set = useZatca((s) => s.set)
  const [draft, setDraft] = useState<ZatcaProfile>(state.profile)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const saved = JSON.stringify(state.profile)
  useEffect(() => setDraft(JSON.parse(saved) as ZatcaProfile), [saved])
  const dirty = JSON.stringify(draft) !== saved
  const problems = profileProblems({ name: org.name, vatNumber: org.vatNumber, crNumber: org.crNumber }, draft)
  const group = org.vatNumber.trim()[10] === '1'
  const bad = (p: ZatcaProblem) => (tried || state.device !== null) && problems.includes(p)
  const fromShop = problems.filter((p) => p === 'name' || p === 'vat' || (p === 'id' && !draft.idNumber))
  const put = (patch: Partial<ZatcaProfile>) => setDraft((d) => ({ ...d, ...patch }))
  const digits = (v: string, n: number) => v.replace(/\D/g, '').slice(0, n)

  const save = async () => {
    setTried(true)
    setBusy(true)
    try {
      await call('settings.save', { key: 'zatca', value: draft })
      set(await call('zatca.get', undefined))
      toast(m('saved'))
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      setBusy(false)
    }
  }

  const text = (key: 'street' | 'district' | 'city' | 'industry' | 'location', problem: ZatcaProblem, id: string, hint?: string) => (
    <Field label={m(key)} htmlFor={id} hint={hint} error={bad(problem) ? m('required') : undefined}>
      <TextInput id={id} value={draft[key]} onChange={(e) => put({ [key]: e.target.value })} className={cn(bad(problem) && 'border-owe')} />
    </Field>
  )

  return (
    <Card
      title={m('pTitle')}
      footer={
        <Button variant="primary" disabled={!dirty || busy} onClick={() => void save()}>
          {m('save')}
        </Button>
      }
    >
      <p className="max-w-3xl text-xs leading-relaxed text-ink-2">{m('pHint')}</p>
      {fromShop.length > 0 && <p className="mt-4 max-w-3xl border-s-4 border-warn-line bg-warn-soft px-4 py-3 text-[13px] leading-relaxed text-ink">{m('shopFirst', { list: fromShop.map((p) => m(`f.${p}`)).join('، ') })}</p>}
      <div className="mt-6 grid items-start gap-x-8 gap-y-6 md:grid-cols-3">
        <Field label={m('idScheme')} htmlFor="zp-scheme">
          <select id="zp-scheme" value={draft.idScheme} onChange={(e) => put({ idScheme: e.target.value as ZatcaProfile['idScheme'] })} className={inputClass}>
            {SELLER_ID_SCHEMES.map((s) => (
              <option key={s} value={s}>
                {m(`scheme.${s}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={m('idNumber')} htmlFor="zp-id" hint={m('idNumberHint')} error={bad('id') && draft.idNumber ? m('required') : undefined}>
          <TextInput id="zp-id" dir="ltr" value={draft.idNumber} placeholder={org.crNumber ?? ''} onChange={(e) => put({ idNumber: e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 30) })} className="num text-end" />
        </Field>
        <Field label={m('building')} htmlFor="zp-building" error={bad('building') ? m('digits4') : undefined}>
          <TextInput id="zp-building" dir="ltr" inputMode="numeric" value={draft.building} onChange={(e) => put({ building: digits(e.target.value, 4) })} className={cn('num text-end', bad('building') && 'border-owe')} />
        </Field>

        {text('street', 'street', 'zp-street')}
        {text('district', 'district', 'zp-district')}
        {text('city', 'city', 'zp-city')}

        <Field label={m('postal')} htmlFor="zp-postal" error={bad('postal') ? m('digits5') : undefined}>
          <TextInput id="zp-postal" dir="ltr" inputMode="numeric" value={draft.postalCode} onChange={(e) => put({ postalCode: digits(e.target.value, 5) })} className={cn('num text-end', bad('postal') && 'border-owe')} />
        </Field>
        <Field label={m('additional')} htmlFor="zp-additional" error={bad('additional') ? m('digits4') : undefined}>
          <TextInput id="zp-additional" dir="ltr" inputMode="numeric" value={draft.additionalNumber} onChange={(e) => put({ additionalNumber: digits(e.target.value, 4) })} className={cn('num text-end', bad('additional') && 'border-owe')} />
        </Field>
        <Field label={m('branch')} htmlFor="zp-branch" hint={group ? m('branchGroup') : m('branchHint')} error={bad('branch') ? (group ? m('branchGroup') : m('required')) : undefined}>
          <TextInput id="zp-branch" value={draft.branchName} onChange={(e) => put({ branchName: e.target.value })} className={cn(bad('branch') && 'border-owe')} />
        </Field>

        {text('industry', 'industry', 'zp-industry', m('industryHint'))}
        {text('location', 'location', 'zp-location', m('locationHint'))}
        <Field label={m('zero')} htmlFor="zp-zero" hint={m('zeroHint')}>
          <select
            id="zp-zero"
            value={draft.zeroRate.reasonCode}
            onChange={(e) => {
              const r = ZERO_RATE_REASONS.find((x) => x.code === e.target.value) ?? ZERO_RATE_REASONS[0]
              put({ zeroRate: { id: r.id, reasonCode: r.code, reason: r.en } })
            }}
            className={inputClass}
          >
            {ZERO_RATE_REASONS.map((r) => (
              <option key={r.code} value={r.code}>
                {lang === 'ar' ? r.ar : r.en}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {state.device && <p className="mt-6 max-w-3xl text-xs leading-relaxed text-ink-3">{m('certNote')}</p>}
    </Card>
  )
}

type Tab = 'rejected' | 'pending' | 'warning' | 'all'

function DocumentsCard({ Card, state }: { Card: CardFn; state: ZatcaState }) {
  const m = useMessages(ZM)
  const { lang } = useI18n()
  const dateMode = useSettings((s) => s.dateMode)
  const set = useZatca((s) => s.set)
  const [tab, setTab] = useState<Tab>(state.counts.rejected ? 'rejected' : state.counts.pending ? 'pending' : 'all')
  const [rows, setRows] = useState<ZatcaDocRow[]>([])
  const [busy, setBusy] = useState('')
  const stamp = JSON.stringify(state.counts) + (state.lastSentAt ?? '')

  const load = useCallback(async () => {
    try {
      setRows(await call('zatca.docs', { status: tab === 'all' ? undefined : tab, limit: 100 }))
    } catch (e) {
      toast(errorText(e), 'warn')
    }
  }, [tab])
  useEffect(() => {
    void load()
  }, [load, stamp])

  const retry = async (which: string) => {
    setBusy(which)
    try {
      set(await call('zatca.send', { retry: which }))
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      setBusy('')
    }
  }

  const tabs: Tab[] = ['rejected', 'pending', 'warning', 'all']
  return (
    <Card
      title={m('dTitle')}
      aside={
        tab === 'rejected' && rows.length > 1 ? (
          <Button size="sm" icon={<Send className="size-4" />} disabled={!!busy || state.keyMissing} onClick={() => void retry('all')}>
            {m('dRetryAll')}
          </Button>
        ) : undefined
      }
    >
      <Segmented value={tab} onChange={setTab} options={tabs.map((v) => ({ value: v, label: v === 'all' ? m('tab.all') : `${m(`tab.${v}`)} · ${state.counts[v]}` }))} />
      {tab === 'rejected' && rows.length > 0 && <p className="mt-4 max-w-3xl text-xs leading-relaxed text-ink-2">{m('dRejectedHint')}</p>}
      {rows.length === 0 ? (
        <p className="mt-6 text-sm text-ink-3">{m('dNone')}</p>
      ) : (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[720px] table-fixed text-sm">
            <colgroup>
              <col className="w-28" />
              <col className="w-32" />
              <col className="w-40" />
              <col className="w-36" />
              <col />
              <col className="w-36" />
            </colgroup>
            <thead>
              <tr className="border-b border-rule text-start text-xs text-ink-3">
                <th className="py-2.5 text-start font-medium">{m('dNumber')}</th>
                <th className="py-2.5 text-start font-medium">{m('dKind')}</th>
                <th className="py-2.5 text-start font-medium">{m('dDate')}</th>
                <th className="py-2.5 text-start font-medium">{m('dStatus')}</th>
                <th className="py-2.5 text-start font-medium">{m('dSays')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.uuid} className="border-b border-rule-soft align-top">
                  <td className="num py-3 font-medium text-ink">{r.number}</td>
                  <td className="py-3 text-ink-2">{m(`k.${r.kind}`)}</td>
                  <td className="py-3 text-ink-2">
                    <span className="num">{fmtShortDate(r.issuedAt, lang, dateMode)}</span> · {fmtTime(r.issuedAt, lang)}
                  </td>
                  <td className="py-3">
                    <Badge tone={STATUS_TONE[r.status]}>{m(`st.${r.status}`)}</Badge>
                  </td>
                  <td className="py-3 text-[13px] leading-relaxed text-ink-2">
                    {r.messages.map((x, i) => (
                      <p key={i} className={x.level === 'error' ? 'text-owe' : undefined}>
                        <span className="num font-medium">{x.code}</span> {x.message}
                      </p>
                    ))}
                    {r.status === 'pending' && r.problem && <p>{errorTextOf(r.problem)}</p>}
                    {r.status === 'pending' && r.attempts > 1 && <p className="text-xs text-ink-3">{m('dTries', { n: r.attempts })}</p>}
                  </td>
                  <td className="py-2 text-end">
                    {r.status === 'rejected' && (
                      <Button size="sm" disabled={!!busy || state.keyMissing} onClick={() => void retry(r.uuid)}>
                        {m('dRetry')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

/** a problem the platform link wrote, in the language of the screens */
const errorTextOf = (message: string) => errorText(new Error(message))

export { EMPTY_PROFILE }
