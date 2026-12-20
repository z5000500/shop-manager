import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, TriangleAlert } from 'lucide-react'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { fmtCount, fmtWeight, parseFixed } from '@/lib/money'
import { errorText } from '@/lib/bridge'
import type { Product, ProductUnit } from '@/data/types'
import { unitSymbol, useCatalog } from '@/store/catalog'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, NumberInput } from '@/components/ui/Input'
import { toast } from '@/components/ui/Toast'
import { PM } from './messages'

/** a quantity in a unit; a counted unit shows its fraction too */
const fmtIn = (u: Pick<ProductUnit, 'saleType'>, q: number) => (u.saleType === 'weight' ? fmtWeight(q) : q % 1000 === 0 ? fmtCount(q) : fmtWeight(q).replace(/0+$/, ''))

/**
 * «اجعلها أساسية» on a saved product (owner, 2026-11-27): asks how many of the
 * old base unit make one of the new one (filled in when the content is known),
 * shows what the stock becomes, and converts it at once in the database.
 */
export function RebaseDialog({ product, unit, onClose, onDone }: { product: Product | null; unit: ProductUnit | null; onClose: () => void; onDone: (saved: Product, perOld: number | null) => void }) {
  const { t, pick, dir } = useI18n()
  const m = useMessages(PM)
  const rebase = useCatalog((s) => s.rebase)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // a content already known (a carton of 24) is the answer the owner would type
    if (unit) setText(unit.factor ? String(unit.factor) : '')
  }, [unit])

  if (!product || !unit) return null
  const old = product.units[0]
  const tracked = product.stock !== null
  const typed = parseFixed(text, 3)
  const f = typed && typed > 0 ? typed / 1000 : null
  const ready = !busy && (f !== null || (!tracked && !text.trim()))
  const label = (u: ProductUnit) => pick(u.saleType === 'weight' ? unitSymbol(u) : u.name)
  // «10 × 100 جرام» when the unit's own name starts with a number
  const times = (u: ProductUnit) => (/^\d/.test(label(u)) ? ' ×' : '')
  const Arrow = dir === 'rtl' ? ArrowLeft : ArrowRight
  const row = (title: string, q: number) => (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
      <dt className="text-ink-2">{title}</dt>
      <dd className="num flex items-center gap-2 font-medium text-ink">
        <span>
          {fmtIn(old, q)}
          {times(old)} <span className="text-xs font-normal text-ink-3">{label(old)}</span>
        </span>
        <Arrow className="size-4 text-ink-3" />
        <span className="font-semibold">
          {f === null ? '—' : fmtIn(unit, Math.round(q / f))}
          {times(unit)} <span className="text-xs font-normal text-ink-3">{label(unit)}</span>
        </span>
      </dd>
    </div>
  )

  const confirm = async () => {
    if (!ready) return
    setBusy(true)
    try {
      const saved = await rebase(product.id, unit.id, f)
      toast(m('rb.done', { unit: pick(unit.name) }))
      onDone(saved, f)
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={m('rb.title', { unit: pick(unit.name) })}
      description={m('rb.body', { unit: pick(unit.name) })}
      width="max-w-lg"
      footer={
        <>
          <Button onClick={onClose} className="me-auto">
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={() => void confirm()} disabled={!ready}>
            {m('rb.confirm')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void confirm()
        }}
        className="grid gap-5"
      >
        <Field label={m('rb.perOld', { old: pick(old.name), unit: pick(unit.name) })} hint={tracked ? m('rb.perOldHint', { old: pick(old.name), unit: pick(unit.name) }) : m('rb.optional')} htmlFor="rb-per-old">
          <NumberInput id="rb-per-old" autoFocus value={text} onValueChange={setText} decimals={3} placeholder="0" suffix={pick(old.name)} />
        </Field>
        {tracked && (
          <dl className="grid divide-y divide-rule-soft border-y border-rule-soft text-sm">
            {row(m('rb.now'), product.stock ?? 0)}
            {product.reorderAt !== undefined && row(m('rb.reorder'), product.reorderAt)}
          </dl>
        )}
        {tracked && (
          <p className="flex items-start gap-2.5 border-s-4 border-warn-line bg-warn-soft px-4 py-3 text-[13px] leading-relaxed text-ink-2">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" />
            {m('rb.note', { old: pick(old.name) })}
          </p>
        )}
      </form>
    </Dialog>
  )
}
