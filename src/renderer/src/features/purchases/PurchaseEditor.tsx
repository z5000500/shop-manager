import { useEffect, useMemo, useRef, useState } from 'react'
import { Info, Search, Trash2, UserPlus } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { fmtMoney, lineAmount, parseFixed, parseMoney, round, splitGross } from '@/lib/money'
import { grossOf, netOf } from '@/lib/vatBoxes'
import { INK_HEX } from '@/components/ui/Plate'
import type { Product, PurchasePayMethod } from '@/data/types'
import { accountBalance, currentShiftOf, useDb, type PurchaseLineTyped } from '@/store/db'
import { live } from '@/store/live'
import { errorText } from '@/lib/bridge'
import { unitSymbol, useCatalog } from '@/store/catalog'
import { findByBarcode, findByPlu, search, type Hit } from '@/features/pos/catalog'
import { AccountDialog } from '@/features/accounts/dialogs'
import { dateToIso, todayStr } from '@/features/accounts/ledger'
import { ReasonField } from '@/features/invoices/shared'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Field, NumberInput, TextInput, inputClass } from '@/components/ui/Input'
import { Money } from '@/components/ui/Money'
import { Plate } from '@/components/ui/Plate'
import { toast } from '@/components/ui/Toast'
import { UM } from './messages'
import { SupplierPicker } from './SupplierPicker'

interface Row {
  key: string
  product: Product
  unitId: string
  qty: string
  /** «التكلفة للوحدة»: unit cost before VAT */
  cost: string
  /** «مع الضريبة»: unit cost with VAT, the figure the line is worked out from */
  costInc: string
  /** «الإجمالي» as typed from the supplier's invoice; the unit cost is worked back from it and the total is kept exactly */
  total: string
  typedTotal: boolean
  /** content of a non-base unit, asked only when it is not known yet */
  factor: string
}

export type EditorMode = 'purchase' | 'return'

let seq = 0
const GRID = 'grid grid-cols-[minmax(0,1fr)_112px_92px_104px_104px_108px_36px] gap-2.5'
const s2 = (h: number) => (h / 100).toFixed(2)
const PAY: { id: PurchasePayMethod; key: 'pay.cash' | 'pay.madaShort' | 'pay.transfer' }[] = [
  { id: 'cash', key: 'pay.cash' },
  { id: 'mada', key: 'pay.madaShort' },
  { id: 'transfer', key: 'pay.transfer' }
]
const emptyPaid = (): Record<PurchasePayMethod, string> => ({ cash: '', mada: '', transfer: '' })

/**
 * One form for both directions: a purchase brings goods in (only its unpaid
 * part becomes a supplier debt); a return sends goods back and its whole
 * value comes off the supplier balance.
 */
