import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useBlocker, useSearchParams } from 'react-router'
import { AlignCenter, AlignLeft, AlignRight, Archive, Bold, Building2, CalendarDays, Check, ChevronDown, ChevronUp, CircleAlert, Eye, EyeOff, FileText, GripVertical, ImagePlus, Landmark, Minus, Percent, Plus, Printer, RotateCcw, ScanBarcode, ShieldCheck, Trash2, Upload, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { normalizeArabic } from '@/lib/arabic'
import { call, hasDatabase } from '@/lib/bridge'
import { fmtLongDate } from '@/lib/format'
import { fmtMoney, parseFixed } from '@/lib/money'
import type { Lang, Role } from '@/data/types'
import { DEFAULT_BLOCKS, FIXED_BLOCKS, FIXED_LABEL_ELS, LABEL_MM, defaultLabelLayout, isTextBlock, isTextEl, useShop, type LabelEl, type LabelElement, type LabelSize } from '@/store/shop'
import { useSettings, type DateMode } from '@/store/settings'
import { saveShopCard } from '@/store/connect'
import { allUsers, useDb } from '@/store/db'
import { useCan } from '@/store/session'
import { UsersCard } from './UsersCard'
import { BackupCards } from './BackupCard'
import { PrintersCard } from './PrintersCard'
import { ZatcaCards } from './ZatcaCard'
import { printLabels } from '@/lib/print'
import { sampleInvoice } from '@/features/receipt/sample'
import { useCatalog } from '@/store/catalog'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { BarcodeLabel, type DragKind } from '@/components/ui/BarcodeLabel'
import { Dialog } from '@/components/ui/Dialog'
import { Field, NumberInput, TextInput, inputClass } from '@/components/ui/Input'
import { Segmented } from '@/components/ui/Segmented'
import { SwitchField } from '@/components/ui/Switch'
import { toast } from '@/components/ui/Toast'
import { Receipt } from '@/features/receipt/Receipt'
import { SM } from './messages'

type Section = 'shop' | 'tax' | 'zatca' | 'receipt' | 'labels' | 'printers' | 'dates' | 'users' | 'backup'
/** CSS pixels in one millimetre */
const MM = 3.7795
const SECTIONS: { id: Section; icon: LucideIcon }[] = [
  { id: 'shop', icon: Building2 },
  { id: 'tax', icon: Percent },
  { id: 'zatca', icon: Landmark },
  { id: 'receipt', icon: FileText },
  { id: 'labels', icon: ScanBarcode },
  { id: 'printers', icon: Printer },
  { id: 'dates', icon: CalendarDays },
  { id: 'users', icon: ShieldCheck },
  { id: 'backup', icon: Archive }
]

export function SettingsPage() {
  const m = useMessages(SM)
  const [params, setParams] = useSearchParams()
  // the shop's settings are the owner's; everyone may choose the language and appearance of their own screen
  const isOwner = useCan('settings')
  // choosing printers and linking with ZATCA need the desktop app: the browser preview has neither
  const sections = (isOwner ? SECTIONS : SECTIONS.filter((s) => s.id === 'dates')).filter((s) => (s.id !== 'printers' && s.id !== 'zatca') || hasDatabase)
  const section = (sections.find((s) => s.id === params.get('section'))?.id ?? sections[0].id) as Section
  const go = (id: Section) => setParams({ section: id }, { replace: true })

  return (
    <div className="flex h-full min-h-0">
      <nav className="w-[220px] shrink-0 border-e border-rule-soft bg-paper px-3 py-4" aria-label={m('sec.shop')}>
        <ul className="grid gap-1">
          {sections.map(({ id, icon: Icon }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => go(id)}
                aria-current={section === id}
                className={cn('flex min-h-11 w-full items-center gap-3 rounded-lg px-4 py-2 text-start text-sm transition-colors', section === id ? 'bg-select font-semibold text-ink' : 'text-ink-2 hover:bg-paper-2 hover:text-ink')}
              >
                <Icon className="size-[18px] shrink-0" strokeWidth={1.75} />
                {m(`sec.${id}`)}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-6 px-4 text-xs leading-5 text-ink-3">{m(!isOwner ? 'us.ownerOnly' : section === 'shop' ? 'savedShop' : 'saved')}</p>
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto bg-paper">
        <div className="mx-auto max-w-[1160px] px-10 py-8 short:px-8 short:py-6">
          {section === 'shop' && (
            <div className="grid gap-12">
              <ShopSection />
              {isOwner && <DeleteShopCard />}
            </div>
          )}
          {section === 'tax' && <TaxSection />}
          {section === 'zatca' && <ZatcaCards Card={Card} />}
          {section === 'receipt' && <ReceiptSection />}
          {section === 'labels' && <LabelsSection />}
          {section === 'printers' && <PrintersCard Card={Card} />}
          {section === 'dates' && <DatesSection />}
          {section === 'users' && <UsersSection />}
          {section === 'backup' && <BackupSection />}
        </div>
      </div>
    </div>
  )
}

/** A settings section: a large heading, then its fields straight on the page (no box); a hairline sits above any section that follows another. */
function Card({ title, children, aside, footer }: { title: string; children: ReactNode; aside?: ReactNode; footer?: ReactNode }) {
  return (
    <section className="min-w-0 not-first:border-t not-first:border-rule-soft not-first:pt-10">
      {/* a narrow column puts the buttons on their own line under the title instead of running into the next column */}
      <header className="mb-7 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h2 className="text-xl font-semibold text-ink">{title}</h2>
        {aside}
      </header>
      <div>{children}</div>
      {footer && <footer className="mt-8 flex items-center justify-end gap-3 border-t border-rule-soft pt-6">{footer}</footer>}
    </section>
  )
}

type Org = ReturnType<typeof useShop.getState>['org']
/** what «بيانات المحل» edits, kept as typed until «حفظ» */
interface ShopDraft {
  nameAr: string
  nameEn: string
  vatNumber: string
  crNumber: string
  phones: string
  closingTime: string
  addrAr: string
  addrEn: string
  logo?: string
}
const draftOf = (o: Org): ShopDraft => ({
  nameAr: o.name.ar,
  nameEn: o.name.en,
  vatNumber: o.vatNumber,
  crNumber: o.crNumber ?? '',
  phones: o.phones.join('، '),
  closingTime: o.closingTime,
  addrAr: o.address.ar,
  addrEn: o.address.en,
  logo: o.logo
})
/** the shop card as «حفظ» will save it */
const withDraft = (o: Org, d: ShopDraft): Org => ({
  ...o,
  name: { ar: d.nameAr.trim(), en: d.nameEn.trim() },
  vatNumber: d.vatNumber,
  crNumber: d.crNumber || undefined,
  phones: d.phones
    .split(/[,،]/)
    .map((x) => x.trim())
    .filter(Boolean),
  closingTime: d.closingTime,
  address: { ar: d.addrAr.trim(), en: d.addrEn.trim() },
  logo: d.logo
})
const cardKey = (o: Org) => JSON.stringify([o.name, o.vatNumber, o.crNumber ?? '', o.phones, o.closingTime, o.address, o.logo ?? ''])

/**
 * The shop card. Changes wait for «حفظ» (owner, 2026-11-13); saving puts the
 * shop's logo and name in the side bar in place of «مدير المحل». Leaving with
 * unsaved changes asks first.
 */
function ShopSection() {
  const m = useMessages(SM)
  const { t } = useI18n()
  const org = useShop((s) => s.org)
  const [draft, setDraft] = useState<ShopDraft>(() => draftOf(useShop.getState().org))
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<ShopDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const dirty = cardKey(withDraft(org, draft)) !== cardKey(org)
  // a shop without a VAT number yet can still save its other details
  const vatOk = draft.vatNumber === '' || /^3\d{13}3$/.test(draft.vatNumber)
  const timeOk = /^\d{2}:\d{2}$/.test(draft.closingTime)
  const pickLogo = (file: File | undefined) => {
    if (!file) return
    if (file.size > 200 * 1024) return toast(m('shop.logoBig'), 'warn')
    const reader = new FileReader()
    reader.onload = () => set({ logo: String(reader.result) })
    reader.readAsDataURL(file)
  }

  const save = async (): Promise<boolean> => {
    if (!vatOk) {
      toast(m('shop.fixVat'), 'warn')
      return false
    }
    if (!timeOk) {
      toast(m('shop.fixTime'), 'warn')
      return false
    }
    const next = withDraft(useShop.getState().org, draft)
    setBusy(true)
    try {
      await saveShopCard(next)
      setDraft(draftOf(next))
      toast(m('shop.saved'))
      return true
    } catch (e) {
      toast(m('shop.saveFailed', { reason: e instanceof Error ? e.message : String(e) }), 'warn')
      return false
    } finally {
      setBusy(false)
    }
  }

  // leaving the page, or another settings section, with unsaved changes
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search))

  return (
    <Card
      title={m('sec.shop')}
      footer={
        <>
          {dirty && <span className="me-auto text-xs font-medium text-warn">{m('shop.unsaved')}</span>}
          <Button variant="primary" icon={<Check className="size-4" />} disabled={!dirty || busy} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid items-start gap-x-8 gap-y-6 md:grid-cols-3">
        <Field label={m('shop.nameAr')} htmlFor="st-ar">
          <TextInput id="st-ar" value={draft.nameAr} maxLength={120} onChange={(e) => set({ nameAr: e.target.value })} />
        </Field>
        <Field label={m('shop.nameEn')} htmlFor="st-en">
          <TextInput id="st-en" dir="ltr" value={draft.nameEn} maxLength={120} onChange={(e) => set({ nameEn: e.target.value })} />
        </Field>
        <Field label={m('shop.vat')} hint={vatOk ? m('shop.vatHint') : undefined} error={vatOk ? undefined : m('shop.vatBad')} htmlFor="st-vat">
          <TextInput id="st-vat" dir="ltr" inputMode="numeric" value={draft.vatNumber} onChange={(e) => set({ vatNumber: e.target.value.replace(/\D/g, '').slice(0, 15) })} className={cn('num', !vatOk && 'border-owe')} />
        </Field>
        <Field label={m('shop.cr')} htmlFor="st-cr">
          <TextInput id="st-cr" dir="ltr" inputMode="numeric" value={draft.crNumber} onChange={(e) => set({ crNumber: e.target.value.replace(/\D/g, '').slice(0, 10) })} className="num" />
        </Field>
        <Field label={m('shop.phones')} hint={m('shop.phonesHint')} htmlFor="st-ph">
          <TextInput id="st-ph" dir="ltr" value={draft.phones} maxLength={300} onChange={(e) => set({ phones: e.target.value })} className="num" />
        </Field>
        <Field label={m('shop.closing')} hint={m('shop.closingHint')} error={timeOk ? undefined : m('shop.fixTime')} htmlFor="st-close">
          <input id="st-close" type="time" value={draft.closingTime} onChange={(e) => set({ closingTime: e.target.value })} className={cn(inputClass, 'num', !timeOk && 'border-owe')} />
        </Field>
        <Field label={m('shop.addrAr')} htmlFor="st-addr-ar">
          <TextInput id="st-addr-ar" value={draft.addrAr} maxLength={300} onChange={(e) => set({ addrAr: e.target.value })} />
        </Field>
        <Field label={m('shop.addrEn')} htmlFor="st-addr-en">
          <TextInput id="st-addr-en" dir="ltr" value={draft.addrEn} maxLength={300} onChange={(e) => set({ addrEn: e.target.value })} />
        </Field>
        <div className="grid content-start gap-1.5">
          <span className="text-[13px] font-medium text-ink-2">{m('shop.logo')}</span>
          <div className="flex items-center gap-3">
            <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-rule bg-field">
              {draft.logo ? <img src={draft.logo} alt="" className="size-full object-contain grayscale" /> : <ImagePlus className="size-6 text-ink-3" />}
            </span>
            <div className="grid gap-1.5">
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-rule bg-field px-3 text-[13px] font-medium text-ink hover:bg-paper">
                <Upload className="size-4" />
                {m('shop.logoPick')}
                {/* the value is cleared so the same file can be picked again after removing it */}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    pickLogo(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
              </label>
              {draft.logo && (
                <button type="button" onClick={() => set({ logo: undefined })} className="text-start text-xs text-owe hover:underline">
                  {m('shop.logoRemove')}
                </button>
              )}
            </div>
          </div>
          <p className="text-xs leading-relaxed text-ink-3">{m('shop.logoHint')}</p>
        </div>
      </div>

      <Dialog
        open={blocker.state === 'blocked'}
        onOpenChange={(o) => !o && blocker.state === 'blocked' && blocker.reset()}
        title={m('shop.leaveTitle')}
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => blocker.state === 'blocked' && blocker.proceed()} className="me-auto">
              {m('shop.discard')}
            </Button>
            <Button onClick={() => blocker.state === 'blocked' && blocker.reset()}>{t('common.cancel')}</Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={async () => {
                const ok = await save()
                if (blocker.state !== 'blocked') return
                if (ok) blocker.proceed()
                else blocker.reset()
              }}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-ink-2">{m('shop.leaveBody')}</p>
      </Dialog>
    </Card>
  )
}

/** the word typed to confirm, in either language (owner, 2026-11-13) */
const CONFIRM_WORDS = ['متأكد', 'confirmed'].map(normalizeArabic)

/**
 * Erasing the whole shop from this computer (owner, 2026-11-04; reworked
 * 2026-11-13): only the owner sees it. The owner first answers whether a backup
 * is kept, then types «متأكد» (or "confirmed"); the app then starts as new.
 * Until the database is connected the last step only says so.
 */
function DeleteShopCard() {
  const m = useMessages(SM)
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  // null until the backup question is answered
  const [backup, setBackup] = useState<boolean | null>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const typedOk = CONFIRM_WORDS.includes(normalizeArabic(typed))
  const close = () => {
    setOpen(false)
    setBackup(null)
    setTyped('')
  }
  const back = () => {
    setBackup(null)
    setTyped('')
  }
  const erase = async () => {
    if (!typedOk || backup === null || busy) return
    if (!hasDatabase) {
      toast(m('del.later'), 'info')
      return close()
    }
    setBusy(true)
    try {
      // the app reloads by itself once the new, empty shop is ready
      await call('shop.erase', { confirm: 'erase', backup })
    } catch (e) {
      setBusy(false)
      toast(m('del.failed', { reason: e instanceof Error ? e.message : String(e) }), 'warn')
    }
  }
  return (
    <section className="border-t border-rule-soft pt-10">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-3 text-lg font-semibold text-owe">
            {m('del.title')}
            <Badge tone="owe">{m('del.ownerOnly')}</Badge>
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-2">{m('del.body')}</p>
        </div>
        <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setOpen(true)}>
          {m('del.title')}
        </Button>
      </div>
      <Dialog
        open={open}
        onOpenChange={(o) => !o && !busy && close()}
        title={m('del.title')}
        width="max-w-lg"
        footer={
          backup === null ? (
            <Button onClick={close}>{t('common.cancel')}</Button>
          ) : (
            <>
              <Button onClick={back} disabled={busy} className="me-auto">
                {m('del.back')}
              </Button>
              <Button variant="danger" disabled={!typedOk || busy} icon={<Trash2 className="size-4" />} onClick={() => void erase()}>
                {m('del.now')}
              </Button>
            </>
          )
        }
      >
        {backup === null ? (
          <div className="grid gap-3 text-sm">
            <p className="flex items-start gap-2 border-s-4 border-owe-line bg-owe-soft px-4 py-3 leading-relaxed text-owe">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              {m('del.what')}
            </p>
            <p className="mt-1 font-semibold text-ink">{m('del.ask')}</p>
            <div className="grid gap-2">
              <BackupChoice icon={Archive} title={m('del.yes')} hint={m('del.yesHint')} onClick={() => setBackup(true)} />
              <BackupChoice icon={Trash2} title={m('del.no')} hint={m('del.noHint')} onClick={() => setBackup(false)} danger />
            </div>
          </div>
        ) : (
          <div className="grid gap-3 text-sm">
            <p className={cn('flex items-start gap-2 rounded-lg border px-3 py-2.5 leading-relaxed', backup ? 'border-rule bg-paper text-ink' : 'border-owe-line bg-owe-soft text-owe')}>
              {backup ? <Archive className="mt-0.5 size-4 shrink-0 text-ink-2" /> : <CircleAlert className="mt-0.5 size-4 shrink-0" />}
              {backup ? m('del.withBackup') : m('del.noBackup')}
            </p>
            <p className="leading-relaxed text-ink-2">{m('del.after')}</p>
            <Field label={m('del.confirm')} htmlFor="del-word">
              <TextInput
                id="del-word"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void erase()}
                autoComplete="off"
                autoFocus
              />
            </Field>
          </div>
        )}
      </Dialog>
    </section>
  )
}

