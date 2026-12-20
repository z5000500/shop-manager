import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { BookOpenText, PencilLine, Search, UserPlus, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { matches, normalizeArabic } from '@/lib/arabic'
import { fmtRelative, fmtShortDate } from '@/lib/format'
import { fmtMoney } from '@/lib/money'
import type { Contact, ContactKind } from '@/data/types'
import { accountBalance, lastActivity, useDb } from '@/store/db'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, TextInput, inputClass } from '@/components/ui/Input'
import { Money } from '@/components/ui/Money'
import { Segmented } from '@/components/ui/Segmented'
import { toast } from '@/components/ui/Toast'
import { useAccountSales } from '@/features/accounts/useAccountSales'
import { errorText } from '@/lib/bridge'
import { TopbarSlot } from '@/components/shell/Topbar'
import { AM } from '@/features/accounts/messages'
import { AccountDialog } from '@/features/accounts/dialogs'
import { KM } from './messages'

type Filter = 'all' | 'customers' | 'suppliers' | 'others'
const KINDS: ContactKind[] = ['individual', 'company', 'supplier', 'customer', 'rep', 'organization']

/** Everyone the shop deals with, and the accounts each one has. */
export function ContactsPage() {
  const { t, lang, pick } = useI18n()
  const m = useMessages(KM)
  const a = useMessages(AM)
  const [params, setParams] = useSearchParams()
  const contacts = useDb((s) => s.contacts)
  const accounts = useDb((s) => s.accounts)
  const txs = useDb((s) => s.transactions)
  const categories = useDb((s) => s.accountCategories)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [editing, setEditing] = useState<Contact | null>(null)
  const [creating, setCreating] = useState(false)

  const rows = useMemo(() => {
    const nq = normalizeArabic(q)
    return contacts
      .map((c) => {
        const own = accounts.filter((x) => x.contactId === c.id)
        const debtor = own.filter((x) => x.type === 'debtor').reduce((s, x) => s + (x.currency === 'SAR' ? accountBalance(x, txs) : 0), 0)
        const creditor = own.filter((x) => x.type === 'creditor').reduce((s, x) => s + (x.currency === 'SAR' ? accountBalance(x, txs) : 0), 0)
        const last = own.map((x) => lastActivity(x, txs)).sort().at(-1)
        return { c, own, debtor, creditor, last }
      })
      .filter((r) => {
        if (filter === 'customers') return r.own.some((x) => x.type === 'debtor') || r.c.kind === 'customer'
        if (filter === 'suppliers') return r.own.some((x) => x.type === 'creditor') || r.c.kind === 'supplier'
        if (filter === 'others') return !r.own.length
        return true
      })
      .filter((r) => !nq || matches(nq, r.c.name, r.c.phone ?? '', r.c.vatNumber ?? ''))
      .sort((x, y) => x.c.name.localeCompare(y.c.name, 'ar'))
  }, [contacts, accounts, txs, q, filter])

  const selectedId = params.get('contact')
  const selected = contacts.find((c) => c.id === selectedId) ?? rows[0]?.c ?? null
  const select = (id: string) => setParams({ contact: id }, { replace: true })

  return (
    <div className="flex h-full min-h-0">
      <TopbarSlot>
        <span className="num text-[13px] text-ink-2">{contacts.length}</span>
      </TopbarSlot>

      <section className="flex min-w-0 flex-1 flex-col border-e border-rule-soft bg-paper">
        <div className="flex shrink-0 flex-wrap items-center gap-3 px-8 pb-5 pt-6 short:pb-4 short:pt-5">
          <label className="relative flex h-10 w-[260px] items-center">
            <Search className="pointer-events-none absolute start-3 size-4 text-ink-3" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={m('search')}
              className="h-10 w-full rounded-lg border border-rule bg-field pe-8 ps-9 text-sm outline-none placeholder:text-ink-3 focus:border-mada focus:ring-2 focus:ring-mada-line"
            />
            {q && (
              <button type="button" onClick={() => setQ('')} className="absolute end-2 inline-flex size-6 items-center justify-center rounded text-ink-3 hover:text-ink" aria-label={t('common.close')}>
                <X className="size-3.5" />
              </button>
            )}
          </label>
          <Segmented value={filter} onChange={setFilter} options={(['all', 'customers', 'suppliers', 'others'] as const).map((f) => ({ value: f, label: m(`f.${f}`) }))} />
          <div className="flex-1" />
          <Button size="sm" variant="primary" className="h-9" icon={<UserPlus className="size-4" />} onClick={() => setCreating(true)}>
            {a('new')}
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[620px] border-separate border-spacing-0 text-[13px]">
            <thead className="sticky top-0 z-10 bg-paper text-xs text-ink-3">
              <tr>
                {(['col.name', 'col.phone', 'col.vat', 'col.owedToUs', 'col.weOwe'] as const).map((k, i) => (
                  <th key={k} className={cn('h-9 whitespace-nowrap border-b border-rule px-3 font-medium first:ps-5 last:pe-5', i >= 3 ? 'text-end' : 'text-start')}>
                    {m(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.c.id} onClick={() => select(r.c.id)} className={cn('cursor-pointer', selected?.id === r.c.id ? 'bg-select' : 'hover:bg-paper-2/60')}>
                  <td className="border-b border-rule-soft py-3.5 pe-3 ps-8">
                    <bdi className="block font-medium text-ink">{r.c.name}</bdi>
                    <span className="text-2xs text-ink-3">
                      {a(`kind.${r.c.kind}`)}
                      {r.last ? ` · ${fmtRelative(r.last, lang)}` : ''}
                    </span>
                  </td>
                  <td className="num whitespace-nowrap border-b border-rule-soft px-3 py-3.5 text-ink-2">{r.c.phone ?? '—'}</td>
                  <td className="num whitespace-nowrap border-b border-rule-soft px-3 py-3.5 text-ink-2">{r.c.vatNumber ?? '—'}</td>
                  <td className="whitespace-nowrap border-b border-rule-soft px-3 py-3.5 text-end">{r.debtor ? <Money value={r.debtor} className={r.debtor < 0 ? 'text-cash' : 'font-medium text-credit'} /> : <span className="text-ink-3">—</span>}</td>
                  <td className="whitespace-nowrap border-b border-rule-soft py-3.5 pe-8 ps-3 text-end">{r.creditor ? <Money value={r.creditor} className={r.creditor < 0 ? 'text-cash' : 'font-medium text-owe'} /> : <span className="text-ink-3">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="px-8 py-20 text-center text-sm text-ink-3">{m('none')}</p>}
        </div>
      </section>

      {selected && <ContactDetail key={selected.id} contact={selected} categoryName={pick(categories.find((c) => c.id === selected.categoryId)?.name ?? { ar: '—', en: '—' })} onEdit={() => setEditing(selected)} />}
      <ContactDialog contact={editing} onClose={() => setEditing(null)} onSaved={(c) => select(c.id)} />
      {/* the same new-account form as Accounts & Debts: the person and their account in one step */}
      <AccountDialog open={creating} onClose={() => setCreating(false)} onCreated={(acc) => select(acc.contactId)} />
    </div>
  )
}

function ContactDetail({ contact, categoryName, onEdit }: { contact: Contact; categoryName: string; onEdit: () => void }) {
  const { lang } = useI18n()
  const m = useMessages(KM)
  const a = useMessages(AM)
  const accounts = useDb((s) => s.accounts)
  const txs = useDb((s) => s.transactions)
  const purchases = useDb((s) => s.purchases)
  const [opening, setOpening] = useState<'debtor' | 'creditor' | null>(null)
  const own = accounts.filter((x) => x.contactId === contact.id)
  const allSales = useAccountSales(own.filter((x) => x.type === 'debtor').map((x) => x.id))
  const sales = allSales.filter((i) => i.status !== 'replaced' && i.status !== 'cancelled')
  const bought = purchases.filter((p) => own.some((x) => x.id === p.supplierAccountId) && p.status !== 'cancelled')

  return (
    <aside className="flex w-[370px] shrink-0 flex-col overflow-y-auto overflow-x-hidden bg-paper text-[13px] 2xl:w-[420px]">
      <div className="border-b border-rule-soft px-8 pb-6 pt-7">
        <div className="flex items-start gap-4">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-paper-2 text-base font-semibold text-rail-ink">{contact.name.slice(0, 1)}</span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-semibold text-ink">
              <bdi>{contact.name}</bdi>
            </h2>
            <div className="mt-1.5 text-xs text-ink-2">
              {a(`kind.${contact.kind}`)} · {categoryName}
            </div>
          </div>
          <Button size="sm" variant="ghost" icon={<PencilLine className="size-4" />} onClick={onEdit}>
            {m('edit')}
          </Button>
        </div>
        <dl className="mt-6 grid gap-3">
          {[
            [m('col.phone'), contact.phone ? <span className="num">{contact.phone}</span> : '—'],
            [m('email'), contact.email ? <span dir="ltr">{contact.email}</span> : '—'],
            [m('col.vat'), contact.vatNumber ? <span className="num">{contact.vatNumber}</span> : '—'],
            ...(contact.note ? [[m('note'), contact.note]] : [])
          ].map(([k, v], i) => (
            <div key={i} className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-2">{k}</dt>
              <dd className="text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="grid gap-10 px-8 py-7">
        <section>
          <h3 className="mb-3 text-base font-semibold text-ink">{m('accounts')}</h3>
          <ul className="grid">
            {own.map((acc) => {
              const bal = accountBalance(acc, txs)
              return (
                <li key={acc.id} className="flex items-center justify-between gap-3 border-b border-rule-soft py-3 last:border-b-0">
                  <div>
                    <Badge tone={acc.type === 'debtor' ? 'credit' : 'owe'}>{a(acc.type === 'debtor' ? 'acc.debtor' : 'acc.creditor')}</Badge>
                    <div className="mt-1">
                      <Money value={bal} currency={acc.currency} className={cn('font-semibold', bal < 0 ? 'text-cash' : 'text-ink')} />
                    </div>
                  </div>
                  <Link to={`/accounts?account=${acc.id}`} className="inline-flex items-center gap-1.5 rounded-md py-1 font-medium text-mada hover:underline">
                    <BookOpenText className="size-4" />
                    {m('openStatement')}
                  </Link>
                </li>
              )
            })}
          </ul>
          <div className="mt-4 grid gap-2">
            {!own.some((x) => x.type === 'debtor') && (
              <Button size="sm" onClick={() => setOpening('debtor')}>
                {m('openDebtor')}
              </Button>
            )}
            {!own.some((x) => x.type === 'creditor') && (
              <Button size="sm" onClick={() => setOpening('creditor')}>
                {m('openCreditor')}
              </Button>
            )}
          </div>
        </section>

        {(sales.length > 0 || own.some((x) => x.type === 'debtor')) && (
          <DocList title={m('sales')} items={sales.map((i) => ({ id: i.id, label: i.number, date: i.issuedAt, total: i.total, to: `/invoices?no=${i.number}` }))} lang={lang} />
        )}
        {(bought.length > 0 || own.some((x) => x.type === 'creditor')) && (
          <DocList title={m('purchases')} items={bought.map((p) => ({ id: p.id, label: p.number, date: p.date, total: p.total, to: `/purchases?no=${p.number}` }))} lang={lang} />
        )}
      </div>

      <AccountDialog
        open={!!opening}
        preset={opening ? { type: opening, kind: contact.kind, category: contact.categoryId, contactId: contact.id } : undefined}
        onClose={() => setOpening(null)}
      />
    </aside>
  )
}

function DocList({ title, items, lang }: { title: string; items: { id: string; label: string; date: string; total: number; to: string }[]; lang: 'ar' | 'en' }) {
  const m = useMessages(KM)
  const total = items.reduce((s, x) => s + x.total, 0)
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h3 className="text-base font-semibold text-ink">{title}</h3>
        {items.length > 0 && <span className="text-xs text-ink-3">{m('docs', { n: items.length, total: fmtMoney(total) })}</span>}
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-ink-3">{m('noDocs')}</p>
      ) : (
        <ul className="grid gap-0.5">
          {[...items]
            .sort((x, y) => y.date.localeCompare(x.date))
            .slice(0, 6)
            .map((x) => (
              <li key={x.id}>
                <Link to={x.to} className="flex items-center justify-between gap-4 rounded-md px-2 py-2.5 hover:bg-paper-2">
                  <span className="num font-medium text-mada">{x.label}</span>
                  <span className="text-xs text-ink-3">{fmtShortDate(x.date, lang, 'g')}</span>
                  <Money value={x.total} className="text-ink" />
                </Link>
              </li>
            ))}
        </ul>
      )}
    </section>
  )
}

function ContactDialog({ contact, onClose, onSaved }: { contact: Contact | 'new' | null; onClose: () => void; onSaved: (c: Contact) => void }) {
  const { t, pick } = useI18n()
  const m = useMessages(KM)
  const a = useMessages(AM)
  const categories = useDb((s) => s.accountCategories)
  const addContact = useDb((s) => s.addContact)
  const updateContact = useDb((s) => s.updateContact)
  const [d, setD] = useState<Omit<Contact, 'id'>>({ name: '', kind: 'customer', categoryId: 'customers' })
  const [showErrors, setShowErrors] = useState(false)

  useEffect(() => {
    if (!contact) return
    setShowErrors(false)
    setD(contact === 'new' ? { name: '', kind: 'customer', categoryId: 'customers' } : { ...contact })
  }, [contact])

  const save = async () => {
    if (!d.name.trim()) return setShowErrors(true)
    const clean = { ...d, name: d.name.trim(), phone: d.phone?.trim() || undefined, email: d.email?.trim() || undefined, vatNumber: d.vatNumber?.trim() || undefined, note: d.note?.trim() || undefined }
    try {
      if (contact === 'new') onSaved(await addContact(clean))
      else if (contact) {
        await updateContact(contact.id, clean)
        onSaved({ ...contact, ...clean })
      }
    } catch (e) {
      return toast(errorText(e), 'warn')
    }
    toast(m('ed.saved', { name: clean.name }))
    onClose()
  }

  return (
    <Dialog
      open={!!contact}
      onOpenChange={(o) => !o && onClose()}
      title={contact === 'new' ? m('ed.titleNew') : m('ed.titleEdit')}
      width="max-w-xl"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={save}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label={m('ed.name')} htmlFor="ct-name" error={showErrors && !d.name.trim() ? m('ed.needName') : undefined}>
          <TextInput id="ct-name" autoFocus value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} className={cn(showErrors && !d.name.trim() && 'border-owe')} />
        </Field>
        <Field label={m('ed.phone')} htmlFor="ct-phone">
          <TextInput id="ct-phone" dir="ltr" inputMode="tel" value={d.phone ?? ''} onChange={(e) => setD({ ...d, phone: e.target.value.replace(/[^\d+]/g, '') })} className="num" />
        </Field>
        <Field label={m('ed.kind')} htmlFor="ct-kind">
          <select id="ct-kind" value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value as ContactKind })} className={inputClass}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {a(`kind.${k}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={m('ed.category')} htmlFor="ct-cat">
          <select id="ct-cat" value={d.categoryId} onChange={(e) => setD({ ...d, categoryId: e.target.value })} className={inputClass}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {pick(c.name)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={m('ed.vat')} hint={m('ed.vatHint')} htmlFor="ct-vat">
          <TextInput id="ct-vat" dir="ltr" inputMode="numeric" value={d.vatNumber ?? ''} onChange={(e) => setD({ ...d, vatNumber: e.target.value.replace(/\D/g, '').slice(0, 15) })} className="num" />
        </Field>
        <Field label={m('ed.email')} htmlFor="ct-email">
          <TextInput id="ct-email" dir="ltr" type="email" value={d.email ?? ''} onChange={(e) => setD({ ...d, email: e.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <Field label={m('ed.note')} htmlFor="ct-note">
            <TextInput id="ct-note" value={d.note ?? ''} onChange={(e) => setD({ ...d, note: e.target.value })} maxLength={140} />
          </Field>
        </div>
      </div>
    </Dialog>
  )
}
