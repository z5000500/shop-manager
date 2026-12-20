import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@/lib/i18n'
import { fmtMoney, parseFixed, parseMoney, type Halalas, type Milli } from '@/lib/money'
import type { Invoice, PaymentMethod, Product, ProductUnit } from '@/data/types'
import { toast } from '@/components/ui/Toast'
import { errorText, hasDatabase } from '@/lib/bridge'
import { can } from '@/store/session'
import { useTabs } from '@/store/tabs'
import { useTab } from '@/components/shell/TabView'
import { TopbarSlot } from '@/components/shell/Topbar'
import { useSettings } from '@/store/settings'
import { currentShiftOf, nextInvoiceNumber, useDb } from '@/store/db'
import { useCatalog } from '@/store/catalog'
import { live } from '@/store/live'
import { ScanBar } from './ScanBar'
import { CartTable } from './CartTable'
import { QuickTiles } from './QuickTiles'
import { PaymentPanel } from './PaymentPanel'
import { findByBarcode, findByPlu, findByScaleLabel, splitQtyPrefix, type Hit } from './catalog'
import { CartContext, cartOf, computeTotals, priceForTotal, useCart, useCartStore, weightForAmount, type CartLine } from './cart'
import { printReceipt } from '@/lib/print'
import { PrintSlot } from '@/features/invoices/shared'
import { ApprovalDialog, CancelDialog, CustomerDialog, DiscountDialog, HeldDialog, ReviewDialog, WeightDialog } from './dialogs'

/** a weight to type: a new weighed item, a line weighed again, or a line switched to a weighed unit (`switching`) */
type WeighTarget = { product: Product; unit: ProductUnit; qty?: Milli; lineKey?: string; switching?: boolean }
type Approval = { line: CartLine; price: Halalas }
/** the sale as reviewed before it is saved: the invoice shown, and how it is paid */
type Review = { invoice: Invoice; payments: { method: PaymentMethod; amount: Halalas }[]; tendered?: Halalas }

// an open window or list (a line's units) has the keyboard; the till's own keys wait
const dialogOpen = () => !!document.querySelector('[role="dialog"], [role="menu"]')
const typingIn = (el: EventTarget | null) => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement

/** every till tab has its own cart, so two sales can be rung up side by side; it stays with the tab while the tab visits other pages */
export function PosPage() {
  const { id } = useTab()
  const store = cartOf(id)
  return (
    <CartContext.Provider value={store}>
      <Till />
    </CartContext.Provider>
  )
}