/** one answer to the backup question: a whole row to click */
function BackupChoice({ icon: Icon, title, hint, onClick, danger }: { icon: LucideIcon; title: string; hint: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-start gap-3.5 rounded-lg border bg-field px-4 py-3.5 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mada/30',
        danger ? 'border-owe-line hover:bg-owe-soft' : 'border-rule hover:border-rule-strong hover:bg-paper-2'
      )}
    >
      <Icon className={cn('mt-0.5 size-[18px] shrink-0', danger ? 'text-owe' : 'text-ink-2')} strokeWidth={1.75} />
      <span className="grid gap-0.5">
        <span className={cn('font-semibold', danger ? 'text-owe' : 'text-ink')}>{title}</span>
        <span className="text-xs leading-relaxed text-ink-2">{hint}</span>
      </span>
    </button>
  )
}

function TaxSection() {
  const m = useMessages(SM)
  const org = useShop((s) => s.org)
  const setOrg = useShop((s) => s.setOrg)
  const policy = useSettings((s) => s.belowMinPolicy)
  const avgCost = useSettings((s) => s.avgCostDefault)
  const [rate, setRate] = useState(String(org.taxRate / 100))
  return (
    <Card title={m('sec.tax')}>
      <div className="grid items-start gap-x-8 gap-y-6 md:grid-cols-3">
        <Field label={m('tax.rate')} hint={m('tax.rateHint')} htmlFor="st-rate">
          <NumberInput
            id="st-rate"
            value={rate}
            decimals={2}
            suffix="%"
            onValueChange={(v) => {
              setRate(v)
              const bp = parseFixed(v, 2)
              if (bp !== null && bp <= 10000) setOrg({ taxRate: bp })
            }}
          />
        </Field>
        <div className="grid content-start gap-1.5">
          <span className="text-[13px] font-medium text-ink-2">{m('tax.belowMin')}</span>
          <Segmented
            value={policy}
            onChange={(v) => useSettings.setState({ belowMinPolicy: v })}
            className="w-full"
            options={[
              { value: 'approval', label: m('tax.approval') },
              { value: 'block', label: m('tax.block') }
            ]}
          />
        </div>
        <SwitchField label={m('tax.avgCost')} checked={avgCost} onChange={(v) => useSettings.setState({ avgCostDefault: v })} on={m('tax.avgOn')} off={m('tax.avgOff')} hint={m('tax.avgHint')} />
      </div>
    </Card>
  )
}

