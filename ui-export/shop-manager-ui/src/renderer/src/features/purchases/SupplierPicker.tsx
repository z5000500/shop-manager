import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/cn'
import { matches } from '@/lib/arabic'
import type { Account } from '@/data/types'
import { useDb } from '@/store/db'

interface Option {
  id: string
  name: string
  phone?: string
  currency: string
}

/**
 * The supplier field of a purchase or a return (owner, 2026-11-13): type part of
 * the name, or the phone, and pick from the list, the same way products are
 * added. Clicking the empty field lists every supplier, so it still works like
 * a drop-down.
 */
export function SupplierPicker({
  id,
  accounts,
  value,
  onChange,
  placeholder,
  empty,
  invalid
}: {
  id: string
  accounts: Account[]
  value: string
  onChange: (accountId: string) => void
  placeholder: string
  /** shown in the list when nothing matches */
  empty: string
  invalid?: boolean
}) {
  const listId = useId()
  const listRef = useRef<HTMLUListElement>(null)
  const contacts = useDb((s) => s.contacts)
  const options = useMemo<Option[]>(
    () =>
      accounts
        .map((a) => {
          const c = contacts.find((x) => x.id === a.contactId)
          return { id: a.id, name: c?.name ?? '', phone: c?.phone, currency: a.currency }
        })
        .sort((x, y) => x.name.localeCompare(y.name, 'ar')),
    [accounts, contacts]
  )
  const selected = options.find((o) => o.id === value)
  // null while the field shows the chosen supplier; what is typed otherwise
  const [text, setText] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const query = text?.trim() ?? ''
  const shown = query ? options.filter((o) => matches(query, o.name, o.phone)) : options
  const label = (o: Option) => (o.currency === 'SAR' ? o.name : `${o.name} (${o.currency})`)
  const optionId = (o: Option) => `${listId}-${o.id}`

  const close = () => {
    setOpen(false)
    setText(null)
  }
  const pick = (o: Option) => {
    onChange(o.id)
    close()
  }

  // Escape closes the list, not the whole purchase: the dialog closes itself from a
  // capture listener on the document and leaves a key that was already handled
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      setOpen(false)
      setText(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  // keep the highlighted supplier in view while moving with the arrow keys
  const activeId = open && shown[active] ? optionId(shown[active]) : undefined
  useEffect(() => {
    if (activeId) listRef.current?.querySelector(`[id="${activeId}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  return (
    <div className="relative min-w-0 flex-1">
      <label
        className={cn(
          'flex h-10 items-center gap-2.5 rounded-lg border border-rule bg-field px-3 transition-colors duration-150 hover:border-rule-strong focus-within:border-mada focus-within:ring-2 focus-within:ring-mada-line',
          invalid && 'border-owe'
        )}
      >
        <Search className="size-4 shrink-0 text-ink-3" />
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          autoComplete="off"
          value={text ?? (selected ? label(selected) : '')}
          placeholder={placeholder}
          onFocus={(e) => {
            setActive(Math.max(0, options.findIndex((o) => o.id === value)))
            setOpen(true)
            e.currentTarget.select()
          }}
          onClick={() => setOpen(true)}
          onBlur={close}
          onChange={(e) => {
            setText(e.target.value)
            setActive(0)
            setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (!open) return setOpen(true)
              const n = shown.length
              if (n) setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % n : (i - 1 + n) % n))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              if (open && shown[active]) pick(shown[active])
            }
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3"
        />
      </label>
      {open && (
        <ul ref={listRef} id={listId} role="listbox" className="absolute inset-x-0 top-11 z-20 max-h-64 overflow-y-auto rounded-xl bg-sheet p-1.5 shadow-pop">
          {shown.length === 0 ? (
            <li className="px-3 py-2.5 text-sm text-ink-3">{empty}</li>
          ) : (
            shown.map((o, i) => (
              <li
                key={o.id}
                id={optionId(o)}
                role="option"
                aria-selected={o.id === value}
                // mouse down, not click: picking must happen before the field loses focus
                onMouseDown={(e) => {
                  e.preventDefault()
                  pick(o)
                }}
                onMouseEnter={() => setActive(i)}
                className={cn('flex cursor-pointer items-center justify-between gap-4 rounded-lg px-3 py-2.5 text-sm', i === active && 'bg-paper-2')}
              >
                <span className="min-w-0 truncate">
                  <span className={cn('font-medium', o.id === value ? 'text-mada' : 'text-ink')}>{o.name}</span>
                  {o.currency !== 'SAR' && <span className="text-ink-3"> · {o.currency}</span>}
                </span>
                {o.phone && (
                  <span dir="ltr" className="num shrink-0 text-xs text-ink-3">
                    {o.phone}
                  </span>
                )}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}
