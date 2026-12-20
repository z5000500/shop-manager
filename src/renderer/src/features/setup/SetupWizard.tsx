import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ImagePlus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { call, errorText } from '@/lib/bridge'
import { parseFixed } from '@/lib/money'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { Button } from '@/components/ui/Button'
import { Field, NumberInput, TextInput, inputClass } from '@/components/ui/Input'
import { Segmented } from '@/components/ui/Segmented'
import { Mark } from '@/components/shell/Mark'
import type { BackupFileInfo } from '../../../../shared/api'
import { RestoreDialog } from '@/features/settings/BackupCard'
import { STM } from './messages'

const STEPS = ['shop', 'tax', 'owner'] as const
type Step = (typeof STEPS)[number]

/** a logo is kept inside the database, so it is made small first */
async function smallImage(file: File, max = 360): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise<void>((ok, fail) => {
      img.onload = () => ok()
      img.onerror = () => fail(new Error('image'))
      img.src = url
    })
    const k = Math.min(1, max / Math.max(img.width, img.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.width * k))
    canvas.height = Math.max(1, Math.round(img.height * k))
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * The first time the app opens for a new shop: its details as they print on
 * invoices, its VAT rate and end of day, and the owner's name and password.
 * Everything here can be changed later from Settings.
 */
