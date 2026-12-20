import { toast } from '@/components/ui/Toast'
import { call, errorText, hasDatabase } from '@/lib/bridge'
import { useNoticeUi } from '@/features/notifications/notices'
import { can } from './session'
import { watchBackups } from './backup'
import { watchZatca } from './zatca'
import { useCatalog } from './catalog'
import { useDb } from './db'
import { live } from './live'
import { useSettings } from './settings'
import { defaultLabel, defaultReceipt, useShop, type LabelOptions, type ReceiptOptions } from './shop'

/**
 * Phase 4.1 (docs/BACKEND_PLAN.md): Settings and the shop card come from the
 * shop's database in the desktop app. They are loaded before the first screen
 * shows, and every change is saved back once typing pauses. The other
 * sections still show demo data until they are connected one by one.
 */

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function later<A extends unknown[]>(ms: number, fn: (...a: A) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const run = (...a: A) => {
    clearTimeout(timer)
    timer = setTimeout(() => fn(...a), ms)
  }
  run.cancel = () => clearTimeout(timer)
  return run
}

const failed = (e: unknown) => toast(errorText(e), 'warn')

type Org = ReturnType<typeof useShop.getState>['org']
const cardPatch = (org: Org) => {
  const { receiptFooter: _footer, logo, crNumber, ...rest } = org
  return { ...rest, crNumber: crNumber ?? null, logo: logo ?? null }
}

let connected = false
// the card the «حفظ» button saved itself, so the background save does not send it again
let savedByButton: Org | null = null
let cancelCardSave: (() => void) | null = null

/**
 * «حفظ» in Settings → «بيانات المحل» (owner, 2026-11-13): the shop card is
 * saved at once, and only then shown across the app (the side bar takes the
 * shop's logo and name). Throws when the database refused it.
 */
export async function saveShopCard(org: Org): Promise<void> {
  if (hasDatabase) {
    // a change still waiting to be sent (say, the VAT rate) is part of this card
    cancelCardSave?.()
    await call('shop.saveCard', cardPatch(org))
  }
  savedByButton = org
  useShop.setState({ org })
}

/**
 * The receipt and label designs the owner made during the screen review were
 * kept in this window's own storage. The first time the database has none,
 * they are copied over once, so that work is not lost (the demo shop card is not).
 */
function reviewDesign(key: 'receipt' | 'label'): Record<string, unknown> | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem('shop-manager.shop') ?? 'null') as { state?: Record<string, unknown> } | null
    const v = saved?.state?.[key]
    return isObject(v) ? v : undefined
  } catch {
    return undefined
  }
}

/**
 * Phase 4.2: products, categories and units come from the shop's database.
 * A new shop starts empty: its products are typed in, or brought in from an
 * Excel sheet (Products → «استيراد من Excel»). The demo catalogue lives only
 * in the browser preview.
 */
async function connectCatalog(): Promise<void> {
  useCatalog.setState(await call('catalog.get', undefined))
}

/**
 * Phase 4.3: accounts, contacts, entries and reminders come from the shop's
 * database.
 */
async function connectAccounts(): Promise<void> {
  useDb.setState(await call('accounts.get', undefined))
  live.accounts = true
}

/**
 * Phases 4.4 to 4.7: invoices, credit notes, shifts and closings, purchases,
 * expenses, salaries and stock changes come from the shop's database, with
 * the people who made them.
 */
/** how many days of sales are on screen when the app opens */
const SALES_DAYS = 35

