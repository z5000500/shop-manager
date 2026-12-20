import { toast } from '@/components/ui/Toast'
import { call, hasDatabase } from '@/lib/bridge'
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

const failed = (e: unknown) => toast(`${e instanceof Error ? e.message : String(e)}`, 'warn')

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

export async function connectShop(): Promise<void> {
  if (!hasDatabase || connected) return
  connected = true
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
    avgCostDefault: settings.avgCostDefault !== false
  })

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
  })
}
