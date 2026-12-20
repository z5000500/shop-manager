import { toast } from '@/components/ui/Toast'
import { useSettings } from '@/store/settings'
import { call, errorText, hasDatabase } from './bridge'

/**
 * Printing (docs/BACKEND_PLAN.md phase 5). The page already holds what is to
 * be printed in its print-only area. In the desktop app it goes straight to
 * the printer chosen in Settings → «الطابعات» without the Windows print
 * window; with no printer chosen the Windows window opens as before. The sale
 * is always saved first: a printer that is off never loses an invoice, and
 * the invoice can be printed again.
 */

const TEXT = {
  ar: { failed: 'تعذّرت الطباعة: {why}. الفاتورة محفوظة ويمكن طباعتها من جديد.', labelFailed: 'تعذّرت الطباعة: {why}' },
  en: { failed: 'Printing failed: {why}. The invoice is saved and can be printed again.', labelFailed: 'Printing failed: {why}' }
}

/**
 * A receipt draws its QR code a moment after it appears (an invoice stamped
 * for ZATCA asks the database for its code first). Printing waits for every
 * receipt on the page to finish, so a receipt never goes out without its code.
 */
let drawing = 0
let waiters: (() => void)[] = []
export function qrDrawing(): () => void {
  drawing++
  let finished = false
  return () => {
    if (finished) return
    finished = true
    drawing = Math.max(0, drawing - 1)
    if (!drawing) {
      for (const w of waiters) w()
      waiters = []
    }
  }
}
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
async function receiptsReady(): Promise<void> {
  if (drawing) await Promise.race([new Promise<void>((r) => waiters.push(r)), pause(2500)])
  // the drawn code reaches the page on the next paint
  await pause(40)
}

/** a receipt, a closing report or any 80 mm slip */
export async function printReceipt(copies = 1): Promise<void> {
  await receiptsReady()
  if (!hasDatabase) return window.print()
  await send({ kind: 'receipt', copies }, 'failed')
}

/** labels, each on a page the size of the label (millimetres); true when they went to the printer */
export async function printLabels(widthMm: number, heightMm: number): Promise<boolean> {
  // the page takes the label's size for this print only
  const style = document.createElement('style')
  style.textContent = `@media print { @page { size: ${widthMm}mm ${heightMm}mm; margin: 0; } }`
  document.head.appendChild(style)
  try {
    if (!hasDatabase) {
      window.print()
      return true
    }
    return await send({ kind: 'label', widthMm, heightMm }, 'labelFailed')
  } finally {
    // the print window (when there is one) reads the page after this call returns
    setTimeout(() => style.remove(), 2000)
  }
}

async function send(input: { kind: 'receipt' | 'label'; copies?: number; widthMm?: number; heightMm?: number }, message: 'failed' | 'labelFailed'): Promise<boolean> {
  const lang = useSettings.getState().lang
  try {
    const r = await call('print.page', input)
    if (!r.printed && r.reason) toast(TEXT[lang][message].replace('{why}', r.reason), 'warn')
    return r.printed
  } catch (e) {
    toast(TEXT[lang][message].replace('{why}', errorText(e)), 'warn')
    return false
  }
}