async function connectSales(): Promise<void> {
  // sales are many: the last five weeks are read now (today, the reports' 30 days and this month), older ones when asked for
  const since = new Date()
  since.setHours(0, 0, 0, 0)
  since.setDate(since.getDate() - SALES_DAYS)
  // each role reads what its pages show (src/shared/permissions.ts); the rest stays empty, never demo data
  const [people, shifts, sales, purchases, expenses, payroll, stockMoves, vouchers] = await Promise.all([
    call('users.get', undefined),
    call('shifts.get', undefined),
    can('sell') || can('reports') ? call('sales.get', { since: since.toISOString() }) : null,
    can('purchases') ? call('purchases.get', undefined) : null,
    can('expenses') ? call('expenses.get', undefined) : null,
    can('payroll') ? call('payroll.get', undefined) : null,
    can('stock') ? call('stock.moves', undefined) : null,
    can('accounts') ? call('vouchers.get', undefined) : null
  ])
  useDb.setState({
    users: people.users,
    actingUserId: people.actingUserId,
    invoices: sales?.invoices ?? [],
    creditNotes: sales?.creditNotes ?? [],
    nextInvoiceNo: sales?.nextNumber ?? null,
    salesSince: since.toISOString(),
    shifts,
    purchases: purchases?.purchases ?? [],
    purchaseReturns: purchases?.purchaseReturns ?? [],
    expenses: expenses?.expenses ?? [],
    expenseCategories: expenses?.expenseCategories ?? [],
    employees: payroll?.employees ?? [],
    payroll: payroll?.payroll ?? [],
    stockMoves: stockMoves ?? [],
    vouchers: vouchers ?? [],
    audit: []
  })
  live.sales = true
  // phases 4.5-4.7: purchases, inventory, expenses and salaries save through the database too
  live.purchases = true
  live.expenses = true
  live.payroll = true
}

export async function connectShop(): Promise<void> {
  if (!hasDatabase || connected) return
  // anything that cannot be read stops the start-up with its reason: the real app never shows demo records instead
  await connectCatalog()
  // the copied invoices and purchases point at the products, so the accounts come after them
  await connectAccounts()
  await connectSales()
  watchBackups()
  watchZatca()
  const noticeState = await call('notices.get', undefined)
  useNoticeUi.setState({ read: Object.fromEntries(noticeState.read.map((k) => [k, true as const])) })
  const { card, settings } = await call('shop.get', undefined)
  const oldReceipt = settings.receipt === undefined ? reviewDesign('receipt') : undefined
  const oldLabel = settings.label === undefined ? reviewDesign('label') : undefined
  const receiptSaved = isObject(settings.receipt) ? settings.receipt : oldReceipt
  const labelSaved = isObject(settings.label) ? settings.label : oldLabel
  const receipt: ReceiptOptions = receiptSaved ? { ...defaultReceipt(), ...(receiptSaved as Partial<ReceiptOptions>) } : defaultReceipt()
  const label: LabelOptions = labelSaved ? { ...defaultLabel(), ...(labelSaved as Partial<LabelOptions>) } : defaultLabel()
  if (oldReceipt) await call('settings.save', { key: 'receipt', value: receipt }).catch(failed)
  if (oldLabel) await call('settings.save', { key: 'label', value: label }).catch(failed)
  useShop.setState({ org: { ...card, receiptFooter: receipt.footer }, receipt, label })
  useSettings.setState({
    belowMinPolicy: settings.belowMinPolicy === 'block' ? 'block' : 'approval',
    avgCostDefault: settings.avgCostDefault !== false,
    autoStart: settings.autoStart !== false
  })
  connected = true

  // the shop details wait for «حفظ»; other card fields (the VAT rate) still save on their own
  const saveCard = later(600, (org: Org) => call('shop.saveCard', cardPatch(org)).catch(failed))
  cancelCardSave = saveCard.cancel
  const saveReceipt = later(600, (value: ReceiptOptions) => call('settings.save', { key: 'receipt', value }).catch(failed))
  const saveLabel = later(600, (value: LabelOptions) => call('settings.save', { key: 'label', value }).catch(failed))
  useShop.subscribe((s, prev) => {
    if (s.org !== prev.org && s.org !== savedByButton) saveCard(s.org)
    if (s.receipt !== prev.receipt) saveReceipt(s.receipt)
    if (s.label !== prev.label) saveLabel(s.label)
  })
  useSettings.subscribe((s, prev) => {
    if (s.belowMinPolicy !== prev.belowMinPolicy) call('settings.save', { key: 'belowMinPolicy', value: s.belowMinPolicy }).catch(failed)
    if (s.avgCostDefault !== prev.avgCostDefault) call('settings.save', { key: 'avgCostDefault', value: s.avgCostDefault }).catch(failed)
    if (s.autoStart !== prev.autoStart) call('settings.save', { key: 'autoStart', value: s.autoStart }).catch(failed)
  })
}
