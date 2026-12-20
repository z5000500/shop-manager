import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@/lib/i18n'
import { fmtMoney, parseFixed, parseMoney, type Halalas, type Milli } from '@/lib/money'
import type { Invoice, PaymentMethod, Product, ProductUnit } from '@/data/types'
import { toast } from '@/components/ui/Toast'
import { TopbarSlot } from '@/components/shell/Topbar'
import { useSettings } from '@/store/settings'
import { nextInvoiceNumber, useDb } from '@/store/db'
import { ScanBar } from './ScanBar'
import { CartTable } from './CartTable'
import { QuickTiles } from './QuickTiles'
import { PaymentPanel } from './PaymentPanel'
import { findByBarcode, findByPlu, splitQtyPrefix, type Hit } from './catalog'
import { computeTotals, priceForTotal, useCart, weightForAmount, type CartLine } from './cart'
import { ApprovalDialog, CancelDialog, CustomerDialog, DiscountDialog, DoneDialog, HeldDialog, WeightDialog } from './dialogs'

type WeighTarget = { product: Product; unit: ProductUnit; qty?: Milli; lineKey?: string }
type Approval = { line: CartLine; price: Halalas }

const dialogOpen = () => !!document.querySelector('[role="dialog"]')
const typingIn = (el: EventTarget | null) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement

