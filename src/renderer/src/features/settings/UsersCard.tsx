import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { KeyRound, PencilLine, UserPlus } from 'lucide-react'
import type { UserAccount } from '../../../../shared/api'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { call, errorText } from '@/lib/bridge'
import { westernDigits } from '@/lib/money'
import type { Role } from '@/data/types'
import { useDb } from '@/store/db'
import { useSession } from '@/store/session'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, TextInput } from '@/components/ui/Input'
import { Segmented } from '@/components/ui/Segmented'
import { SwitchField } from '@/components/ui/Switch'
import { toast } from '@/components/ui/Toast'
import { SM } from './messages'

type CardProps = { title: string; children: ReactNode; aside?: ReactNode }
const ROLES: Role[] = ['owner', 'cashier', 'inventory']

/**
 * The people who use the app (owner only): the owner signs in with a
 * password, cashiers and stock keepers with a PIN of 4 to 6 digits that the
 * owner sets here (owner's decision 4). Passwords and PINs are never shown
 * again: a forgotten one is replaced with a new one.
 */
export function UsersCard({ Card }: { Card: (p: CardProps) => ReactNode }) {
  const m = useMessages(SM)
  const { t } = useI18n()
  const me = useSession((s) => s.info?.user?.id)
  const [users, setUsers] = useState<UserAccount[]>([])
  const [editing, setEditing] = useState<UserAccount | 'new' | null>(null)

  const refresh = useCallback(async () => {
    setUsers(await call('user.list', undefined))
    // names on invoices and the sign-in screen follow the change
    const [people, session] = await Promise.all([call('users.get', undefined), call('session.get', undefined)])
    useDb.setState({ users: people.users, actingUserId: people.actingUserId })
    useSession.getState().setInfo(session)
  }, [])
  useEffect(() => {
    refresh().catch((e) => toast(errorText(e), 'warn'))
  }, [refresh])

  const ownerHasPassword = users.some((u) => u.role === 'owner' && u.active && u.hasPassword)

  return (
    <>
      <Card
        title={m('us.title')}
        aside={
          <Button size="sm" variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setEditing('new')}>
            {m('us.add')}
          </Button>
        }
      >
        <ul className="grid">
          {users.map((u) => (
            <li key={u.id} className={cn('flex items-center gap-4 border-b border-rule-soft py-3.5 last:border-b-0', !u.active && 'opacity-60')}>
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-paper-2 text-sm font-semibold text-rail-ink">{u.name.slice(0, 1)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">
                  {u.name}
                  {u.id === me && <span className="ms-2 text-xs font-normal text-ink-3">{m('us.you')}</span>}
                </span>
                <span className="flex items-center gap-1.5 text-xs text-ink-3">
                  <KeyRound className="size-3.5" />
                  {!u.active ? m('us.stopped') : u.hasPassword ? m('us.hasPassword') : u.hasPin ? m('us.hasPin') : m('us.noSecret')}
                </span>
              </span>
              <Badge tone={u.role === 'owner' ? 'rail' : 'neutral'}>{t(`role.${u.role}`)}</Badge>
              <Button size="sm" variant="ghost" icon={<PencilLine className="size-4" />} onClick={() => setEditing(u)}>
                {t('common.edit')}
              </Button>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs leading-relaxed text-ink-3">{ownerHasPassword ? m('us.hint') : m('us.hintOpen')}</p>
      </Card>
      <UserDialog
        user={editing}
        isMe={editing !== 'new' && editing?.id === me}
        othersExist={users.filter((u) => u.active).length > 1}
        ownerHasPassword={ownerHasPassword}
        onClose={() => setEditing(null)}
        onSaved={() => refresh().catch((e) => toast(errorText(e), 'warn'))}
      />
    </>
  )
}

function UserDialog({ user, isMe, othersExist, ownerHasPassword, onClose, onSaved }: { user: UserAccount | 'new' | null; isMe: boolean; othersExist: boolean; ownerHasPassword: boolean; onClose: () => void; onSaved: () => void }) {
  const m = useMessages(SM)
  const { t } = useI18n()
  const isNew = user === 'new'
  const old = user && user !== 'new' ? user : null
  const [name, setName] = useState('')
  const [role, setRole] = useState<Role>('cashier')
  const [active, setActive] = useState(true)
  const [secret, setSecret] = useState('')
  const [again, setAgain] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const saving = useRef(false)

  useEffect(() => {
    if (!user) return
    setName(old?.name ?? '')
    setRole(old?.role ?? 'cashier')
    setActive(old?.active ?? true)
    setSecret('')
    setAgain('')
    setShowErrors(false)
  }, [user]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return null
  const owner = role === 'owner'
  const hasSecret = owner ? !!old?.hasPassword : !!old?.hasPin || !!old?.hasPassword
  // a new secret is needed for a new user, and when the role changes the kind of secret
  const mustSet = isNew || !hasSecret || (old !== null && (old.role === 'owner') !== owner)
  const secretOk = secret === '' ? !mustSet || (owner && !othersExist && !isNew) : owner ? secret.length >= 4 && secret === again : /^\d{4,6}$/.test(secret)
  const blockedByOwner = !owner && !ownerHasPassword

  const save = async () => {
    if (!name.trim() || !secretOk || blockedByOwner) return setShowErrors(true)
    if (saving.current) return
    saving.current = true
    try {
      if (isNew) await call('user.add', { name: name.trim(), role, ...(owner ? { password: secret } : { pin: secret }) })
      else if (old) {
        const patch: { name?: string; role?: Role; active?: boolean; pin?: string | null; password?: string | null } = {}
        if (name.trim() !== old.name) patch.name = name.trim()
        if (role !== old.role) patch.role = role
        if (active !== old.active) patch.active = active
        if (secret) {
          if (owner) patch.password = secret
          else patch.pin = secret
        }
        // one kind of secret per person: a cashier's PIN goes when they become an owner, and the other way round
        if (role !== old.role) {
          if (owner && old.hasPin) patch.pin = null
          if (!owner && old.hasPassword) patch.password = null
        }
        if (Object.keys(patch).length) await call('user.update', { id: old.id, patch })
      }
      toast(m('us.saved', { name: name.trim() }))
      onSaved()
      onClose()
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      saving.current = false
    }
  }

  const removePassword = async () => {
    if (!old || saving.current) return
    saving.current = true
    try {
      await call('user.update', { id: old.id, patch: { password: null } })
      toast(m('us.passwordRemoved'))
      onSaved()
      onClose()
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      saving.current = false
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={isNew ? m('us.add') : m('us.editTitle', { name: old?.name ?? '' })}
      width="max-w-lg"
      footer={
        <>
          {old && owner && old.hasPassword && !othersExist && (
            <Button variant="danger" className="me-auto" onClick={() => void removePassword()}>
              {m('us.removePassword')}
            </Button>
          )}
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <Field label={m('us.name')} htmlFor="us-name" error={showErrors && !name.trim() ? m('us.needName') : undefined}>
          <TextInput id="us-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={cn(showErrors && !name.trim() && 'border-owe')} />
        </Field>
        <div className="grid gap-2">
          <span className="text-[13px] font-medium text-ink-2">{m('us.role')}</span>
          <Segmented value={role} onChange={setRole} className="w-full" options={ROLES.map((r) => ({ value: r, label: t(`role.${r}`) }))} />
          <p className="text-xs leading-relaxed text-ink-3">{m(`us.roleHint.${role}`)}</p>
        </div>
        {blockedByOwner ? (
          <p className="border-s-4 border-warn-line bg-warn-soft px-4 py-3 text-[13px] leading-relaxed text-ink">{m('us.ownerFirst')}</p>
        ) : owner ? (
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <Field label={hasSecret && !mustSet ? m('us.newPassword') : m('us.password')} htmlFor="us-pass" error={showErrors && !secretOk && secret.length < 4 ? m('us.passwordShort') : undefined}>
              <TextInput id="us-pass" type="password" autoComplete="new-password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={hasSecret && !mustSet ? m('us.unchanged') : ''} className={cn(showErrors && !secretOk && 'border-owe')} />
            </Field>
            <Field label={m('us.again')} htmlFor="us-again" error={showErrors && secret.length >= 4 && secret !== again ? m('us.differs') : undefined}>
              <TextInput id="us-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={cn(showErrors && secret !== again && 'border-owe')} />
            </Field>
          </div>
        ) : (
          <Field label={hasSecret && !mustSet ? m('us.newPin') : m('us.pin')} hint={m('us.pinHint')} htmlFor="us-pin" error={showErrors && !secretOk ? m('us.pinBad') : undefined}>
            <TextInput
              id="us-pin"
              type="password"
              dir="ltr"
              inputMode="numeric"
              autoComplete="new-password"
              value={secret}
              onChange={(e) => setSecret(westernDigits(e.target.value).replace(/\D/g, '').slice(0, 6))}
              placeholder={hasSecret && !mustSet ? m('us.unchanged') : ''}
              className={cn('num max-w-[200px] text-center tracking-[0.4em]', showErrors && !secretOk && 'border-owe')}
            />
          </Field>
        )}
        {old && !isMe && <SwitchField label={m('us.active')} checked={active} onChange={setActive} on={m('us.activeOn')} off={m('us.activeOff')} />}
      </div>
    </Dialog>
  )
}
