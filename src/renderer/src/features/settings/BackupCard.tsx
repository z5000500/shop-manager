import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Archive, CircleAlert, CircleCheck, FolderOpen, History, Upload } from 'lucide-react'
import type { BackupFileInfo, BackupRow } from '../../../../shared/api'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { defineMessages, useMessages } from '@/lib/i18n/messages'
import { normalizeArabic } from '@/lib/arabic'
import { call, errorText } from '@/lib/bridge'
import { fmtLongDate, fmtTime } from '@/lib/format'
import { lastGoodBackup, useBackups } from '@/store/backup'
import { useSettings } from '@/store/settings'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, TextInput } from '@/components/ui/Input'
import { toast } from '@/components/ui/Toast'

export const BKM = defineMessages({
  auto: ['النسخة التلقائية', 'Automatic copy'],
  autoHint: ['يحفظ البرنامج نسخة كاملة من بيانات المحل على هذا الجهاز كل 24 ساعة، وكل نسخة جديدة تحل محل السابقة. هذه النسخة تحميك من خطأ في البيانات، لا من تلف الجهاز أو سرقته: لذلك احفظ نسخة مشفّرة على فلاشة من وقت لآخر.', 'The app keeps a full copy of the shop’s data on this computer every 24 hours; each new copy replaces the last. It protects you from a mistake in the data, not from a broken or stolen computer: so keep a password copy on a USB stick from time to time.'],
  last: ['آخر نسخة سليمة', 'Last sound copy'],
  never: ['لم تُحفظ نسخة بعد. تُحفظ الأولى بعد دقيقة من فتح البرنامج.', 'No copy yet. The first one is made a minute after the app opens.'],
  failed: ['آخر محاولة للنسخ فشلت. اضغط «انسخ الآن»، وإن تكرر ذلك فافحص مساحة القرص.', 'The last copy failed. Press “Copy now”; if it keeps failing, check the disk space.'],
  now: ['انسخ الآن', 'Copy now'],
  nowDone: ['حُفظت نسخة جديدة', 'A new copy was saved'],
  nowFailed: ['تعذّر حفظ النسخة', 'The copy could not be saved'],
  folder: ['مكان النسخ', 'Where copies are kept'],
  kept: ['النسخ المحفوظة على هذا الجهاز', 'Copies kept on this computer'],
  'k.daily': ['النسخة التلقائية', 'Automatic copy'],
  'k.manual': ['نسخة مشفّرة بكلمة مرور', 'Password backup'],
  'k.before-delete': ['قبل حذف حساب المحل', 'Before the shop was erased'],
  'k.before-upgrade': ['قبل تحديث قاعدة البيانات', 'Before a database upgrade'],
  'k.before-restore': ['قبل استعادة نسخة', 'Before a restore'],
  missing: ['الملف غير موجود', 'File is gone'],
  bad: ['غير سليمة', 'Not sound'],
  restoreThis: ['استعادة', 'Restore'],

  create: ['إنشاء نسخة احتياطية مشفّرة', 'Create an encrypted backup'],
  createHint: ['ملف واحد يحوي كل بيانات المحل، مشفّر بكلمة مرور تختارها. احفظه على فلاشة أو أرسله لنفسك. بدون كلمة المرور لا يمكن فتحه أبدًا، فاكتبها في مكان آمن.', 'One file with all of the shop’s data, locked with a password you choose. Keep it on a USB stick or send it to yourself. Without the password it can never be opened, so write it down somewhere safe.'],
  password: ['كلمة مرور النسخة', 'Backup password'],
  again: ['أعد كتابتها', 'Type it again'],
  short: ['4 أحرف على الأقل', 'At least 4 characters'],
  differs: ['الكلمتان غير متطابقتين', 'The two do not match'],
  created: ['حُفظت النسخة وفُحصت: {file}', 'Backup saved and checked: {file}'],

  restore: ['استعادة نسخة احتياطية', 'Restore a backup'],
  restoreHint: ['كلمة المرور الخاطئة أو الملف التالف لا يغيّران شيئًا. قبل الاستعادة يحفظ البرنامج نسخة من البيانات الحالية.', 'A wrong password or a damaged file changes nothing. Before restoring, the app keeps a copy of the current data.'],
  pick: ['اختيار ملف النسخة', 'Choose backup file'],
  rTitle: ['استعادة النسخة', 'Restore this copy'],
  rShop: ['المحل', 'Shop'],
  rDate: ['تاريخ النسخة', 'Made on'],
  rWarn: ['تحل هذه النسخة محل كل بيانات المحل الحالية: كل ما سُجّل بعد تاريخها لن يظهر. تُحفظ البيانات الحالية في مجلد النسخ، ثم يبدأ البرنامج من جديد.', 'This copy takes the place of all the shop’s current data: everything recorded after its date will be gone from the screens. The current data is kept in the backups folder, then the app starts again.'],
  rWarnNew: ['يبدأ هذا المحل من النسخة الاحتياطية، ثم يطلب البرنامج الدخول بمستخدمي تلك النسخة.', 'This shop will start from the backup; the app then asks you to sign in with that backup’s users.'],
  rNewer: ['هذه النسخة من إصدار أحدث من البرنامج. حدّث البرنامج ثم استعدها.', 'This backup was made by a newer version of the app. Update the app, then restore it.'],
  rPassword: ['كلمة مرور النسخة', 'Backup password'],
  rWord: ['اكتب كلمة «متأكد» للمتابعة', 'Type “confirmed” to go on'],
  rGo: ['استعادة الآن', 'Restore now'],
  rBusy: ['جارٍ الاستعادة…', 'Restoring…']
})

