import { useState } from 'react'
import { useI18n } from '@/lib/i18n'
import { useDb } from '@/store/db'
import { Segmented } from '@/components/ui/Segmented'
import { useShop } from '@/store/shop'
import { Receipt } from './Receipt'
import { sampleInvoice } from './sample'

/** Review aid: the latest invoice's receipt, magnified, in either language. */
export function ReceiptPreviewPage() {
  const { lang } = useI18n()
  const last = useDb((s) => s.invoices[s.invoices.length - 1])
  const actingUserId = useDb((s) => s.actingUserId)
  const taxRate = useShop((s) => s.org.taxRate)
  const invoice = last ?? sampleInvoice(taxRate, actingUserId)
  const [zoom, setZoom] = useState<'1' | '1.6' | '2.2'>('1.6')
  const [rlang, setRlang] = useState(lang)
  return (
    <div className="flex h-full flex-col items-center gap-4 overflow-y-auto bg-paper-2 py-6">
      <div className="flex gap-3">
        <Segmented value={zoom} onChange={setZoom} options={[{ value: '1', label: '100%' }, { value: '1.6', label: '160%' }, { value: '2.2', label: '220%' }]} />
        <Segmented value={rlang} onChange={setRlang} options={[{ value: 'ar', label: 'العربية' }, { value: 'en', label: 'English' }]} />
      </div>
      <div style={{ zoom: Number(zoom) }} className="shadow-pop">
        <Receipt invoice={invoice} lang={rlang} className="print-area" />
      </div>
    </div>
  )
}