function Till() {
  const { t, tn, pick } = useI18n()
  const store = useCartStore()
  const { id: tabId, active } = useTab()
  const setGuard = useTabs((s) => s.setGuard)
  const scanRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [weigh, setWeigh] = useState<WeighTarget | null>(null)
  const [approval, setApproval] = useState<Approval | null>(null)
  const [customerOpen, setCustomerOpen] = useState(false)
  const [discountOpen, setDiscountOpen] = useState(false)
  const [heldOpen, setHeldOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [review, setReview] = useState<Review | null>(null)
  const [confirming, setConfirming] = useState(false)
  // saved invoices waiting for the printer, printed one after the other while the next sale is already being rung up
  const printQueue = useRef<Invoice[]>([])
  const printingRef = useRef<Invoice | null>(null)
  const [printing, setPrinting] = useState<Invoice | null>(null)
  const pumpPrinter = useCallback(() => {
    if (printingRef.current) return
    const next = printQueue.current.shift() ?? null
    printingRef.current = next
    setPrinting(next)
  }, [])

  const lines = useCart((s) => s.lines)
  const discount = useCart((s) => s.discount)
  const totals = useMemo(() => computeTotals(lines, discount), [lines, discount])
  const invoiceNo = useDb((s) => nextInvoiceNumber(s))
  const policy = useSettings((s) => s.belowMinPolicy)

  const focusScan = useCallback(() => requestAnimationFrame(() => scanRef.current?.focus()), [])

  // closing this tab with items on the invoice, or held ones, is asked about first (components/shell/TabStrip.tsx);
  // the guard stays when the tab goes to another page, because the cart stays with the tab
  useEffect(() => {
    setGuard(tabId, () => {
      const { lines: open, held } = store.getState()
      if (open.length) return t('tabs.unfinishedSale', { n: tn('items', open.length) })
      if (held.length) return t('tabs.heldSales', { n: held.length })
      return null
    })
  }, [tabId, store, setGuard, t, tn])

  /* ---------- adding items ---------- */
  const addHit = useCallback(
    (hit: Hit, qtyText: string | null) => {
      const cart = store.getState()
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
      // a label from the weighing scale carries the weight inside the barcode
      const weighed = findByScaleLabel(rest)
      if (weighed) return addHit(weighed.hit, (weighed.qty / 1000).toFixed(3))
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
        // the owner at the till is the manager: no second person to ask
        if (hasDatabase && can('belowMin')) return store.getState().setPrice(line.key, price, true)
        return setApproval({ line, price })
      }
      store.getState().setPrice(line.key, price)
    },
    [policy, t]
  )

  const commitTotal = useCallback(
    (line: CartLine, total: Halalas) => {
      if (line.saleType === 'weight') store.getState().setQty(line.key, weightForAmount(total, line.unitPrice))
      else commitPrice(line, priceForTotal(total, line.qty))
    },
    [commitPrice]
  )

  /* ---------- another unit for a line (owner, 2026-11-27) ---------- */
  const switchUnit = useCallback(
    (line: CartLine, unit: ProductUnit) => {
      if (unit.id === line.unitId) return focusScan()
      if (unit.saleType === 'weight') {
        // a weighed unit is weighed first; the line changes once the weight is typed
        const product = useCatalog.getState().products.find((p) => p.id === line.productId)
        if (product) setWeigh({ product, unit, lineKey: line.key, switching: true })
        return
      }
      // a counted unit keeps the number of pieces; coming from a weighed one it starts at 1
      store.getState().setUnit(line.key, unit, line.saleType === 'piece' ? line.qty : 1000)
      focusScan()
    },
    [focusScan, store]
  )

  /* ---------- finishing: F12 reviews, Enter saves and prints ---------- */
  const saving = useRef(false)
  const finish = useCallback(() => {
    if (saving.current) return
    const s = store.getState()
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
    if (live.sales && !currentShiftOf(useDb.getState().shifts)) return toast(t('pos.noShift'), 'warn')
    setReview({ invoice: s.draft(payments, tendered), payments, tendered })
  }, [t])

  const edit = useCallback(() => {
    setReview(null)
    focusScan()
  }, [focusScan])

  /** Enter saves and prints; Alt saves without printing (the receipt can be printed later from the invoices page) */
  const confirm = useCallback(async (print: boolean) => {
    const r = review
    if (!r || saving.current) return
    saving.current = true
    setConfirming(true)
    try {
      const saved = await store.getState().complete(r.payments, r.tendered)
      setReview(null)
      if (print) {
        printQueue.current.push(saved)
        pumpPrinter()
        toast(t('done.printing'), 'info')
      } else toast(t('done.savedNoPrint', { no: saved.number }))
      focusScan()
    } catch (e) {
      // refused by the database (no open shift, a price below the lowest, …): the sale stays on screen
      toast(errorText(e), 'warn')
    } finally {
      saving.current = false
      setConfirming(false)
    }
  }, [review, t, focusScan, pumpPrinter])

  // print after the print-only receipt has rendered (and fetched its ZATCA code), then the next one in the queue
  useEffect(() => {
    if (!printing) return
    const id = setTimeout(() => {
      void printReceipt().finally(() => {
        printingRef.current = null
        pumpPrinter()
      })
    }, 60)
    return () => clearTimeout(id)
  }, [printing, pumpPrinter])

  /* ---------- keyboard: shortcuts + scanner wedge ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // only the till in front listens: another tab's keys are its own
      if (!active || dialogOpen()) return
      const cart = store.getState()
      // a payment key held down repeats; only separate presses count, so holding it is not a double press
      if (e.repeat && /^F(5|6|7|8|10)$/.test(e.key)) {
        e.preventDefault()
        return
      }
      // the selected line's right-click menu from the keyboard: the menu key or Shift+F10 (owner, 2026-11-28)
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        e.preventDefault()
        const el = rootRef.current?.querySelector<HTMLElement>('[role="listitem"][data-selected="true"]')
        if (!el) return
        const r = el.getBoundingClientRect()
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: document.dir === 'rtl' ? r.right - 80 : r.left + 80, clientY: r.top + r.height / 2 }))
        return
      }
      const map: Record<string, () => void> = {
        F2: () => scanRef.current?.focus(),
        F3: () => {
          const sel = cart.lines.find((l) => l.key === cart.selected)
          if (!sel) return
          const units = useCatalog.getState().products.find((p) => p.id === sel.productId)?.units ?? []
          if (units.length > 1) cart.openUnits(sel.key)
          else toast(t('pos.unit.only'), 'info')
        },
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
  }, [finish, active, store, t])

  // the scan box takes the keyboard when the till opens and whenever its tab comes to the front
  useEffect(() => {
    if (active) focusScan()
  }, [active, focusScan])

  const navigateCart = (delta: number) => {
    const { lines: ls, selected, select } = store.getState()
    if (!ls.length) return
    const i = ls.findIndex((l) => l.key === selected)
    select(ls[Math.max(0, Math.min(ls.length - 1, (i < 0 ? ls.length : i) + delta))].key)
  }

  return (
    <div ref={rootRef} className="grid h-full grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_460px]">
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
          onSwitchUnit={switchUnit}
          // back to the scan box, unless the weight window opened for a weighed unit
          onUnitsClosed={() => requestAnimationFrame(() => !dialogOpen() && scanRef.current?.focus())}
        />
        <QuickTiles onPick={(p) => addHit({ product: p, unit: p.units[0] }, null)} />
      </section>

      <PaymentPanel
        totals={totals}
        onPickCustomer={() => setCustomerOpen(true)}
        onDiscount={() => setDiscountOpen(true)}
        onHold={() => {
          store.getState().hold()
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
          if (weigh?.lineKey && weigh.switching) store.getState().setUnit(weigh.lineKey, weigh.unit, qty)
          else if (weigh?.lineKey) store.getState().setQty(weigh.lineKey, qty)
          else if (weigh) {
            store.getState().add(weigh.product, weigh.unit, qty)
            toast(t('pos.added', { name: pick(weigh.product.name) }))
          }
          setWeigh(null)
          focusScan()
        }}
      />
      <ApprovalDialog
        request={approval && { price: approval.price, min: approval.line.minPrice }}
        onClose={() => setApproval(null)}
        onApprove={(token) => {
          if (token) store.getState().setApprovalToken(token)
          if (approval) store.getState().setPrice(approval.line.key, approval.price, true)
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
          store.getState().clear()
          setCancelOpen(false)
          focusScan()
        }}
      />
      <ReviewDialog draft={review?.invoice ?? null} busy={confirming} onEdit={edit} onConfirm={(print) => void confirm(print)} />
      <PrintSlot invoice={printing} />
    </div>
  )
}