type CardProps = { title: string; children: ReactNode; aside?: ReactNode }
const CONFIRM = ['متأكد', 'confirmed'].map(normalizeArabic)
const mb = (bytes: number) => `${(bytes / 1_048_576).toFixed(bytes < 10_485_760 ? 1 : 0)} MB`

/** Settings → «النسخ الاحتياطي» (owner only): the automatic copy, a password file to carry away, and restoring */
export function BackupCards({ Card }: { Card: (p: CardProps) => ReactNode }) {
  const m = useMessages(BKM)
  const { lang } = useI18n()
  const dateMode = useSettings((s) => s.dateMode)
  const rows = useBackups((s) => s.rows)
  const folder = useBackups((s) => s.folder)
  const refresh = useBackups((s) => s.refresh)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const [busy, setBusy] = useState(false)
  const [restoring, setRestoring] = useState<{ file?: BackupFileInfo; local?: BackupRow } | null>(null)

  useEffect(() => {
    refresh().catch((e) => toast(errorText(e), 'warn'))
  }, [refresh])

  const good = lastGoodBackup(rows)
  const lastTry = rows.find((b) => b.kind === 'daily')
  const local = rows.filter((b) => b.kind !== 'manual')
  const when = (iso: string) => `${fmtLongDate(iso, lang, dateMode)} · ${fmtTime(iso, lang)}`

  const copyNow = async () => {
    if (busy) return
    setBusy(true)
    try {
      const r = await call('backup.daily', undefined)
      toast(r.ok ? m('nowDone') : m('nowFailed'), r.ok ? 'ok' : 'warn')
      await refresh()
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      setBusy(false)
    }
  }

  const create = async () => {
    if (password.length < 4 || password !== again) return setShowErrors(true)
    if (busy) return
    setBusy(true)
    try {
      const r = await call('backup.create', { password })
      if (r) {
        toast(m('created', { file: r.file }))
        setPassword('')
        setAgain('')
        setShowErrors(false)
        await refresh()
      }
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      setBusy(false)
    }
  }

  const pick = async () => {
    try {
      const file = await call('backup.pick', undefined)
      if (file) setRestoring({ file })
    } catch (e) {
      toast(errorText(e), 'warn')
    }
  }

  return (
    <div className="grid gap-12">
      <Card
        title={m('auto')}
        aside={
          <Button size="sm" icon={<History className="size-4" />} disabled={busy} onClick={() => void copyNow()}>
            {m('now')}
          </Button>
        }
      >
        <p className="max-w-3xl text-xs leading-relaxed text-ink-2">{m('autoHint')}</p>
        <div className={cn('mt-5 flex items-start gap-3 border-s-4 px-4 py-3 text-[13px]', lastTry && !lastTry.ok ? 'border-owe-line bg-owe-soft' : good ? 'border-cash-line bg-cash-soft' : 'border-rule bg-paper-2')}>
          {lastTry && !lastTry.ok ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-owe" /> : <CircleCheck className={cn('mt-0.5 size-4 shrink-0', good ? 'text-cash' : 'text-ink-3')} />}
          <div className="min-w-0 text-ink">
            {lastTry && !lastTry.ok ? m('failed') : good ? `${m('last')}: ${when(good.at)}` : m('never')}
            {lastTry && !lastTry.ok && good && <div className="mt-1 text-xs text-ink-2">{`${m('last')}: ${when(good.at)}`}</div>}
          </div>
        </div>
        {folder && (
          <p className="mt-4 flex items-center gap-2 text-xs text-ink-3">
            <FolderOpen className="size-4 shrink-0" />
            {m('folder')}:
            <bdi dir="ltr" className="break-all text-ink-2">
              {folder}
            </bdi>
          </p>
        )}
        {local.length > 0 && (
          <>
            <h3 className="mb-2 mt-8 text-[15px] font-semibold text-ink">{m('kept')}</h3>
            <ul className="grid">
              {local.map((b) => (
                <li key={b.id} className="flex items-center gap-4 border-b border-rule-soft py-3 text-[13px] last:border-b-0">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-ink">{m(`k.${b.kind}`)}</span>
                    <span className="block text-xs text-ink-3">
                      {when(b.at)} · <span className="num">{mb(b.size)}</span>
                      {!b.exists ? ` · ${m('missing')}` : !b.ok ? ` · ${m('bad')}` : ''}
                    </span>
                  </span>
                  <Button size="sm" disabled={!b.exists || !b.ok} onClick={() => setRestoring({ local: b })}>
                    {m('restoreThis')}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card title={m('create')}>
        <p className="max-w-3xl text-xs leading-relaxed text-ink-2">{m('createHint')}</p>
        <div className="mt-6 grid max-w-xl items-start gap-4 sm:grid-cols-2">
          <Field label={m('password')} htmlFor="bk-pass" error={showErrors && password.length < 4 ? m('short') : undefined}>
            <TextInput id="bk-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className={cn(showErrors && password.length < 4 && 'border-owe')} />
          </Field>
          <Field label={m('again')} htmlFor="bk-again" error={showErrors && password.length >= 4 && password !== again ? m('differs') : undefined}>
            <TextInput id="bk-again" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" className={cn(showErrors && password !== again && 'border-owe')} />
          </Field>
        </div>
        <Button variant="primary" className="mt-5" icon={<Archive className="size-4" />} disabled={busy} onClick={() => void create()}>
          {m('create')}
        </Button>
      </Card>

      <Card title={m('restore')}>
        <p className="max-w-3xl text-xs leading-relaxed text-ink-2">{m('restoreHint')}</p>
        <Button className="mt-6" icon={<Upload className="size-4" />} onClick={() => void pick()}>
          {m('pick')}
        </Button>
      </Card>

      <RestoreDialog target={restoring} onClose={() => setRestoring(null)} />
    </div>
  )
}

/**
 * The last question before a restore: which copy, its password when it is a
 * carried file, and the word «متأكد». Also used by the first-run steps, where
 * a new computer starts from a backup (firstRun: nothing is there to lose).
 */
export function RestoreDialog({ target, onClose, firstRun }: { target: { file?: BackupFileInfo; local?: BackupRow } | null; onClose: () => void; firstRun?: boolean }) {
  const m = useMessages(BKM)
  const { t, lang } = useI18n()
  const dateMode = useSettings((s) => s.dateMode)
  const [password, setPassword] = useState('')
  const [word, setWord] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const going = useRef(false)

  useEffect(() => {
    setPassword('')
    setWord('')
    setError('')
    setBusy(false)
    going.current = false
  }, [target])

  if (!target) return null
  const { file, local } = target
  const at = file?.createdAt ?? local?.at ?? ''
  const wordOk = firstRun || CONFIRM.includes(normalizeArabic(word))
  const ready = wordOk && (local ? true : password.length > 0 && !file?.newer)

  const go = async () => {
    if (!ready || going.current) return
    going.current = true
    setBusy(true)
    setError('')
    try {
      // the app starts again by itself once the copy is in place
      await call('backup.restore', local ? { localId: local.id } : { file: file!.file, password })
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
      title={m('rTitle')}
      width="max-w-lg"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant={firstRun ? 'primary' : 'danger'} disabled={!ready || busy} onClick={() => void go()}>
            {busy ? m('rBusy') : m('rGo')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <dl className="grid gap-2.5 border-b border-rule-soft pb-5 text-sm">
          {file?.shop && (
            <div className="flex justify-between gap-4">
              <dt className="text-ink-2">{m('rShop')}</dt>
              <dd className="font-medium text-ink">{file.shop}</dd>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <dt className="text-ink-2">{m('rDate')}</dt>
            <dd className="font-medium text-ink">{at ? `${fmtLongDate(at, lang, dateMode)} · ${fmtTime(at, lang)}` : '—'}</dd>
          </div>
          {local && (
            <div className="flex justify-between gap-4">
              <dt className="text-ink-2">{m('kept')}</dt>
              <dd className="font-medium text-ink">{m(`k.${local.kind}`)}</dd>
            </div>
          )}
        </dl>
        {file?.newer ? (
          <p className="border-s-4 border-owe-line bg-owe-soft px-4 py-3 text-[13px] leading-relaxed text-ink">{m('rNewer')}</p>
        ) : (
          <p className={cn('border-s-4 px-4 py-3 text-[13px] leading-relaxed text-ink', firstRun ? 'border-mada-line bg-mada-soft' : 'border-owe-line bg-owe-soft')}>{firstRun ? m('rWarnNew') : m('rWarn')}</p>
        )}
        {file && !file.newer && (
          <Field label={m('rPassword')} htmlFor="rs-pass">
            <TextInput id="rs-pass" type="password" autoFocus autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} className={cn(error && 'border-owe')} />
          </Field>
        )}
        {!firstRun && !file?.newer && (
          <Field label={m('rWord')} htmlFor="rs-word">
            <TextInput id="rs-word" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />
          </Field>
        )}
        {error && (
          <p className="text-sm text-owe" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