function ReceiptSection() {
  const m = useMessages(SM)
  const { lang } = useI18n()
  const o = useShop((s) => s.receipt)
  const set = useShop((s) => s.setReceipt)
  const setBlock = useShop((s) => s.setBlock)
  const moveBlock = useShop((s) => s.moveBlock)
  const addTextBlock = useShop((s) => s.addTextBlock)
  const removeBlock = useShop((s) => s.removeBlock)
  const lastInvoice = useDb((s) => s.invoices[s.invoices.length - 1])
  const actingUserId = useDb((s) => s.actingUserId)
  const taxRate = useShop((s) => s.org.taxRate)
  // a shop that has not sold anything yet designs its receipt on an example
  const invoice = useMemo(() => lastInvoice ?? sampleInvoice(taxRate, actingUserId), [lastInvoice, taxRate, actingUserId])
  const [previewLang, setPreviewLang] = useState<Lang>(lang)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const toggle = (key: 'showEnglish' | 'showUnitNet' | 'showCashier' | 'showCustomer', label: string) => (
    <SwitchField key={key} label={label} checked={o[key]} onChange={(v) => set({ [key]: v })} on={m('rc.shown')} off={m('rc.hidden')} />
  )
  const qrHidden = o.blocks.some((b) => b.id === 'qr' && !b.visible)

  return (
    <div className="grid items-start gap-12 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="grid gap-12">
        <Card title={m('sec.receipt')}>
          <div className="grid items-start gap-x-8 gap-y-6 md:grid-cols-2">
            <div className="grid content-start gap-1.5">
              <span className="text-[13px] font-medium text-ink-2">{m('rc.paper')}</span>
              <Segmented
                value={String(o.width)}
                onChange={(v) => set({ width: v === '58' ? 58 : 80 })}
                className="w-full"
                options={[
                  { value: '80', label: m('rc.80') },
                  { value: '58', label: m('rc.58') }
                ]}
              />
            </div>
            {toggle('showEnglish', m('rc.english'))}
            {toggle('showUnitNet', m('rc.unitNet'))}
            {toggle('showCashier', m('rc.cashier'))}
            {toggle('showCustomer', m('rc.customer'))}
            <div />
            <Field label={m('rc.footerAr')} htmlFor="rc-f-ar">
              <TextInput id="rc-f-ar" value={o.footer.ar} onChange={(e) => set({ footer: { ...o.footer, ar: e.target.value } })} maxLength={60} />
            </Field>
            <Field label={m('rc.footerEn')} htmlFor="rc-f-en">
              <TextInput id="rc-f-en" dir="ltr" value={o.footer.en} onChange={(e) => set({ footer: { ...o.footer, en: e.target.value } })} maxLength={60} />
            </Field>
          </div>
        </Card>

        <Card
          title={m('rc.order')}
          aside={
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" icon={<Plus className="size-4" />} onClick={() => addTextBlock()}>
                {m('rc.addText')}
              </Button>
              {/* the owner's own text sections survive a reset of the order */}
              <Button size="sm" variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => set({ blocks: [...DEFAULT_BLOCKS, ...o.blocks.filter(isTextBlock)] })}>
                {m('reset')}
              </Button>
            </div>
          }
        >
          <p className="mb-3 text-xs text-ink-3">{m('rc.orderHint')}</p>
          <ol className="grid gap-2">
            {o.blocks.map((b, i) => {
              const fixed = FIXED_BLOCKS.includes(b.id)
              const words = isTextBlock(b) ? b.text : null
              return (
                <li
                  key={b.id}
                  draggable
                  onDragStart={(e) => {
                    setDragFrom(i)
                    e.dataTransfer.effectAllowed = 'move'
                  }}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setOver(i)
                  }}
                  onDragLeave={() => setOver((x) => (x === i ? null : x))}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (dragFrom !== null && dragFrom !== i) moveBlock(dragFrom, i)
                    setDragFrom(null)
                    setOver(null)
                  }}
                  onDragEnd={() => {
                    setDragFrom(null)
                    setOver(null)
                  }}
                  className={cn(
                    'flex flex-wrap items-center gap-2 rounded-lg border bg-field px-2.5 py-1.5 transition-colors',
                    over === i && dragFrom !== null && dragFrom !== i ? 'border-mada bg-mada-soft' : 'border-rule',
                    dragFrom === i && 'opacity-50',
                    !b.visible && 'bg-paper'
                  )}
                >
                  <GripVertical className="size-4 shrink-0 cursor-grab text-ink-3" aria-hidden="true" />
                  <span className={cn('min-w-[120px] flex-1 text-[13px] font-medium', b.visible ? 'text-ink' : 'text-ink-3 line-through')}>{words ? `${m('b.text')}${words.ar.trim() ? `: ${words.ar.trim().slice(0, 30)}` : ''}` : m(`b.${b.id as Exclude<typeof b.id, `text-${string}`>}`)}</span>
                  {!fixed && (
                    <>
                      <div className="flex overflow-hidden rounded-md border border-rule" role="radiogroup" aria-label={m('lb.align')}>
                        {(['right', 'center', 'left'] as const).map((a) => {
                          const Icon = a === 'right' ? AlignRight : a === 'center' ? AlignCenter : AlignLeft
                          return (
                            <button key={a} type="button" role="radio" aria-checked={b.align === a} title={m(`al.${a}`)} onClick={() => setBlock(b.id, { align: a })} className={cn('inline-flex size-7 items-center justify-center', b.align === a ? 'bg-rail text-on-rail' : 'text-ink-2 hover:bg-paper')}>
                              <Icon className="size-3.5" />
                            </button>
                          )
                        })}
                      </div>
                      <div className="flex overflow-hidden rounded-md border border-rule" role="radiogroup" aria-label={m('lb.fontSize')}>
                        {(['sm', 'md', 'lg'] as const).map((sz) => (
                          <button key={sz} type="button" role="radio" aria-checked={b.size === sz} onClick={() => setBlock(b.id, { size: sz })} className={cn('h-7 w-8 text-xs font-semibold', b.size === sz ? 'bg-rail text-on-rail' : 'text-ink-2 hover:bg-paper')}>
                            {sz === 'sm' ? 'ص' : sz === 'md' ? 'م' : 'ك'}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  <button type="button" onClick={() => setBlock(b.id, { visible: !b.visible })} className="inline-flex size-7 items-center justify-center rounded-md text-ink-2 hover:bg-paper-2" title={b.visible ? m('hide') : m('show')} aria-label={b.visible ? m('hide') : m('show')}>
                    {b.visible ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                  </button>
                  <button type="button" disabled={i === 0} onClick={() => moveBlock(i, i - 1)} className="inline-flex size-7 items-center justify-center rounded-md text-ink-2 hover:bg-paper-2 disabled:opacity-30" title={m('up')} aria-label={m('up')}>
                    <ChevronUp className="size-4" />
                  </button>
                  <button type="button" disabled={i === o.blocks.length - 1} onClick={() => moveBlock(i, i + 1)} className="inline-flex size-7 items-center justify-center rounded-md text-ink-2 hover:bg-paper-2 disabled:opacity-30" title={m('down')} aria-label={m('down')}>
                    <ChevronDown className="size-4" />
                  </button>
                  {words && isTextBlock(b) && (
                    <div className="grid w-full gap-2 border-t border-rule-soft pt-2 md:grid-cols-[1fr_1fr_auto]" onDragStart={(e) => e.stopPropagation()}>
                      <Field label={m('rc.textAr')} htmlFor={`${b.id}-ar`}>
                        <textarea id={`${b.id}-ar`} value={words.ar} rows={2} maxLength={200} onChange={(e) => setBlock(b.id, { text: { ...words, ar: e.target.value } })} className={cn(inputClass, 'h-auto resize-none py-2')} />
                      </Field>
                      <Field label={m('rc.textEn')} htmlFor={`${b.id}-en`} hint={m('rc.textHint')}>
                        <textarea id={`${b.id}-en`} dir="ltr" value={words.en} rows={2} maxLength={200} onChange={(e) => setBlock(b.id, { text: { ...words, en: e.target.value } })} className={cn(inputClass, 'h-auto resize-none py-2')} />
                      </Field>
                      <Button size="sm" variant="ghost" className="self-start text-owe" icon={<Trash2 className="size-4" />} onClick={() => removeBlock(b.id)}>
                        {m('rc.removeText')}
                      </Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
          {qrHidden && <p className="mt-3 text-xs text-warn">{m('rc.qrHint')}</p>}
        </Card>
      </div>
      <section className="grid gap-3 xl:sticky xl:top-0">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] font-medium text-ink-2">{m('rc.preview')}</span>
          <Segmented
            value={previewLang}
            onChange={setPreviewLang}
            options={[
              { value: 'ar', label: 'ع' },
              { value: 'en', label: 'EN' }
            ]}
          />
        </div>
        <div className="flex justify-center rounded-xl bg-paper-2 p-6">{invoice && <Receipt invoice={invoice} lang={previewLang} className="shadow-lift" />}</div>
      </section>
    </div>
  )
}

const snap = (v: number) => Math.round(v * 2) / 2
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

function LabelsSection() {
  const m = useMessages(SM)
  const { pick } = useI18n()
  const o = useShop((s) => s.label)
  const setLabel = useShop((s) => s.setLabel)
  const setEl = useShop((s) => s.setLabelElement)
  const addLabelText = useShop((s) => s.addLabelText)
  const removeLabelElement = useShop((s) => s.removeLabelElement)
  // the fixed parts first, then the text parts the owner added
  const els = [...FIXED_LABEL_ELS, ...(Object.keys(o.elements) as LabelEl[]).filter(isTextEl)]
  const customElements = Object.fromEntries(Object.entries(o.elements).filter(([k]) => isTextEl(k as LabelEl)))
  const products = useCatalog((s) => s.products)
  const [productId, setProductId] = useState(products[0]?.id ?? '')
  const [selected, setSelected] = useState<LabelEl | null>('name')
  const [printing, setPrinting] = useState(false)
  const product = products.find((p) => p.id === productId) ?? products[0]
  const unit = product?.units[0]
  const [w, h] = LABEL_MM[o.size]
  // the label fills the design box whatever its width (the box narrows on a small window)
  const canvasRef = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(372)
  useEffect(() => {
    const box = canvasRef.current
    if (!box) return
    const ro = new ResizeObserver(() => setRoom(Math.max(160, box.clientWidth - 48)))
    ro.observe(box)
    return () => ro.disconnect()
  }, [])
  const zoom = Math.min(2.6, room / (w * MM))
  const pxPerMm = MM * zoom
  const drag = useRef<{ el: LabelEl; kind: DragKind; x0: number; y0: number; start: LabelElement } | null>(null)
  const sel = selected ? o.elements[selected] : null

  // dragging and resizing on the design canvas, in millimetres snapped to 0.5
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current
      if (!d) return
      const [W, H] = LABEL_MM[useShop.getState().label.size]
      const dx = (e.clientX - d.x0) / pxPerMm
      const dy = (e.clientY - d.y0) / pxPerMm
      if (d.kind === 'move') setEl(d.el, { x: clamp(snap(d.start.x + dx), 0, W - d.start.w), y: clamp(snap(d.start.y + dy), 0, H - d.start.h) })
      else setEl(d.el, { w: clamp(snap(d.start.w + dx), 3, W - d.start.x), h: clamp(snap(d.start.h + dy), 2, H - d.start.y) })
    }
    const up = () => {
      drag.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [pxPerMm, setEl])

  useEffect(() => {
    if (!printing) return
    const id = setTimeout(() => {
      void printLabels(LABEL_MM[o.size][0], LABEL_MM[o.size][1]).finally(() => setPrinting(false))
    }, 60)
    return () => clearTimeout(id)
  }, [printing])

  const changeSize = (size: LabelSize) => {
    const [ow, oh] = LABEL_MM[o.size]
    const [nw, nh] = LABEL_MM[size]
    const sx = nw / ow
    const sy = nh / oh
    const elements = Object.fromEntries(
      (Object.keys(o.elements) as LabelEl[]).map((k) => {
        const e = o.elements[k]
        return [k, { ...e, x: snap(e.x * sx), y: snap(e.y * sy), w: snap(e.w * sx), h: snap(e.h * sy), size: Math.round(e.size * Math.min(sx, sy) * 2) / 2 }]
      })
    ) as Record<LabelEl, LabelElement>
    setLabel({ size, elements })
  }

  const nudge = (e: React.KeyboardEvent) => {
    if (!selected || !sel) return
    const step = e.shiftKey ? 2 : 0.5
    const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const d = delta[e.key]
    if (!d) return
    e.preventDefault()
    setEl(selected, { x: clamp(sel.x + d[0], 0, w - sel.w), y: clamp(sel.y + d[1], 0, h - sel.h) })
  }

  // a shop with no products yet designs its label on an example
  const sample = product && unit ? { name: pick(product.name), unit: pick(unit.name), price: fmtMoney(unit.price), code: unit.barcode ?? '' } : { name: m('lb.sampleName'), unit: m('lb.sampleUnit'), price: '6.50', code: '2000000000015' }
  const num = (key: 'x' | 'y' | 'w' | 'h', label: string) =>
    sel &&
    selected && (
      <Field key={key} label={label} htmlFor={`lb-${key}`}>
        <NumberInput
          id={`lb-${key}`}
          value={String(sel[key])}
          decimals={1}
          className="h-9"
          onValueChange={(v) => {
            const n = Number(v)
            if (Number.isNaN(n)) return
            const max = key === 'x' ? w - sel.w : key === 'y' ? h - sel.h : key === 'w' ? w - sel.x : h - sel.y
            setEl(selected, { [key]: clamp(n, key === 'w' ? 3 : key === 'h' ? 2 : 0, max) })
          }}
        />
      </Field>
    )

  return (
    // the fields get most of the room; the design box takes what is left, between 300 and 420 px
    <div className="grid items-start gap-10 xl:grid-cols-[minmax(0,1fr)_minmax(300px,420px)]">
      <Card
        title={m('sec.labels')}
        aside={
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setSelected(addLabelText())}>
              {m('lb.addText')}
            </Button>
            {/* the owner's own text parts survive a reset of the layout */}
            <Button size="sm" variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => setLabel({ elements: { ...defaultLabelLayout(o.size), ...customElements } })}>
              {m('lb.reset')}
            </Button>
          </div>
        }
      >
        <p className="mb-4 text-xs leading-relaxed text-ink-3">{m('lb.hint')}</p>
        <div className="grid items-start gap-x-8 gap-y-6 md:grid-cols-2">
          <Field label={m('lb.size')} htmlFor="lb-size">
            <select id="lb-size" value={o.size} onChange={(e) => changeSize(e.target.value as LabelSize)} className={inputClass}>
              {(Object.keys(LABEL_MM) as LabelSize[]).map((s) => (
                <option key={s} value={s}>
                  {LABEL_MM[s][0]} × {LABEL_MM[s][1]} mm
                </option>
              ))}
            </select>
          </Field>
          <Field label={m('lb.product')} htmlFor="lb-prod">
            <select id="lb-prod" value={product?.id ?? ''} onChange={(e) => setProductId(e.target.value)} className={inputClass}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {pick(p.name)}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="mt-5 grid gap-2">
          <span className="text-[13px] font-medium text-ink-2">{m('lb.elements')}</span>
          <div className="flex flex-wrap gap-1.5">
            {els.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setSelected(k)}
                aria-pressed={selected === k}
                className={cn('inline-flex h-8 max-w-[220px] items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium', selected === k ? 'border-rail bg-rail text-on-rail' : 'border-rule bg-field text-ink hover:bg-paper', !o.elements[k].visible && selected !== k && 'text-ink-3')}
              >
                {!o.elements[k].visible && <EyeOff className="size-3.5 shrink-0" />}
                <span className="truncate">{isTextEl(k) ? o.elements[k].text?.trim() || m('el.text') : m(`el.${k}`)}</span>
              </button>
            ))}
          </div>
        </div>

        {sel && selected ? (
          <div className="mt-6 grid gap-5 border-t border-rule-soft pt-6">
            {isTextEl(selected) && (
              <div className="grid items-end gap-3 md:grid-cols-[1fr_auto]">
                <Field label={m('lb.text')} htmlFor="lb-text">
                  <TextInput id="lb-text" value={sel.text ?? ''} maxLength={60} onChange={(e) => setEl(selected, { text: e.target.value })} />
                </Field>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-owe"
                  icon={<Trash2 className="size-4" />}
                  onClick={() => {
                    removeLabelElement(selected)
                    setSelected(null)
                  }}
                >
                  {m('lb.removeText')}
                </Button>
              </div>
            )}
            <div className="grid items-start gap-x-4 gap-y-3 md:grid-cols-2">
              <SwitchField label={isTextEl(selected) ? m('el.text') : m(`el.${selected}`)} checked={sel.visible} onChange={(v) => setEl(selected, { visible: v })} on={m('rc.shown')} off={m('rc.hidden')} />
              {selected === 'barcode' ? (
                <SwitchField label={m('lb.digits')} checked={o.showDigits} onChange={(v) => setLabel({ showDigits: v })} on={m('rc.shown')} off={m('rc.hidden')} />
              ) : (
                <div className="grid content-start gap-1.5">
                  <span className="text-[13px] font-medium text-ink-2">{m('lb.fontSize')}</span>
                  <div className="flex h-10 items-center gap-1.5">
                    <Button size="sm" className="size-9 shrink-0 px-0" onClick={() => setEl(selected, { size: Math.max(4, sel.size - 0.5) })} aria-label="−">
                      <Minus className="size-4" />
                    </Button>
                    <span className="num w-14 text-center text-sm font-semibold text-ink">{sel.size}pt</span>
                    <Button size="sm" className="size-9 shrink-0 px-0" onClick={() => setEl(selected, { size: Math.min(20, sel.size + 0.5) })} aria-label="+">
                      <Plus className="size-4" />
                    </Button>
                  </div>
                </div>
              )}
              {selected !== 'barcode' && (
                <div className="grid content-start gap-1.5 md:col-span-2">
                  <span className="text-[13px] font-medium text-ink-2">{m('lb.align')}</span>
                  <div className="flex items-center gap-2">
                    <Segmented
                      value={sel.align}
                      onChange={(v) => setEl(selected, { align: v })}
                      options={[
                        { value: 'right', label: m('al.right') },
                        { value: 'center', label: m('al.center') },
                        { value: 'left', label: m('al.left') }
                      ]}
                    />
                    <button type="button" aria-pressed={sel.bold} onClick={() => setEl(selected, { bold: !sel.bold })} className={cn('inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium', sel.bold ? 'border-rail bg-rail text-on-rail' : 'border-rule bg-field text-ink-2 hover:bg-paper')}>
                      <Bold className="size-4" />
                      {m('lb.bold')}
                    </button>
                  </div>
                </div>
              )}
            </div>
            <div>
              <span className="text-[13px] font-medium text-ink-2">{m('lb.pos')}</span>
              <div className="mt-1.5 grid grid-cols-4 gap-2">
                {num('x', 'X')}
                {num('y', 'Y')}
                {num('w', m('lb.w'))}
                {num('h', m('lb.h'))}
              </div>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-xs text-ink-3">{m('lb.pick')}</p>
        )}
      </Card>

      <section className="grid gap-3 xl:sticky xl:top-0">
        <span className="text-[13px] font-medium text-ink-2">{m('lb.canvas')}</span>
        <div
          ref={canvasRef}
          tabIndex={0}
          onKeyDown={nudge}
          className="flex items-center justify-center overflow-hidden rounded-xl bg-paper-2 p-6 outline-none focus-visible:ring-2 focus-visible:ring-mada/40"
          style={{ minHeight: `${h * pxPerMm + 32}px` }}
          onPointerDown={(e) => e.target === e.currentTarget && setSelected(null)}
        >
          <div style={{ zoom }}>
            {sample && (
              <BarcodeLabel
                {...sample}
                selected={selected}
                onElementPointerDown={(el, kind, e) => {
                  e.preventDefault()
                  setSelected(el)
                  drag.current = { el, kind, x0: e.clientX, y0: e.clientY, start: { ...useShop.getState().label.elements[el] } }
                }}
              />
            )}
          </div>
        </div>
        <p className="text-xs leading-relaxed text-ink-3">{m('lb.dragHint')}</p>
        <Button icon={<Printer className="size-4" />} onClick={() => setPrinting(true)}>
          {m('lb.test')}
        </Button>
      </section>
      {printing &&
        sample &&
        createPortal(
          <div className="print-only">
            <style>{`@media print { @page { size: ${w}mm ${h}mm; margin: 0 } }`}</style>
            <div className="print-area">
              <BarcodeLabel {...sample} />
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}

function DatesSection() {
  const m = useMessages(SM)
  const autoStart = useSettings((s) => s.autoStart)
  const mayChangeShop = useCan('settings')
  const { lang } = useI18n()
  const dateMode = useSettings((s) => s.dateMode)
  const setDateMode = useSettings((s) => s.setDateMode)
  const setLang = useSettings((s) => s.setLang)
  const theme = useSettings((s) => s.theme)
  const setTheme = useSettings((s) => s.setTheme)
  const zoom = useSettings((s) => s.zoom)
  const setZoom = (z: number) => useSettings.setState({ zoom: z })
  const now = useMemo(() => new Date(), [])
  return (
    <Card title={m('sec.dates')}>
      <div className="grid gap-10">
        <div className="grid gap-2">
          <span className="text-[13px] font-medium text-ink-2">{m('dt.mode')}</span>
          <div className="grid gap-3 md:grid-cols-2" role="radiogroup" aria-label={m('dt.mode')}>
            {(['gh', 'hg', 'g', 'h'] as DateMode[]).map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={dateMode === d}
                onClick={() => setDateMode(d)}
                className={cn('flex items-start gap-3 rounded-lg border-[1.5px] px-4 py-3.5 text-start', dateMode === d ? 'border-rail bg-select' : 'border-rule bg-field hover:bg-paper-2')}
              >
                <span className={cn('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border', dateMode === d ? 'border-rail bg-rail text-on-rail' : 'border-rule')}>{dateMode === d && <Check className="size-3" />}</span>
                <span>
                  <span className="block text-sm font-semibold text-ink">{m(`dt.${d}`)}</span>
                  <span className="block text-xs text-ink-2">{fmtLongDate(now, lang, d, true)}</span>
                </span>
              </button>
            ))}
          </div>
          <p className="text-xs text-ink-3">{m('dt.hijriNote')}</p>
        </div>
        <div className="grid max-w-xs gap-1.5">
          <span className="text-[13px] font-medium text-ink-2">{m('dt.lang')}</span>
          <Segmented
            value={lang}
            onChange={setLang}
            options={[
              { value: 'ar', label: 'العربية' },
              { value: 'en', label: 'English' }
            ]}
          />
        </div>
        <div className="grid max-w-xs gap-1.5">
          <span className="text-[13px] font-medium text-ink-2">{m('dt.theme')}</span>
          <Segmented
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'light', label: m('dt.light') },
              { value: 'dark', label: m('dt.dark') }
            ]}
          />
        </div>
        {/* the whole window smaller or larger (owner, 2026-11-28); only the desktop app can zoom its window */}
        {hasDatabase && (
          <div className="grid max-w-xs gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{m('dt.zoom')}</span>
            <Segmented
              value={String(zoom)}
              onChange={(v) => setZoom(Number(v))}
              options={[
                { value: '0.9', label: '90%' },
                { value: '1', label: '100%' },
                { value: '1.1', label: '110%' }
              ]}
            />
            <p className="text-xs leading-relaxed text-ink-3">{m('dt.zoomHint')}</p>
          </div>
        )}
        {hasDatabase && mayChangeShop && (
          <div className="max-w-md">
            <SwitchField label={m('dt.autoStart')} checked={autoStart} onChange={(v) => useSettings.setState({ autoStart: v })} on={m('dt.autoStartOn')} off={m('dt.autoStartOff')} hint={m('dt.autoStartHint')} />
          </div>
        )}
      </div>
    </Card>
  )
}

