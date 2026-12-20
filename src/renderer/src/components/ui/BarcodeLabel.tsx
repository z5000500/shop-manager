import type { PointerEvent as RPointerEvent, ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { LABEL_MM, isTextEl, useShop, type LabelEl, type LabelOptions } from '@/store/shop'
import { Barcode } from './Barcode'

export type DragKind = 'move' | 'resize'

/**
 * One product label at its real size in millimetres. Every element sits
 * exactly where the owner placed it in Settings → Barcode labels, so the
 * printed label matches the design. With `onElementPointerDown` the same
 * component becomes the design canvas.
 */
export function BarcodeLabel({
  name,
  unit,
  price,
  code,
  options,
  selected,
  onElementPointerDown
}: {
  name: string
  unit?: string
  price?: string
  code: string
  options?: LabelOptions
  selected?: LabelEl | null
  onElementPointerDown?: (el: LabelEl, kind: DragKind, e: RPointerEvent) => void
}) {
  const shop = useShop((s) => s.org)
  const stored = useShop((s) => s.label)
  const o = options ?? stored
  const [w, h] = LABEL_MM[o.size]
  const editing = !!onElementPointerDown
  const digitsMm = o.showDigits ? 2.8 : 0

  const content: Record<string, ReactNode> = {
    shop: shop.name.ar,
    name,
    unit: unit ?? '',
    price: price ? (
      <>
        <span className="num">{price}</span> <span style={{ fontSize: '0.7em', fontWeight: 400 }}>ر.س</span>
      </>
    ) : null,
    barcode: (
      <div className="flex h-full w-full flex-col">
        <div className="min-h-0 flex-1">
          <Barcode value={code} stretch digits={false} module={1.6} height={30} className="h-full w-full" />
        </div>
        {o.showDigits && (
          <div className="num text-center" dir="ltr" style={{ height: `${digitsMm}mm`, fontSize: '6pt', lineHeight: `${digitsMm}mm`, letterSpacing: '0.04em' }}>
            {code}
          </div>
        )}
      </div>
    )
  }
  // a text part the owner added shows its own words (and a placeholder while it is still empty on the design canvas)
  const contentOf = (k: LabelEl): ReactNode => (isTextEl(k) ? o.elements[k].text || (editing ? '…' : '') : content[k])

  return (
    <div
      dir="rtl"
      className={cn('relative overflow-hidden bg-white text-black', editing ? 'rounded-[0.6mm] ring-1 ring-[#9aa7a0]' : 'rounded-[1mm] border border-dashed border-[#9aa7a0] print:rounded-none print:border-0')}
      style={{ width: `${w}mm`, height: `${h}mm`, fontFamily: '"Readex Pro Variable", sans-serif', breakInside: 'avoid', breakAfter: 'page' }}
    >
      {(Object.keys(o.elements) as LabelEl[]).map((k) => {
        const e = o.elements[k]
        if (!e.visible) return null
        const isSel = editing && selected === k
        return (
          <div
            key={k}
            onPointerDown={editing ? (ev) => onElementPointerDown!(k, 'move', ev) : undefined}
            className={cn('absolute overflow-hidden', editing && 'cursor-move touch-none select-none', editing && (isSel ? 'outline outline-[0.3mm] outline-[#1e56a0]' : 'outline-dashed outline-[0.15mm] outline-[#9aa7a0]/70 hover:outline-[#1e56a0]/60'))}
            style={{
              left: `${e.x}mm`,
              top: `${e.y}mm`,
              width: `${e.w}mm`,
              height: `${e.h}mm`,
              fontSize: `${e.size}pt`,
              fontWeight: e.bold ? 700 : 400,
              textAlign: e.align,
              lineHeight: 1.15,
              overflow: 'hidden'
            }}
          >
            {contentOf(k)}
            {isSel && (
              <span
                onPointerDown={(ev) => {
                  ev.stopPropagation()
                  onElementPointerDown!(k, 'resize', ev)
                }}
                className="absolute bottom-0 right-0 block cursor-nwse-resize bg-[#1e56a0]"
                style={{ width: '1.6mm', height: '1.6mm' }}
                aria-hidden="true"
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
