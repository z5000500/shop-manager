import { useEffect, useState } from 'react'
import type { ZatcaDocStatus } from '../../../../shared/zatca'
import { cn } from '@/lib/cn'
import { call, errorText, hasDatabase } from '@/lib/bridge'
import { defineMessages, useMessages } from '@/lib/i18n/messages'
import { useCan } from '@/store/session'
import { useZatca } from '@/store/zatca'
import { Badge, type Tone } from '@/components/ui/Badge'
import { toast } from '@/components/ui/Toast'

const M = defineMessages({
  label: ['منصة فاتورة', 'Fatoora'],
  pending: ['تنتظر الإرسال', 'Waiting to be sent'],
  reported: ['أُرسلت', 'Reported'],
  warning: ['قُبلت بملاحظات', 'Accepted with notes'],
  rejected: ['مرفوضة', 'Rejected'],
  xml: ['حفظ ملف XML', 'Save the XML file'],
  saved: ['حُفظ ملف XML', 'XML file saved']
})

const TONE: Record<ZatcaDocStatus, Tone> = { pending: 'neutral', reported: 'cash', warning: 'warn', rejected: 'owe' }

/**
 * Where a stamped invoice or credit note stands with the Fatoora platform,
 * and its signed XML file. Shows nothing for a document issued before the
 * shop was linked.
 */
export function ZatcaLine({ kind, id, className }: { kind: 'invoice' | 'credit-note'; id: string; className?: string }) {
  const m = useMessages(M)
  // what was last sent changes the answer: ask again when the link's counts move
  const stamp = useZatca((s) => (s.state ? `${s.state.counts.pending}:${s.state.counts.rejected}:${s.state.lastSentAt ?? ''}` : ''))
  const [status, setStatus] = useState<ZatcaDocStatus | null>(null)
  // the signed file is for whoever keeps the shop's records, not for the till
  const reports = useCan('reports')
  const edits = useCan('editInvoice')

  useEffect(() => {
    if (!hasDatabase) return
    let current = true
    setStatus(null)
    call('zatca.statuses', { ids: [id] })
      .then((r) => current && setStatus(r[id] ?? null))
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [id, stamp])

  if (!status) return null
  const save = () =>
    call('zatca.saveXml', { kind, id })
      .then((r) => r && toast(m('saved')))
      .catch((e) => toast(errorText(e), 'warn'))
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3', className)}>
      <span className="inline-flex items-center gap-2">
        {m('label')}
        <Badge tone={TONE[status]}>{m(status)}</Badge>
      </span>
      {(reports || edits) && (
        <button type="button" className="font-medium text-mada hover:underline" onClick={() => void save()}>
          {m('xml')}
        </button>
      )}
    </div>
  )
}
