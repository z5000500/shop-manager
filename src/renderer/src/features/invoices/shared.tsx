import { createPortal } from 'react-dom'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import type { CreditNote, Invoice, InvoiceStatus } from '@/data/types'
import { Badge, type Tone } from '@/components/ui/Badge'
import { Receipt } from '@/features/receipt/Receipt'
import { IM } from './messages'

const TONE: Record<InvoiceStatus, Tone> = {
  paid: 'neutral',
  partial: 'credit',
  credit: 'credit',
  returned: 'owe',
  'partially-returned': 'warn',
  cancelled: 'owe',
  replaced: 'mada'
}

export function StatusBadge({ status }: { status: InvoiceStatus }) {
  const m = useMessages(IM)
  return <Badge tone={TONE[status]}>{m(`status.${status}`)}</Badge>
}

/** Reason box with quick examples; every reversal and edit records why. */
export function ReasonField({ value, onChange, examples, placeholder, label, invalid }: { value: string; onChange: (v: string) => void; examples: string[]; placeholder: string; label: string; invalid?: boolean }) {
  return (
    <div className="grid gap-2">
      <label className="text-[13px] font-medium text-ink-2">{label}</label>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={2}
        maxLength={160}
        placeholder={placeholder}
        className={cn(
          'w-full resize-none rounded-lg border bg-field px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-mada focus:ring-2 focus:ring-mada-line',
          invalid ? 'border-owe' : 'border-rule'
        )}
      />
      <div className="flex flex-wrap gap-1.5">
        {examples.map((x) => (
          <button
            key={x}
            type="button"
            onClick={() => onChange(x)}
            className={cn('h-7 rounded-full border px-2.5 text-xs transition-colors', value === x ? 'border-rail bg-rail text-on-rail' : 'border-rule bg-field text-ink-2 hover:text-ink')}
          >
            {x}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Renders a receipt only for the printer (hidden on screen), then the page calls window.print(). */
export function PrintSlot({ invoice, copy, note }: { invoice: Invoice | null; copy?: boolean; note?: CreditNote }) {
  const { lang } = useI18n()
  if (!invoice) return null
  return createPortal(
    <div className="print-only">
      <Receipt invoice={invoice} lang={lang} copy={copy} note={note} className="print-area" />
    </div>,
    document.body
  )
}