export function PurchaseEditor({ mode, onClose, onSaved }: { mode: EditorMode | null; onClose: () => void; onSaved: (number: string) => void }) {
  const { t, pick } = useI18n()
  const m = useMessages(UM)
  const accounts = useDb((s) => s.accounts)
  const txs = useDb((s) => s.transactions)
  const purchases = useDb((s) => s.purchases)
  const addPurchase = useDb((s) => s.addPurchase)
  const addPurchaseReturn = useDb((s) => s.addPurchaseReturn)
  const saving = useRef(false)
  const [supplierId, setSupplierId] = useState('')
  const [ref, setRef] = useState('')
  const [fromPurchase, setFromPurchase] = useState('')
  const [date, setDate] = useState(todayStr())
  const [rows, setRows] = useState<Row[]>([])
  const [q, setQ] = useState('')
  // what was paid on the spot, by each way of paying: a purchase may be part cash, part card, the rest on account
  const [paid, setPaid] = useState(emptyPaid)
  const [note, setNote] = useState('')
  const [reason, setReason] = useState('')
  const [newSupplier, setNewSupplier] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const open = mode !== null
  const isReturn = mode === 'return'

  useEffect(() => {
    if (!mode) return
    setSupplierId('')
    setRef('')
    setFromPurchase('')
    setDate(todayStr())
    setRows([])
    setQ('')
    setPaid(emptyPaid())
    setNote('')
    setReason('')
    setShowErrors(false)
  }, [mode])

  // a deleted account stays for its history but takes no new purchases
  const suppliers = useMemo(() => accounts.filter((a) => a.type === 'creditor' && !a.deletedAt), [accounts])
  const supplier = suppliers.find((a) => a.id === supplierId)
  const currency = supplier?.currency ?? 'SAR'
  const supplierPurchases = purchases.filter((p) => p.supplierAccountId === supplierId && p.status === 'received').sort((a, b) => b.date.localeCompare(a.date))
  const hits = useMemo(() => (q.trim() && !/^\d{8,}$/.test(q.trim()) ? search(q, 6) : []), [q])

  const lines: (PurchaseLineTyped & { key: string; needsFactor: boolean })[] = rows.map((r) => {
    const units = r.product.units
    const i = Math.max(0, units.findIndex((u) => u.id === r.unitId))
    const u = units[i]
    const qty = parseFixed(r.qty, 3) ?? 0
    const cost = parseMoney(r.costInc) ?? 0
    // a typed total is the line's figure (as on the supplier's paper); otherwise qty × cost
    const typed = r.typedTotal ? parseMoney(r.total) : null
    const gross = typed !== null && typed > 0 ? typed : lineAmount(cost, qty)
    const { net, tax } = splitGross(gross, r.product.taxRate)
    const typedFactor = parseFixed(r.factor, 3)
    const factor = i === 0 ? 1 : u.factor ?? (typedFactor ? typedFactor / 1000 : null)
    return {
      key: r.key,
      productId: r.product.id,
      unitId: u.id,
      name: r.product.name,
      unitName: u.name,
      saleType: u.saleType,
      qty,
      cost,
      taxRate: r.product.taxRate,
      net,
      tax,
      gross,
      stockQty: r.product.stock === null ? null : factor ? Math.round(qty * factor) : null,
      needsFactor: i > 0 && !u.factor,
      // the content typed for a unit that had none is kept on the product with the purchase
      factor: i > 0 && !u.factor && typedFactor ? typedFactor / 1000 : undefined
    }
  })
  const total = lines.reduce((a, l) => a + l.gross, 0)
  const net = lines.reduce((a, l) => a + l.net, 0)
  const payments = PAY.map((p) => ({ method: p.id, amount: parseMoney(paid[p.id]) ?? 0 })).filter((p) => p.amount > 0)
  const paidNow = payments.reduce((a, p) => a + p.amount, 0)
  const credit = Math.max(total - paidNow, 0)
  const balance = supplier ? accountBalance(supplier, txs) : 0
  const balanceAfter = isReturn ? balance - total : balance + credit

  const add = (hit: Hit) => {
    const cost = s2(splitGross(hit.unit.cost, hit.product.taxRate).net)
    setRows((rs) => [...rs, { key: `pr${seq++}`, product: hit.product, unitId: hit.unit.id, qty: hit.unit.saleType === 'weight' ? '1.000' : '1', cost, costInc: s2(hit.unit.cost), total: '', typedTotal: false, factor: '' }])
    setQ('')
  }
  const patchRow = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  // a change to the unit, the quantity or the cost gives the total back to qty × cost
  const setRow = (key: string, patch: Partial<Row>) => patchRow(key, { typedTotal: false, ...patch })
  /** «الإجمالي» typed: the unit cost follows (total ÷ quantity), the unit and quantity stay as they are */
  const typeTotal = (r: Row, v: string) => {
    const amount = parseMoney(v)
    const qty = parseFixed(r.qty, 3) ?? 0
    if (amount === null || qty <= 0) return setRow(r.key, { total: v, typedTotal: true })
    const costInc = s2(round((amount * 1000) / qty))
    setRow(r.key, { total: v, typedTotal: true, costInc, cost: netOf(costInc, r.product.taxRate) })
  }

  /** a return can start from the purchase it sends goods back from */
  const fillFrom = (purchaseId: string) => {
    setFromPurchase(purchaseId)
    const p = purchases.find((x) => x.id === purchaseId)
    if (!p) return
    const products = useCatalog.getState().products
    setRows(
      p.lines
        .map((l) => {
          const product = products.find((x) => x.id === l.productId)
          if (!product) return null
          // the purchase's own unit cost and VAT rate, not today's
          const qty = l.saleType === 'weight' ? (l.qty / 1000).toFixed(3) : String(l.qty / 1000)
          return { key: `pr${seq++}`, product, unitId: l.unitId, qty, cost: s2(splitGross(l.cost, l.taxRate).net), costInc: s2(l.cost), total: '', typedTotal: false, factor: '' }
        })
        .filter((r): r is Row => r !== null)
    )
  }

  const save = async () => {
    if (saving.current) return
    if (!supplier) {
      setShowErrors(true)
      return toast(m('ed.needSupplier'), 'warn')
    }
    if (!lines.length) return toast(m('ed.needLines'), 'warn')
    if (lines.some((l) => l.qty <= 0 || l.cost <= 0)) {
      setShowErrors(true)
      return toast(m('ed.needQty'), 'warn')
    }
    if (isReturn && !reason.trim()) {
      setShowErrors(true)
      return toast(m('ret.needReason'), 'warn')
    }
    if (!isReturn && paidNow > total) return toast(m('ed.overPaid'), 'warn')
    // cash paid to the supplier comes out of the drawer, so it belongs to the open shift
    if (live.purchases && !isReturn && payments.some((p) => p.method === 'cash') && !currentShiftOf(useDb.getState().shifts)) return toast(t('cash.noShift'), 'warn')
    const clean = lines.map(({ key: _k, needsFactor: _n, ...l }) => l)
    const amount = `${fmtMoney(isReturn ? total : credit)} ${t(`cur.${currency}` as 'cur.SAR')}`
    saving.current = true
    try {
      if (isReturn) {
        const linked = purchases.find((p) => p.id === fromPurchase)
        const r = await addPurchaseReturn({ supplierAccountId: supplier.id, purchaseId: linked?.id, purchaseNumber: linked?.number, date: dateToIso(date), currency, lines: clean, net, tax: total - net, total, reason: reason.trim() })
        toast(m('ret.saved', { no: r.number, amount }))
        return onSaved(r.number)
      }
      // each product's cost follows its own «متوسط التكلفة» choice (owner, 2026-11-05): the database applies it
      const p = await addPurchase({
        supplierAccountId: supplier.id,
        supplierRef: ref.trim() || undefined,
        date: dateToIso(date),
        currency,
        lines: clean,
        net,
        tax: total - net,
        total,
        paid: payments,
        credit,
        note: note.trim() || undefined
      })
      toast(p.credit > 0 ? m('ed.savedCredit', { no: p.number, amount }) : m('ed.saved', { no: p.number }))
      onSaved(p.number)
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      saving.current = false
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={isReturn ? m('ret.title') : m('ed.title')}
      width="max-w-[1240px]"
      footer={
        <>
          <Button onClick={onClose} className="me-auto">
            {t('common.cancel')}
          </Button>
          <Button variant={isReturn ? 'danger' : 'primary'} onClick={save}>
            {isReturn ? m('ret.save') : m('ed.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-6">
        {isReturn && (
          <p className="flex items-start gap-2.5 border-s-4 border-mada-line bg-mada-soft px-4 py-2.5 text-[13px] leading-relaxed text-ink">
            <Info className="mt-0.5 size-4 shrink-0 text-mada" />
            {m('ret.howItWorks')}
          </p>
        )}
        <div className="grid items-start gap-x-5 gap-y-4 md:grid-cols-3">
          <Field label={m('ed.supplier')} htmlFor="pu-sup" error={showErrors && !supplier ? m('ed.needSupplier') : undefined}>
            <div className="flex gap-1.5">
              <SupplierPicker
                id="pu-sup"
                accounts={suppliers}
                value={supplierId}
                onChange={(id) => {
                  setSupplierId(id)
                  setFromPurchase('')
                }}
                placeholder={m('ed.findSupplier')}
                empty={m('ed.noSupplier')}
                invalid={showErrors && !supplier}
              />
              {!isReturn && (
                <button
                  type="button"
                  onClick={() => setNewSupplier(true)}
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-rule bg-field text-ink-2 hover:border-rule-strong hover:text-rail-ink"
                  title={m('ed.newSupplier')}
                  aria-label={m('ed.newSupplier')}
                >
                  <UserPlus className="size-4" />
                </button>
              )}
            </div>
          </Field>
          {isReturn ? (
            <Field label={m('ret.fromPurchase')} htmlFor="pu-from">
              <select id="pu-from" value={fromPurchase} disabled={!supplier} onChange={(e) => (e.target.value ? fillFrom(e.target.value) : setFromPurchase(''))} className={inputClass}>
                <option value="">{m('ret.noPurchase')}</option>
                {supplierPurchases.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.number} · {fmtMoney(p.total)}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label={m('supplierRef')} htmlFor="pu-ref">
              <TextInput id="pu-ref" dir="ltr" value={ref} onChange={(e) => setRef(e.target.value)} className="num" />
            </Field>
          )}
          <Field label={m('ed.date')} htmlFor="pu-date">
            <input id="pu-date" type="date" max={todayStr()} value={date} onChange={(e) => setDate(e.target.value)} className={cn(inputClass, 'num')} />
          </Field>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[240px] flex-1">
                <label className="flex h-10 items-center gap-2.5 rounded-lg border border-rule bg-field px-3 focus-within:border-mada focus-within:ring-2 focus-within:ring-mada-line">
                  <Search className="size-4 text-ink-3" />
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return
                      e.preventDefault()
                      const exact = findByBarcode(q.trim()) ?? findByPlu(q.trim())
                      if (exact) add(exact)
                      else if (hits[0]) add(hits[0])
                    }}
                    placeholder={m('ed.add')}
                    className="h-full flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3"
                  />
                </label>
                {hits.length > 0 && (
                  <ul className="absolute inset-x-0 top-11 z-10 max-h-64 overflow-y-auto rounded-xl bg-sheet p-1.5 shadow-pop">
                    {hits.map((h) => (
                      <li key={h.unit.id}>
                        <button type="button" onClick={() => add(h)} className="flex w-full items-center justify-between gap-4 rounded-lg px-3 py-2.5 text-start text-sm hover:bg-paper-2">
                          <span className="min-w-0 truncate">
                            <span className="font-medium text-ink">{pick(h.product.name)}</span> <span className="text-ink-3">· {pick(h.unit.name)}</span>
                          </span>
                          <span className="num text-xs text-ink-3">{fmtMoney(h.unit.cost)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className={cn(GRID, 'mt-3 items-center border-b border-rule pb-2 text-xs font-medium text-ink-2')}>
              <span>{m('ed.col.item')}</span>
              <span>{m('ed.col.unit')}</span>
              <span>{m('ed.col.qty')}</span>
              <span>{m('ed.col.cost')}</span>
              <span>{m('ed.col.costInc')}</span>
              <span className="text-end">{m('ed.col.total')}</span>
              <span />
            </div>
            {rows.length === 0 && <p className="py-8 text-center text-sm text-ink-3">{isReturn ? m('ret.empty') : m('ed.empty')}</p>}
            {rows.map((r) => {
              const l = lines.find((x) => x.key === r.key)!
              const base = r.product.units[0]
              const baseName = pick(base.saleType === 'weight' ? unitSymbol(base) : base.name)
              const unit = r.product.units.find((u) => u.id === r.unitId)!
              const bad = showErrors && (l.qty <= 0 || l.cost <= 0)
              const qtyLabel = l.stockQty !== null ? String(l.stockQty / 1000) : ''
              return (
                <div key={r.key} className={cn(GRID, 'items-start border-b border-rule-soft py-2.5')}>
                  <div className="min-w-0 pt-1">
                    <div className="truncate text-sm font-medium text-ink">{pick(r.product.name)}</div>
                    {l.stockQty !== null && l.qty > 0 && (
                      <div className={cn('text-2xs', isReturn ? 'text-owe' : 'text-cash')}>{isReturn ? m('ret.stockOut', { qty: qtyLabel, unit: baseName }) : m('stockIn', { qty: qtyLabel, unit: baseName })}</div>
                    )}
                    {l.needsFactor && (
                      <div className="mt-1.5 grid max-w-[260px] gap-1">
                        <span className="text-2xs font-medium text-warn">{m('ed.factorAsk', { base: baseName, unit: pick(unit.name) })}</span>
                        <NumberInput value={r.factor} onValueChange={(v) => patchRow(r.key, { factor: v })} decimals={3} className="h-8" placeholder="0" title={m('ed.factorHint')} />
                      </div>
                    )}
                  </div>
                  <select value={r.unitId} onChange={(e) => setRow(r.key, { unitId: e.target.value })} className={cn(inputClass, 'h-10')} aria-label={m('ed.col.unit')}>
                    {r.product.units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {pick(u.name)}
                      </option>
                    ))}
                  </select>
                  <NumberInput value={r.qty} onValueChange={(v) => setRow(r.key, { qty: v })} decimals={unit.saleType === 'weight' ? 3 : 0} className={cn(bad && l.qty <= 0 && 'border-owe')} aria-label={m('ed.col.qty')} />
                  <NumberInput value={r.cost} onValueChange={(v) => setRow(r.key, { cost: v, costInc: grossOf(v, l.taxRate) })} className={cn(bad && l.cost <= 0 && 'border-owe')} aria-label={m('ed.col.cost')} />
                  <NumberInput value={r.costInc} onValueChange={(v) => setRow(r.key, { costInc: v, cost: netOf(v, l.taxRate) })} className={cn(bad && l.cost <= 0 && 'border-owe')} aria-label={m('ed.col.costInc')} />
                  <NumberInput value={r.typedTotal ? r.total : s2(l.gross)} onValueChange={(v) => typeTotal(r, v)} className={cn('font-semibold', bad && l.cost <= 0 && 'border-owe')} aria-label={m('ed.col.total')} title={m('ed.totalHint')} />
                  <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} className="inline-flex size-9 items-center justify-center rounded-md text-ink-3 hover:bg-owe-soft hover:text-owe" aria-label={t('common.remove')}>
                    <Trash2 className="size-4" />
                  </button>
                </div>
              )
            })}
          </div>

          <aside className="grid content-start gap-5">
            {isReturn ? (
              <>
                <Plate size="md" ink="cash" label={m('ret.deduct')} amount={total} currency={currency}>
                  {m('net')} {fmtMoney(net)} · {m('vat')} {fmtMoney(total - net)}
                </Plate>
                {supplier && (
                  <dl className="grid gap-3 border-y border-rule-soft py-4 text-sm">
                    <div className="flex items-baseline justify-between">
                      <dt className="text-ink-2">{m('supplierBalance')}</dt>
                      <dd>
                        <Money value={balance} currency={currency} className="text-ink" />
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between">
                      <dt className="text-ink-2">{m('ret.balanceAfter')}</dt>
                      <dd>
                        <Money value={balanceAfter} currency={currency} className={cn('font-semibold', balanceAfter < 0 ? 'text-cash' : 'text-ink')} />
                      </dd>
                    </div>
                  </dl>
                )}
                <ReasonField label={m('ret.reason')} value={reason} onChange={setReason} placeholder={m('ret.reasonPh')} invalid={showErrors && !reason.trim()} examples={[m('ret.r1'), m('ret.r2'), m('ret.r3'), m('ret.r4')]} />
              </>
            ) : (
              <>
                <Plate size="md" ink="rail" label={m('total')} amount={total} currency={currency}>
                  {m('net')} {fmtMoney(net)} · {m('vat')} {fmtMoney(total - net)}
                </Plate>

                <div className="grid gap-4 border-t border-rule-soft pt-5">
                  <div className="grid gap-2.5">
                    <span className="text-[13px] font-medium text-ink-2">{m('ed.paidNow')}</span>
                    {PAY.map((p) => (
                      <div key={p.id} className="grid grid-cols-[1fr_150px] items-center gap-3">
                        <label htmlFor={`pu-paid-${p.id}`} className="flex items-center gap-2 text-sm text-ink-2">
                          <span className="size-2.5 rounded-full" style={{ background: INK_HEX[p.id] }} />
                          {t(p.key)}
                        </label>
                        <NumberInput id={`pu-paid-${p.id}`} value={paid[p.id]} onValueChange={(v) => setPaid({ ...paid, [p.id]: v })} placeholder="0.00" suffix={t(`cur.${currency}` as 'cur.SAR')} />
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-1.5">
                    <Button size="sm" onClick={() => setPaid({ ...emptyPaid(), cash: s2(total) })} disabled={!total}>
                      {m('ed.allCash')}
                    </Button>
                    <Button size="sm" onClick={() => setPaid(emptyPaid())}>
                      {m('ed.allCredit')}
                    </Button>
                  </div>
                  <div className="flex items-baseline justify-between border-t border-rule-soft pt-4 text-sm">
                    <span className="text-ink-2">{m('ed.rest')}</span>
                    <Money value={credit} currency={currency} className={cn('font-semibold', credit ? 'text-owe' : 'text-ink-3')} />
                  </div>
                  {supplier && (
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="text-ink-3">{m('ed.balanceAfter')}</span>
                      <Money value={balanceAfter} currency={currency} className="text-ink-2" />
                    </div>
                  )}
                  <p className="text-2xs leading-relaxed text-ink-3">{m('onAccountHint')}</p>
                </div>

                {currency !== 'SAR' && <p className="text-xs text-ink-3">{m('ed.otherCurrency', { cur: currency })}</p>}
                <Field label={m('ed.note')} htmlFor="pu-note">
                  <TextInput id="pu-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} />
                </Field>
              </>
            )}
          </aside>
        </div>
      </div>

      <AccountDialog
        open={newSupplier}
        preset={{ type: 'creditor', kind: 'supplier', category: 'suppliers' }}
        onClose={() => setNewSupplier(false)}
        onCreated={(a) => setSupplierId(a.id)}
      />
    </Dialog>
  )
}
