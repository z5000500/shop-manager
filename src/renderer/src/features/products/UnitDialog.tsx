import { useState } from 'react'
import { Check, Hash, Scale } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import type { SaleType, UnitDef } from '@/data/types'
import { useCatalog } from '@/store/catalog'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, TextInput } from '@/components/ui/Input'
import { toast } from '@/components/ui/Toast'
import { PM } from './messages'

/**
 * Pick one of the shop's units, or create a new one. A new unit is either
 * counted (حبة، كرتون) or measured by weight/volume (كيلو، لتر), which decides
 * how it sells at the counter: whole numbers, or a weight entry.
 */
export function UnitDialog({ open, used, onClose, onPick }: { open: boolean; used: string[]; onClose: () => void; onPick: (def: UnitDef) => void }) {
  const { t, pick } = useI18n()
  const m = useMessages(PM)
  const defs = useCatalog((s) => s.unitDefs)
  const addUnitDef = useCatalog((s) => s.addUnitDef)
  const [selected, setSelected] = useState<string | null>(null)
  const [nameAr, setNameAr] = useState('')
  const [nameEn, setNameEn] = useState('')
  const [kind, setKind] = useState<SaleType>('piece')
  const [symbol, setSymbol] = useState('')

  const reset = () => {
    setSelected(null)
    setNameAr('')
    setNameEn('')
    setKind('piece')
    setSymbol('')
  }
  const close = () => {
    reset()
    onClose()
  }
  const creating = nameAr.trim().length > 0

  const submit = async () => {
    if (creating) {
      let def: UnitDef
      try {
        def = await addUnitDef({
        name: { ar: nameAr.trim(), en: nameEn.trim() || nameAr.trim() },
        saleType: kind,
        symbol: kind === 'weight' ? { ar: symbol.trim() || nameAr.trim(), en: symbol.trim() || nameEn.trim() || nameAr.trim() } : undefined
        })
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e), 'warn')
        return
      }
      toast(m('unit.created', { name: def.name.ar }))
      onPick(def)
    } else {
      const def = defs.find((d) => d.id === selected)
      if (def) onPick(def)
    }
    reset()
  }

  const group = (type: SaleType) => (
    <div className="grid gap-2">
      <div className="flex items-center gap-2 text-[13px] font-medium text-ink-2">
        {type === 'weight' ? <Scale className="size-4 text-credit" /> : <Hash className="size-4 text-rail-ink" />}
        {m(type === 'weight' ? 'unit.weight' : 'unit.count')}
        <span className="font-normal text-ink-3">· {m(type === 'weight' ? 'unit.weightHint' : 'unit.countHint')}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {defs
          .filter((d) => d.saleType === type)
          .map((d) => {
            const inUse = used.includes(d.id)
            const on = selected === d.id && !creating
            return (
              <button
                key={d.id}
                type="button"
                disabled={inUse}
                onClick={() => {
                  setSelected(d.id)
                  setNameAr('')
                }}
                onDoubleClick={() => !inUse && onPick(d)}
                className={cn(
                  'inline-flex h-10 items-center gap-1.5 rounded-lg border px-3.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
                  on ? 'border-rail bg-rail text-on-rail' : 'border-rule bg-field text-ink hover:border-rule-strong hover:bg-paper'
                )}
              >
                {on && <Check className="size-4" />}
                {pick(d.name)}
                {d.symbol && <span className={cn('text-xs font-normal', on ? 'text-white/75' : 'text-ink-3')}>({pick(d.symbol)})</span>}
                {inUse && <span className="text-2xs font-normal">· {m('unit.inUse')}</span>}
              </button>
            )
          })}
      </div>
    </div>
  )

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      title={m('unit.title')}
      width="max-w-2xl"
      footer={
        <>
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!creating && !selected} onClick={submit}>
            {creating ? m('unit.create') : m('unit.add')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <div className="grid gap-4">
          <div className="text-sm font-semibold text-ink">{m('unit.pick')}</div>
          {group('piece')}
          {group('weight')}
        </div>

        <div className="flex items-center gap-3 text-xs text-ink-3">
          <span className="h-px flex-1 bg-rule" />
          {m('unit.or')}
          <span className="h-px flex-1 bg-rule" />
        </div>

        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={m('unit.nameAr')} htmlFor="unit-ar">
              <TextInput id="unit-ar" value={nameAr} onChange={(e) => setNameAr(e.target.value)} placeholder="شدّة، صندوق، جالون…" />
            </Field>
            <Field label={m('unit.nameEn')} htmlFor="unit-en">
              <TextInput id="unit-en" dir="ltr" value={nameEn} onChange={(e) => setNameEn(e.target.value)} placeholder="Pack, crate, gallon…" />
            </Field>
          </div>
          <div className="grid gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{m('unit.kind')}</span>
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={m('unit.kind')}>
              {(['piece', 'weight'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => setKind(k)}
                  className={cn(
                    'flex items-start gap-3 rounded-lg border-[1.5px] p-3.5 text-start transition-colors',
                    kind === k ? (k === 'weight' ? 'border-credit bg-credit-soft' : 'border-rail bg-select') : 'border-rule bg-field hover:bg-paper'
                  )}
                >
                  <span className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full', k === 'weight' ? 'bg-credit-soft text-credit' : 'bg-paper-2 text-rail-ink')}>
                    {k === 'weight' ? <Scale className="size-4" /> : <Hash className="size-4" />}
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-ink">{m(k === 'weight' ? 'unit.weight' : 'unit.count')}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-ink-2">{m(k === 'weight' ? 'unit.weightHint' : 'unit.countHint')}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
          {kind === 'weight' && (
            <div className="max-w-xs">
              <Field label={m('unit.symbol')} hint={m('unit.symbolHint')} htmlFor="unit-sym">
                <TextInput id="unit-sym" value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="لتر" />
              </Field>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  )
}