export function PosPage() {
  const { t, pick } = useI18n()
  const scanRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [weigh, setWeigh] = useState<WeighTarget | null>(null)
  const [approval, setApproval] = useState<Approval | null>(null)
  const [customerOpen, setCustomerOpen] = useState(false)
  const [discountOpen, setDiscountOpen] = useState(false)
  const [heldOpen, setHeldOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [done, setDone] = useState<Invoice | null>(null)

  const lines = useCart((s) => s.lines)
  const discount = useCart((s) => s.discount)
  const totals = useMemo(() => computeTotals(lines, discount), [lines, discount])
  const invoiceNo = useDb((s) => nextInvoiceNumber(s.invoices))
  const policy = useSettings((s) => s.belowMinPolicy)

  const focusScan = useCallback(() => requestAnimationFrame(() => scanRef.current?.focus()), [])

  /* ---------- adding items ---------- */
  const addHit = useCallback(
    (hit: Hit, qtyText: string | null) => {
      const cart = useCart.getState()
      setQuery('')
      if (hit.unit.saleType === 'weight') {
        const preset = qtyText ? parseFixed(qtyText, 3) : null
        if (preset && preset > 0) cart.add(hit.product, hit.unit, preset)
        else return setWeigh({ product: hit.product, unit: hit.unit }) // the dialog takes focus
      } else {
        const n = qtyText ? Number.parseInt(qtyText, 10) : 1
        cart.add(hit.product, hit.unit, Math.max(1, n || 1) * 1000)
      }
      focusScan()
    },
    [focusScan]
  )

  const submitCode = useCallback(
    (raw: string) => {
      const { qty, rest } = splitQtyPrefix(raw)
      const hit = findByBarcode(rest) ?? findByPlu(rest)
      if (hit) return addHit(hit, qty)
      toast(t('pos.notFoundBarcode', { code: rest }), 'warn')
      setQuery('')
    },
    [addHit, t]
  )

  /* ---------- price / total edits (the owner asked for both to be editable) ---------- */
  const commitPrice = useCallback(
    (line: CartLine, price: Halalas) => {
      if (price < line.minPrice) {
        if (policy === 'block') return toast(t('pos.belowMin', { min: fmtMoney(line.minPrice) }), 'warn')
        return setApproval({ line, price })
      }
      useCart.getState().setPrice(line.key, price)
    },
    [policy, t]
  )

  const commitTotal = useCallback(
    (line: CartLine, total: Halalas) => {
      if (line.saleType === 'weight') useCart.getState().setQty(line.key, weightForAmount(total, line.unitPrice))
      else commitPrice(line, priceForTotal(total, line.qty))
    },
    [commitPrice]
  )

  /* ---------- finishing ---------- */
  const finish = useCallback(() => {
    const s = useCart.getState()
    const total = computeTotals(s.lines, s.discount).total
    if (!s.lines.length) return
    let payments: { method: PaymentMethod; amount: Halalas }[]
    let tendered: Halalas | undefined
    if (s.method === 'split') {
      payments = (['cash', 'mada', 'transfer', 'credit'] as const).map((m) => ({ method: m, amount: parseMoney(s.split[m]) ?? 0 })).filter((p) => p.amount > 0)
      const sum = payments.reduce((a, p) => a + p.amount, 0)
      if (sum !== total) return toast(`${t(sum < total ? 'pos.splitRemaining' : 'pos.splitOver')}: ${fmtMoney(Math.abs(total - sum))}`, 'warn')
    } else {
      payments = [{ method: s.method, amount: total }]
      if (s.method === 'cash') {
        tendered = s.tendered === '' ? total : parseMoney(s.tendered) ?? 0
        if (tendered < total) return toast(t('pos.needTender'), 'warn')
      }
    }
    if (payments.some((p) => p.method === 'credit') && !s.customerAccountId) {
      setCustomerOpen(true)
      return toast(t('pos.needCustomer'), 'warn')
    }
    setDone(useCart.getState().complete(payments, tendered))
  }, [t])

  /* ---------- keyboard: shortcuts + scanner wedge ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialogOpen()) return
      const cart = useCart.getState()
      // a payment key held down repeats; only separate presses count, so holding it is not a double press
      if (e.repeat && /^F(5|6|7|8|10)$/.test(e.key)) {
        e.preventDefault()
        return
      }
      const map: Record<string, () => void> = {
        F2: () => scanRef.current?.focus(),
        F4: () => cart.selected && cart.openNote(cart.selected),
        // pressed twice: cash fills the exact amount, split divides the total 50/50 cash and card
        F5: () => cart.pressMethod('cash'),
        F6: () => cart.pressMethod('mada'),
        F7: () => cart.pressMethod('transfer'),
        F8: () => cart.pressMethod('credit'),
        F9: () => cart.hold(),
        F10: () => cart.pressSplit(),
        F12: () => finish()
      }
      if (map[e.key]) {
        e.preventDefault()
        map[e.key]()
        return
      }
      const scanEmpty = e.target === scanRef.current && !scanRef.current?.value
      const free = !typingIn(e.target) || scanEmpty
      const sel = cart.lines.find((l) => l.key === cart.selected)
      if (free && sel && e.key === 'Delete') {
        e.preventDefault()
        cart.remove(sel.key)
      } else if (free && sel && sel.saleType === 'piece' && (e.key === '+' || e.key === '-') && !e.ctrlKey) {
        e.preventDefault()
        if (e.key === '+') cart.setQty(sel.key, sel.qty + 1000)
        else if (sel.qty > 1000) cart.setQty(sel.key, sel.qty - 1000)
      }
      // Anything typed while the focus is elsewhere goes to the scan box, so a
      // keyboard-wedge barcode scanner works no matter what was clicked last.
      else if (!typingIn(e.target) && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        scanRef.current?.focus()
        setQuery((q) => q + e.key)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [finish])

  useEffect(() => {
    focusScan()
  }, [focusScan])

  const navigateCart = (delta: number) => {
    const { lines: ls, selected, select } = useCart.getState()
    if (!ls.length) return
    const i = ls.findIndex((l) => l.key === selected)
    select(ls[Math.max(0, Math.min(ls.length - 1, (i < 0 ? ls.length : i) + delta))].key)
  }

  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_460px]">
      <TopbarSlot>
        <span className="num text-[13px] text-ink-2">{t('pos.invoiceNo', { no: invoiceNo })}</span>
      </TopbarSlot>

      <section className="@container flex min-h-0 min-w-0 flex-col border-e border-rule-soft bg-paper">
        <ScanBar ref={scanRef} value={query} onChange={setQuery} onSubmit={submitCode} onPick={addHit} onNavigateCart={navigateCart} />
        <CartTable
          onCommitPrice={commitPrice}
          onCommitTotal={commitTotal}
          onReweigh={(l) => {
            const product = { id: l.productId, name: l.name } as Product
            setWeigh({ product, unit: { price: l.unitPrice } as ProductUnit, qty: l.qty, lineKey: l.key })
          }}
        />
        <QuickTiles onPick={(p) => addHit({ product: p, unit: p.units[0] }, null)} />
      </section>

      <PaymentPanel
        totals={totals}
        onPickCustomer={() => setCustomerOpen(true)}
        onDiscount={() => setDiscountOpen(true)}
        onHold={() => {
          useCart.getState().hold()
          focusScan()
        }}
        onShowHeld={() => setHeldOpen(true)}
        onCancel={() => setCancelOpen(true)}
        onFinish={finish}
      />

      <WeightDialog
        target={weigh}
        onClose={() => {
          setWeigh(null)
          focusScan()
        }}
        onConfirm={(qty) => {
          if (weigh?.lineKey) useCart.getState().setQty(weigh.lineKey, qty)
          else if (weigh) {
            useCart.getState().add(weigh.product, weigh.unit, qty)
            toast(t('pos.added', { name: pick(weigh.product.name) }))
          }
          setWeigh(null)
          focusScan()
        }}
      />
      <ApprovalDialog
        request={approval && { price: approval.price, min: approval.line.minPrice }}
        onClose={() => setApproval(null)}
        onApprove={() => {
          if (approval) useCart.getState().setPrice(approval.line.key, approval.price, true)
          setApproval(null)
          focusScan()
        }}
      />
      <CustomerDialog
        open={customerOpen}
        onClose={() => {
          setCustomerOpen(false)
          focusScan()
        }}
      />
      <DiscountDialog open={discountOpen} onClose={() => setDiscountOpen(false)} gross={totals.gross} />
      <HeldDialog open={heldOpen} onClose={() => setHeldOpen(false)} />
      <CancelDialog
        open={cancelOpen}
        count={lines.length}
        onClose={() => setCancelOpen(false)}
        onConfirm={() => {
          useCart.getState().clear()
          setCancelOpen(false)
          focusScan()
        }}
      />
      <DoneDialog
        invoice={done}
        onClose={() => {
          setDone(null)
          focusScan()
        }}
      />
    </div>
  )
}
