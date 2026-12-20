import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, LockKeyhole } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { errorText } from '@/lib/bridge'
import { westernDigits } from '@/lib/money'
import { useSession } from '@/store/session'
import { Button } from '@/components/ui/Button'
import { NumberPad } from '@/components/ui/NumberPad'
import { inputClass } from '@/components/ui/Input'
import { Mark } from '@/components/shell/Mark'
import { AUM } from './messages'

/**
 * Who is working? The owner types a password, cashiers and stock keepers a
 * PIN (owner's decision 4). Shown when the app starts and whenever the screen
 * is locked; onDone runs once someone is in.
 */
export function SignInScreen({ onDone, overlay }: { onDone?: () => void; overlay?: boolean }) {
  const { t, pick, dir } = useI18n()
  const m = useMessages(AUM)
  const info = useSession((s) => s.info)
  const signIn = useSession((s) => s.signIn)
  const users = info?.users ?? []
  const [userId, setUserId] = useState<string | null>(users.length === 1 ? users[0].id : null)
  const [secret, setSecret] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const user = users.find((u) => u.id === userId)
  const usesPin = user?.secret === 'pin'
  const BackIcon = dir === 'rtl' ? ArrowRight : ArrowLeft
  const shopName = info ? pick(info.shop.name).trim() : ''

  useEffect(() => {
    setSecret('')
    setError('')
    if (user) requestAnimationFrame(() => field.current?.focus())
  }, [userId]) // eslint-disable-line react-hooks/exhaustive-deps

  const ready = !!user && (usesPin ? /^\d{4,6}$/.test(secret) : secret.length > 0)
  const enter = async () => {
    if (!user || !ready || busy) return
    setBusy(true)
    setError('')
    try {
      await signIn(user.id, secret)
      onDone?.()
    } catch (e) {
      setError(errorText(e))
      setSecret('')
      field.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div dir={dir} className={cn('flex items-center justify-center bg-paper p-6', overlay ? 'fixed inset-0 z-[70]' : 'h-full')}>
      <div className="w-full max-w-[440px] rounded-2xl bg-sheet px-9 py-9 shadow-pop">
        <div className="flex items-center gap-3.5">
          {info?.shop.logo ? <img src={info.shop.logo} alt="" className="size-12 shrink-0 rounded-xl bg-white object-contain p-0.5" /> : <Mark className="size-11 shrink-0 text-rail-ink" />}
          <div className="min-w-0">
            <div className="truncate text-xl font-semibold text-ink">{shopName || t('app.name')}</div>
            <div className="flex items-center gap-1.5 text-xs text-ink-3">
              {overlay && <LockKeyhole className="size-3.5" />}
              {overlay ? m('locked') : shopName ? t('app.name') : 'Shop Manager'}
            </div>
          </div>
        </div>

        {!user ? (
          <div className="mt-8">
            <h1 className="text-lg font-semibold text-ink">{m('who')}</h1>
            <p className="mt-1 text-[13px] text-ink-2">{m('whoHint')}</p>
            <ul className="mt-5 grid max-h-[46vh] gap-2 overflow-y-auto">
              {users.map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    onClick={() => setUserId(u.id)}
                    className="flex w-full items-center gap-3.5 rounded-xl border border-rule bg-field px-4 py-3 text-start transition-colors hover:border-rule-strong hover:bg-paper-2"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-paper-2 text-sm font-semibold text-rail-ink">{u.name.slice(0, 1)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-ink">{u.name}</span>
                      <span className="block text-xs text-ink-3">{t(`role.${u.role}`)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <form
            className="mt-8"
            onSubmit={(e) => {
              e.preventDefault()
              void enter()
            }}
          >
            <div className="flex items-center gap-3.5">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-paper-2 text-base font-semibold text-rail-ink">{user.name.slice(0, 1)}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-lg font-semibold text-ink">{user.name}</div>
                <div className="text-xs text-ink-3">{t(`role.${user.role}`)}</div>
              </div>
              {users.length > 1 && (
                <Button size="sm" variant="ghost" icon={<BackIcon className="size-4" />} onClick={() => setUserId(null)}>
                  {m('other')}
                </Button>
              )}
            </div>

            {user.secret === 'none' ? (
              <p className="mt-6 border-s-4 border-warn-line bg-warn-soft px-4 py-3 text-[13px] leading-relaxed text-ink">{m('noSecret')}</p>
            ) : (
              <>
                <label htmlFor="signin-secret" className="mt-6 block text-[13px] font-medium text-ink-2">
                  {usesPin ? m('pin') : m('password')}
                </label>
                <input
                  id="signin-secret"
                  ref={field}
                  type="password"
                  dir="ltr"
                  autoComplete="off"
                  inputMode={usesPin ? 'numeric' : undefined}
                  value={secret}
                  onChange={(e) => setSecret(usesPin ? westernDigits(e.target.value).replace(/\D/g, '').slice(0, 6) : e.target.value)}
                  className={cn(inputClass, 'mt-2 h-12 text-center text-xl', usesPin && 'num tracking-[0.5em]', error && 'border-owe')}
                />
                <p className={cn('mt-2 min-h-5 text-xs', error ? 'text-owe' : 'text-ink-3')} role={error ? 'alert' : undefined}>
                  {error || (usesPin ? m('pinHint') : '')}
                </p>
                {usesPin && <NumberPad value={secret} onChange={(v) => setSecret(v.replace(/\D/g, '').slice(0, 6))} decimals={0} className="mt-2 [&>button:nth-child(10)]:invisible" />}
                <Button type="submit" variant="primary" size="lg" block className="mt-5" disabled={!ready || busy}>
                  {m('enter')}
                </Button>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  )
}
