import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer, ScanBarcode } from 'lucide-react'
import type { Product } from '@/data/types'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { fmtMoney } from '@/lib/money'
import { printLabels } from '@/lib/print'
import { unitSymbol } from '@/store/catalog'
import { LABEL_MM, useShop } from '@/store/shop'
import { useTabs } from '@/store/tabs'
import { BarcodeLabel } from '@/components/ui/BarcodeLabel'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, NumberInput, inputClass } from '@/components/ui/Input'
import { toast } from '@/components/ui/Toast'
import { VM } from './messages'

/** pixels in a millimetre on the screen */
const MM = 96 / 25.4
/** one print at most; a long run of labels goes in a few prints */
export const MAX_LABELS = 500

/**
 * «طباعة الباركود» (owner, 2026-11-28): one product's labels from the
 * inventory page, or from the till's right-click menu. The owner picks the
 * unit (each unit has its own barcode and price) and how many labels; they
 * print at the size and in the design set in Settings → Barcode labels.
 */
export function LabelPrintDialog({ product, unitId, onClose }: { product: Product | null; unitId?: string; onClose: () => void }) {
  const { t, pick } = useI18n()
  const m = useMessages(VM)
  const size = useShop((s) => s.label.size)
  const [w, h] = LABEL_MM[size]
  const [unit, setUnit] = useState('')
  const [count, setCount] = useState('1')
  const [tried, setTried] = useState(false)
  // labels on the page only while they print
  const [printing, setPrinting] = useState(0)
  const countRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!product) return
    setUnit(unitId && product.units.some((u) => u.id === unitId) ? unitId : (product.units[0]?.id ?? ''))
    setCount('1')
    setTried(false)
  }, [product, unitId])

  useEffect(() => {
    if (!printing) return
    const n = printing
    // the labels reach the page on the next paint, then go to the label printer
    const id = setTimeout(() => {
      void printLabels(w, h).then((sent) => {
        setPrinting(0)
        if (sent) toast(m('lp.sent', { n }))
        onClose()
      })
    }, 60)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printing])

  if (!product) return null
  const u = product.units.find((x) => x.id === unit) ?? product.units[0]
  const n = Number(count)
  const valid = Number.isInteger(n) && n >= 1 && n <= MAX_LABELS
  const code = u?.barcode?.trim() ?? ''
  const label = u ? { name: pick(product.name), unit: pick(u.name), price: fmtMoney(u.price), code } : null
  const zoom = Math.min(1.7, 300 / (w * MM))

  const print = () => {
    setTried(true)
    if (!code || !valid || printing) return
    setPrinting(n)
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !printing && onClose()}
      title={m('lp.title', { name: pick(product.name) })}
      width="max-w-lg"
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        countRef.current?.focus()
      }}
      footer={
        <>
          <Button onClick={onClose} className="me-auto">
            {t('common.cancel')}
          </Button>
          <Button variant="primary" icon={<Printer className="size-4" />} onClick={print} disabled={!code || !!printing} kbd="Enter">
            {m('lp.print')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <div className="grid grid-cols-[minmax(0,1fr)_150px] items-start gap-4">
          <Field label={m('lp.unit')} htmlFor="lp-unit">
            <select id="lp-unit" value={u?.id ?? ''} onChange={(e) => setUnit(e.target.value)} className={inputClass}>
              {product.units.map((x) => (
                <option key={x.id} value={x.id}>
                  {pick(x.name)} · {fmtMoney(x.price)}
                  {x.saleType === 'weight' ? ` / ${pick(unitSymbol(x))}` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label={m('lp.count')} htmlFor="lp-count" error={tried && !valid ? m('lp.range', { max: MAX_LABELS }) : undefined}>
            <NumberInput
              id="lp-count"
              ref={countRef}
              value={count}
              onValueChange={setCount}
              decimals={0}
              placeholder="1"
              className={tried && !valid ? 'border-owe' : undefined}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  print()
                }
              }}
            />
          </Field>
        </div>

        {code ? (
          <div className="grid justify-items-center gap-2 rounded-xl bg-paper-2 px-4 py-5">
            {label && (
              <div style={{ zoom }} aria-hidden="true">
                <BarcodeLabel {...label} />
              </div>
            )}
            <p className="text-center text-2xs text-ink-3">{m('lp.size', { size: `${w} × ${h}` })}</p>
          </div>
        ) : (
          <p className="flex items-start gap-2 rounded-lg border-s-4 border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
            <ScanBarcode className="mt-0.5 size-4 shrink-0" />
            {m('lp.noBarcode')}
          </p>
        )}

        <button type="button" onClick={() => useTabs.getState().open('/settings?section=labels')} className="justify-self-start text-[13px] font-medium text-mada hover:underline">
          {m('lp.design')}
        </button>
      </div>

      {printing > 0 &&
        label &&
        createPortal(
          <div className="print-only">
            <style>{`@media print { @page { size: ${w}mm ${h}mm; margin: 0 } }`}</style>
            <div className="print-area">
              {Array.from({ length: printing }, (_, i) => (
                <BarcodeLabel key={i} {...label} />
              ))}
            </div>
          </div>,
          document.body
        )}
    </Dialog>
  )
}
