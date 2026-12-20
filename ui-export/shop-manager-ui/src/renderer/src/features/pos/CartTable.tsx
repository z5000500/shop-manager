import { useEffect, useRef, useState } from 'react'
import { Popover } from 'radix-ui'
import { MessageSquarePlus, MessageSquareText, Minus, Plus, Scale, ScanBarcode, Trash2 } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { fmtCount, fmtMoney, fmtWeight, lineAmount } from '@/lib/money'
import { Kbd } from '@/components/ui/Kbd'
import { Button } from '@/components/ui/Button'
import { useCart, type CartLine } from './cart'
import { EditableAmount } from './EditableAmount'

/**
 * Columns follow the space the cart actually gets (container query), not the
 * window: on a laptop the unit moves under the product name so the name keeps
 * its room; on a wide counter screen it gets its own column.
 * Order: # · product · unit · qty · price · total · note · remove
 */
const GRID =
  'grid items-center gap-2 grid-cols-[24px_minmax(0,1fr)_112px_82px_92px_36px_34px] @min-[880px]:grid-cols-[30px_minmax(0,1fr)_88px_138px_100px_108px_48px_40px]'

interface CartTableProps {
  onCommitPrice: (line: CartLine, price: number) => void
  onCommitTotal: (line: CartLine, total: number) => void
  onReweigh: (line: CartLine) => void
}

export function CartTable({ onCommitPrice, onCommitTotal, onReweigh }: CartTableProps) {
  const { t, pick, dir } = useI18n()
  const lines = useCart((s) => s.lines)
  const selected = useCart((s) => s.selected)
  const select = useCart((s) => s.select)
  const setQty = useCart((s) => s.setQty)
  const remove = useCart((s) => s.remove)
  const bodyRef = useRef<HTMLDivElement>(null)

  // keep the selected (usually the newest) line in view
  useEffect(() => {
    bodyRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected, lines.length])

  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <div className={cn(GRID, 'h-11 shrink-0 border-b border-rule px-6 text-xs font-medium text-ink-3 @min-[880px]:px-8')}>
        <span>{t('pos.col.no')}</span>
        <span>{t('pos.col.product')}</span>
        <span className="hidden @min-[880px]:block">{t('pos.col.unit')}</span>
        <span className="text-center">{t('pos.col.qty')}</span>
        <span className="text-end">{t('pos.col.price')}</span>
        <span className="text-end">{t('pos.col.total')}</span>
        <span className="text-center">{t('pos.col.note')}</span>
        <span />
      </div>

      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto" role="list">
        {lines.length === 0 && <EmptyCart />}
        {lines.map((l, i) => {
          const isSel = l.key === selected
          const weight = l.saleType === 'weight'
          const edited = l.unitPrice !== l.listPrice
          return (
            <div
              key={l.key}
              role="listitem"
              data-selected={isSel}
              onClick={() => select(l.key)}
              className={cn(GRID, 'min-h-[64px] border-b border-rule-soft px-6 py-3 text-[14.5px] transition-colors short:min-h-[54px] short:py-1.5 @min-[880px]:px-8', isSel ? 'bg-select' : 'hover:bg-paper-2/60')}
            >
              <span className="num text-xs text-ink-3">{i + 1}</span>

              <span className="min-w-0">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-medium text-ink">{pick(l.name)}</span>
                  {weight ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-credit-line px-2 text-2xs leading-5 text-credit">
                      <Scale className="size-3" />
                      {t('pos.byWeight')}
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-full bg-paper-2 px-2 text-2xs leading-5 text-ink-2 @min-[880px]:hidden">{pick(l.unitName)}</span>
                  )}
                </span>
                <span dir="auto" className="block truncate text-xs text-ink-3" style={{ textAlign: dir === 'rtl' ? 'right' : 'left' }}>
                  {pick({ ar: l.name.en, en: l.name.ar })}
                  {l.plu ? ` · PLU ${l.plu}` : l.barcode ? ` · ${l.barcode}` : ''}
                </span>
                {l.note && (
                  <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-mada">
                    <MessageSquareText className="size-3 shrink-0" />
                    <span className="truncate">{l.note}</span>
                  </span>
                )}
              </span>

              <span className="hidden truncate text-ink-2 @min-[880px]:block">{pick(l.unitName)}</span>

              <span className="flex justify-center">
                {weight ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onReweigh(l)
                    }}
                    className="inline-flex h-9 w-full max-w-[124px] items-center justify-center gap-1.5 rounded-lg border border-rule bg-field px-2 font-medium hover:border-rule-strong"
                    title={t('weight.title')}
                  >
                    <span className="num">{fmtWeight(l.qty)}</span> <span className="text-xs font-normal text-ink-3">{pick(l.symbol ?? { ar: t('common.kg'), en: t('common.kg') })}</span>
                  </button>
                ) : (
                  <span className="inline-flex h-9 items-stretch overflow-hidden rounded-lg border border-rule bg-field" onClick={(e) => e.stopPropagation()}>
                    <button type="button" aria-label="−" onClick={() => (l.qty > 1000 ? setQty(l.key, l.qty - 1000) : remove(l.key))} className="w-8 text-ink-2 hover:bg-paper-2 hover:text-ink @min-[880px]:w-9">
                      <Minus className="mx-auto size-4" />
                    </button>
                    <span className="flex min-w-[44px] items-center justify-center border-x border-rule-soft @min-[880px]:min-w-[52px]">
                      <EditableQty line={l} />
                    </span>
                    <button type="button" aria-label="+" onClick={() => setQty(l.key, l.qty + 1000)} className="w-8 text-ink-2 hover:bg-paper-2 hover:text-ink @min-[880px]:w-9">
                      <Plus className="mx-auto size-4" />
                    </button>
                  </span>
                )}
              </span>

              <span className="flex flex-col items-end">
                <EditableAmount
                  value={l.unitPrice}
                  decimals={2}
                  label={t('pos.editPrice')}
                  onCommit={(v) => onCommitPrice(l, v)}
                  display={<span className={cn(edited && 'font-semibold text-mada')}>{fmtMoney(l.unitPrice)}</span>}
                />
                {edited && <span className="num text-2xs text-ink-3 line-through">{fmtMoney(l.listPrice)}</span>}
                {l.approvedBelowMin && <span className="text-2xs text-warn">{t('pos.approvedByManager')}</span>}
              </span>

              <span className="flex justify-end">
                <EditableAmount
                  value={lineAmount(l.unitPrice, l.qty)}
                  decimals={2}
                  label={t('pos.editTotal')}
                  onCommit={(v) => onCommitTotal(l, v)}
                  display={<span className="font-semibold text-ink">{fmtMoney(lineAmount(l.unitPrice, l.qty))}</span>}
                />
              </span>

              <span className="flex justify-center">
                <NoteButton line={l} />
              </span>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  remove(l.key)
                }}
                className="inline-flex size-9 items-center justify-center rounded-lg text-ink-3 hover:bg-owe-soft hover:text-owe"
                aria-label={t('pos.removeLine')}
                title={`${t('pos.removeLine')} (Delete)`}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Per-line note: printed under the item on the receipt, only when written. F4 opens it for the selected line. */