const PERMS: { key: string; roles: Role[] }[] = [
  { key: 'p.sell', roles: ['owner', 'cashier'] },
  { key: 'p.discount', roles: ['owner', 'cashier'] },
  { key: 'p.belowMin', roles: ['owner'] },
  { key: 'p.cost', roles: ['owner'] },
  { key: 'p.editInvoice', roles: ['owner'] },
  { key: 'p.returns', roles: ['owner', 'cashier'] },
  { key: 'p.products', roles: ['owner', 'inventory'] },
  { key: 'p.stock', roles: ['owner', 'inventory'] },
  { key: 'p.purchases', roles: ['owner', 'inventory'] },
  { key: 'p.accounts', roles: ['owner'] },
  { key: 'p.expenses', roles: ['owner', 'cashier'] },
  { key: 'p.closing', roles: ['owner', 'cashier'] },
  { key: 'p.reports', roles: ['owner'] },
  { key: 'p.settings', roles: ['owner'] }
]

function UsersSection() {
  const m = useMessages(SM)
  const { t } = useI18n()
  const roles: Role[] = ['owner', 'cashier', 'inventory']
  return (
    <div className="grid gap-12">
      {hasDatabase ? (
        <UsersCard Card={Card} />
      ) : (
      <Card title={m('us.title')}>
        <ul className="grid">
          {allUsers().map((u) => (
            <li key={u.id} className="flex items-center gap-4 border-b border-rule-soft py-3.5 last:border-b-0">
              <span className="flex size-9 items-center justify-center rounded-full bg-paper-2 text-sm font-semibold text-rail-ink">{u.name.slice(0, 1)}</span>
              <span className="flex-1 text-sm font-medium text-ink">{u.name}</span>
              <Badge tone={u.role === 'owner' ? 'rail' : 'neutral'}>{t(`role.${u.role}`)}</Badge>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-ink-3">{m('us.later')}</p>
      </Card>
      )}
      <Card title={m('us.matrix')}>
        <table className="w-full text-[13px]">
          <thead className="text-xs text-ink-3">
            <tr className="border-b border-rule">
              <th className="py-3 text-start font-medium" />
              {roles.map((r) => (
                <th key={r} className="w-28 py-3 text-center font-medium">
                  {t(`role.${r}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERMS.map((p) => (
              <tr key={p.key} className="border-b border-rule-soft last:border-b-0">
                <td className="py-3 text-ink">{m(p.key as 'p.sell')}</td>
                {roles.map((r) => (
                  <td key={r} className="py-3 text-center">
                    {p.roles.includes(r) ? <Check className="mx-auto size-4 text-cash" /> : <Minus className="mx-auto size-4 text-ink-3" />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  )
}

function BackupSection() {
  const m = useMessages(SM)
  const [password, setPassword] = useState('')
  if (hasDatabase) return <BackupCards Card={Card} />
  return (
    <div className="grid gap-12">
      <Card title={m('bk.create')}>
        <p className="text-xs leading-relaxed text-ink-2">{m('bk.createHint')}</p>
        <div className="mt-6 grid max-w-md gap-4">
          <Field label={m('bk.password')} htmlFor="bk-pass">
            <TextInput id="bk-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          </Field>
          <Button variant="primary" icon={<Archive className="size-4" />} onClick={() => toast(m('bk.later'), 'info')}>
            {m('bk.create')}
          </Button>
        </div>
      </Card>
      <Card title={m('bk.restore')}>
        <p className="text-xs leading-relaxed text-ink-2">{m('bk.restoreHint')}</p>
        <Button className="mt-6" icon={<Upload className="size-4" />} onClick={() => toast(m('bk.later'), 'info')}>
          {m('bk.pick')}
        </Button>
      </Card>
    </div>
  )
}