export function SetupWizard({ onDone }: { onDone: () => void }) {
  const { lang, dir } = useI18n()
  const m = useMessages(STM)
  const setLang = useSettings((s) => s.setLang)
  const [step, setStep] = useState<Step>('shop')
  const [nameAr, setNameAr] = useState('')
  const [nameEn, setNameEn] = useState('')
  const [vat, setVat] = useState('')
  const [cr, setCr] = useState('')
  const [phone, setPhone] = useState('')
  const [addrAr, setAddrAr] = useState('')
  const [logo, setLogo] = useState<string | undefined>()
  const [rate, setRate] = useState('15')
  const [closing, setClosing] = useState('00:00')
  const [owner, setOwner] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [usePassword, setUsePassword] = useState<'yes' | 'no'>('yes')
  const [showErrors, setShowErrors] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const [backup, setBackup] = useState<BackupFileInfo | null>(null)
  const i = STEPS.indexOf(step)
  const Next = dir === 'rtl' ? ArrowLeft : ArrowRight
  const Back = dir === 'rtl' ? ArrowRight : ArrowLeft

  const vatOk = vat === '' || /^\d{15}$/.test(vat)
  const rateValue = parseFixed(rate, 2)
  const rateOk = rateValue !== null && rateValue >= 0 && rateValue <= 10_000
  const passwordOk = usePassword === 'no' || (password.length >= 4 && password === again)
  const stepOk: Record<Step, boolean> = { shop: !!nameAr.trim() && vatOk, tax: rateOk && /^([01]\d|2[0-3]):[0-5]\d$/.test(closing), owner: !!owner.trim() && passwordOk }

  const next = async () => {
    setError('')
    if (!stepOk[step]) return setShowErrors(true)
    setShowErrors(false)
    if (i < STEPS.length - 1) return setStep(STEPS[i + 1])
    setBusy(true)
    try {
      const info = await call('setup.finish', {
        name: { ar: nameAr.trim(), en: nameEn.trim() },
        vatNumber: vat,
        crNumber: cr || undefined,
        phones: phone ? [phone] : [],
        address: { ar: addrAr.trim(), en: '' },
        // 15.00 % is kept as 1500 basis points
        taxRate: rateValue ?? 1500,
        closingTime: closing,
        logo,
        ownerName: owner.trim(),
        password: usePassword === 'yes' ? password : undefined
      })
      useSession.getState().setInfo(info)
      onDone()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div dir={dir} className="flex h-full items-center justify-center overflow-y-auto bg-paper p-6">
      <div className="w-full max-w-[720px] rounded-2xl bg-sheet px-10 py-9 shadow-pop">
        <div className="flex items-center gap-3.5">
          <Mark className="size-11 shrink-0 text-rail-ink" />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold text-ink">{m('title')}</h1>
            <p className="text-[13px] text-ink-2">{m('sub')}</p>
          </div>
          <Segmented
            value={lang}
            onChange={setLang}
            options={[
              { value: 'ar', label: 'العربية' },
              { value: 'en', label: 'English' }
            ]}
          />
        </div>

        <ol className="mt-7 grid grid-cols-3 gap-3" aria-label={m('title')}>
          {STEPS.map((s, k) => (
            <li key={s} className={cn('border-t-[3px] pt-2.5 text-[13px]', k <= i ? 'border-rail font-semibold text-ink' : 'border-rule text-ink-3')} aria-current={k === i ? 'step' : undefined}>
              <span className="num">{k + 1}</span> · {m(`step.${s}`)}
            </li>
          ))}
        </ol>

        <div className="mt-7 min-h-[300px]">
          {step === 'shop' && (
            <div className="grid items-start gap-x-5 gap-y-4 sm:grid-cols-2">
              <Field label={m('nameAr')} htmlFor="su-name-ar" error={showErrors && !nameAr.trim() ? m('needName') : undefined}>
                <TextInput id="su-name-ar" autoFocus value={nameAr} onChange={(e) => setNameAr(e.target.value)} maxLength={120} className={cn(showErrors && !nameAr.trim() && 'border-owe')} />
              </Field>
              <Field label={m('nameEn')} htmlFor="su-name-en">
                <TextInput id="su-name-en" dir="ltr" value={nameEn} onChange={(e) => setNameEn(e.target.value)} maxLength={120} />
              </Field>
              <Field label={m('vat')} hint={m('vatHint')} htmlFor="su-vat" error={showErrors && !vatOk ? m('vatBad') : undefined}>
                <TextInput id="su-vat" dir="ltr" inputMode="numeric" value={vat} onChange={(e) => setVat(e.target.value.replace(/\D/g, '').slice(0, 15))} className={cn('num', showErrors && !vatOk && 'border-owe')} />
              </Field>
              <Field label={m('cr')} htmlFor="su-cr">
                <TextInput id="su-cr" dir="ltr" inputMode="numeric" value={cr} onChange={(e) => setCr(e.target.value.replace(/\D/g, '').slice(0, 20))} className="num" />
              </Field>
              <Field label={m('phone')} htmlFor="su-phone">
                <TextInput id="su-phone" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+ ]/g, '').slice(0, 30))} className="num" />
              </Field>
              <Field label={m('address')} htmlFor="su-addr">
                <TextInput id="su-addr" value={addrAr} onChange={(e) => setAddrAr(e.target.value)} maxLength={300} />
              </Field>
              <div className="sm:col-span-2">
                <span className="text-[13px] font-medium text-ink-2">{m('logo')}</span>
                <div className="mt-2 flex items-center gap-4">
                  <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-rule bg-field">{logo ? <img src={logo} alt="" className="size-full object-contain" /> : <ImagePlus className="size-6 text-ink-3" />}</span>
                  <input
                    ref={file}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) smallImage(f).then(setLogo).catch(() => setError(m('logoBad')))
                    }}
                  />
                  <Button size="sm" onClick={() => file.current?.click()}>
                    {m('logoPick')}
                  </Button>
                  {logo && (
                    <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => setLogo(undefined)}>
                      {m('logoRemove')}
                    </Button>
                  )}
                  <span className="text-xs text-ink-3">{m('logoHint')}</span>
                </div>
              </div>
            </div>
          )}

          {step === 'tax' && (
            <div className="grid max-w-md gap-5">
              <Field label={m('rate')} hint={m('rateHint')} htmlFor="su-rate" error={showErrors && !rateOk ? m('rateBad') : undefined}>
                <NumberInput id="su-rate" autoFocus value={rate} onValueChange={setRate} suffix="%" />
              </Field>
              <Field label={m('closing')} hint={m('closingHint')} htmlFor="su-closing">
                <input id="su-closing" type="time" value={closing} onChange={(e) => setClosing(e.target.value)} className={cn(inputClass, 'num')} />
              </Field>
            </div>
          )}

          {step === 'owner' && (
            <div className="grid max-w-md gap-5">
              <Field label={m('owner')} htmlFor="su-owner" error={showErrors && !owner.trim() ? m('needOwner') : undefined}>
                <TextInput id="su-owner" autoFocus value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={120} className={cn(showErrors && !owner.trim() && 'border-owe')} />
              </Field>
              <div className="grid gap-2">
                <span className="text-[13px] font-medium text-ink-2">{m('signIn')}</span>
                <Segmented
                  value={usePassword}
                  onChange={setUsePassword}
                  className="w-full"
                  options={[
                    { value: 'yes', label: m('withPassword') },
                    { value: 'no', label: m('noPassword') }
                  ]}
                />
                <p className="text-xs leading-relaxed text-ink-3">{usePassword === 'yes' ? m('withPasswordHint') : m('noPasswordHint')}</p>
              </div>
              {usePassword === 'yes' && (
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  <Field label={m('password')} htmlFor="su-pass" error={showErrors && password.length < 4 ? m('passwordShort') : undefined}>
                    <TextInput id="su-pass" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={cn(showErrors && password.length < 4 && 'border-owe')} />
                  </Field>
                  <Field label={m('again')} htmlFor="su-again" error={showErrors && password.length >= 4 && password !== again ? m('passwordDiffers') : undefined}>
                    <TextInput id="su-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={cn(showErrors && password !== again && 'border-owe')} />
                  </Field>
                </div>
              )}
            </div>
          )}
        </div>

        {error && (
          <p className="mt-2 text-sm text-owe" role="alert">
            {error}
          </p>
        )}
        <div className="mt-6 flex items-center gap-3 border-t border-rule-soft pt-6">
          <p className="flex-1 text-xs text-ink-3">
            {m('later')}{' '}
            {step === 'shop' && (
              <button
                type="button"
                className="font-medium text-mada hover:underline"
                onClick={() =>
                  call('backup.pick', undefined)
                    .then((f) => f && setBackup(f))
                    .catch((e) => setError(errorText(e)))
                }
              >
                {m('haveBackup')}
              </button>
            )}
          </p>
          {i > 0 && (
            <Button icon={<Back className="size-4" />} onClick={() => setStep(STEPS[i - 1])} disabled={busy}>
              {m('back')}
            </Button>
          )}
          <Button variant="primary" onClick={() => void next()} disabled={busy} icon={i === STEPS.length - 1 ? <Check className="size-4" /> : undefined}>
            {i === STEPS.length - 1 ? m('finish') : m('next')}
            {i < STEPS.length - 1 && <Next className="size-4" />}
          </Button>
        </div>
      </div>
      <RestoreDialog target={backup && { file: backup }} onClose={() => setBackup(null)} firstRun />
    </div>
  )
}