function NoteButton({ line }: { line: CartLine }) {
  const { t, pick, dir } = useI18n()
  const noteKey = useCart((s) => s.noteKey)
  const openNote = useCart((s) => s.openNote)
  const setNote = useCart((s) => s.setNote)
  const open = noteKey === line.key
  const [draft, setDraft] = useState(line.note ?? '')

  useEffect(() => {
    if (open) setDraft(line.note ?? '')
  }, [open, line.note])

  const save = () => {
    setNote(line.key, draft)
    openNote(null)
  }

  return (
    <Popover.Root open={open} onOpenChange={(o) => openNote(o ? line.key : null)}>
      <Popover.Trigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          className={cn(
            'inline-flex size-9 items-center justify-center rounded-lg transition-colors',
            line.note ? 'bg-mada-soft text-mada hover:bg-mada-soft/70' : 'text-ink-3 hover:bg-paper-2 hover:text-ink'
          )}
          aria-label={line.note ? `${t('pos.col.note')}: ${line.note}` : t('pos.note.add')}
          title={line.note ? line.note : `${t('pos.note.add')} (F4)`}
        >
          {line.note ? <MessageSquareText className="size-4" /> : <MessageSquarePlus className="size-4" />}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          dir={dir}
          side="bottom"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          onClick={(e) => e.stopPropagation()}
          className="z-50 w-[340px] rounded-2xl bg-sheet p-5 shadow-pop outline-none data-[state=open]:animate-pop-in"
        >
          <div className="text-[14px] font-semibold text-ink">{t('pos.note.title', { name: pick(line.name) })}</div>
          <p className="mt-1 text-xs leading-relaxed text-ink-3">{t('pos.note.hint')}</p>
          <textarea
            autoFocus
            value={draft}
            maxLength={120}
            rows={2}
            onChange={(e) => setDraft(e.target.value.replace(/\n/g, ' '))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                save()
              }
            }}
            placeholder={t('pos.note.placeholder')}
            className="mt-3 w-full resize-none rounded-lg border border-rule bg-field px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-mada focus:ring-2 focus:ring-mada-line"
          />
          <div className="mt-1 text-end text-2xs text-ink-3">
            <span className="num">{draft.length}</span>/<span className="num">120</span>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <Button size="sm" variant="primary" onClick={save} kbd="Enter">
              {t('common.save')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => openNote(null)}>
              {t('common.cancel')}
            </Button>
            {line.note && (
              <Button
                size="sm"
                variant="ghost"
                className="ms-auto text-owe hover:bg-owe-soft hover:text-owe"
                onClick={() => {
                  setNote(line.key, '')
                  openNote(null)
                }}
              >
                {t('pos.note.remove')}
              </Button>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function EditableQty({ line }: { line: CartLine }) {
  const setQty = useCart((s) => s.setQty)
  const { t } = useI18n()
  return (
    <EditableAmount
      value={line.qty / 1000}
      decimals={0}
      label={t('pos.col.qty')}
      onCommit={(v) => setQty(line.key, v * 1000)}
      className="mx-0 px-1.5 text-center"
      display={<span className="font-semibold">{fmtCount(line.qty)}</span>}
    />
  )
}

function EmptyCart() {
  const { t } = useI18n()
  return (
    <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center px-6 py-8 text-center short:py-4">
      <div className="mb-4 flex size-14 items-center justify-center rounded-2xl border border-rule bg-field text-rail-ink short:mb-3 short:size-11">
        <ScanBarcode className="size-7 short:size-6" strokeWidth={1.5} />
      </div>
      <h2 className="text-lg font-semibold text-ink">{t('pos.empty.title')}</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-2">{t('pos.empty.body')}</p>
      <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-3 text-[13px] text-ink-2 short:mt-3 short:gap-y-2">
        {(
          [
            ['F2', t('common.search')],
            ['F4', t('pos.col.note')],
            ['F5–F8', t('pay.cash') + ' / ' + t('pay.madaShort') + ' / …'],
            ['F9', t('pos.hold')],
            ['F10', t('pay.split')],
            ['F12', t('pos.finish')]
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="flex items-center gap-2">
            <dt>
              <Kbd>{k}</Kbd>
            </dt>
            <dd className="truncate">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
