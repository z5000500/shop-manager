import type { WebContents } from 'electron'
import { eq } from 'drizzle-orm'
import type { PrinterChoice, PrintRequest } from '../shared/api'
import type { Db } from './db/connection'
import * as t from './db/schema'

/**
 * Printing (docs/BACKEND_PLAN.md phase 5). The window prints its own page:
 * straight to the printer chosen in Settings without the Windows print
 * window, or through that window when no printer is chosen yet. Receipts use
 * the paper the printer's own settings give (the 80 mm roll); labels are sent
 * with the label's size.
 */

/** tests and checks never reach a real printer */
let skipped = 0
export const printsSkipped = () => skipped

export function printerChoice(db: Db): PrinterChoice {
  const row = db.select().from(t.settings).where(eq(t.settings.key, 'printers')).get()
  const v = (row?.value ?? {}) as Partial<PrinterChoice>
  return { receipt: typeof v.receipt === 'string' ? v.receipt : '', label: typeof v.label === 'string' ? v.label : '' }
}

export async function listPrinters(sender: WebContents): Promise<{ name: string; label: string; isDefault: boolean }[]> {
  const list = await sender.getPrintersAsync()
  return list.map((p) => ({ name: p.name, label: p.displayName || p.name, isDefault: !!(p as { isDefault?: boolean }).isDefault }))
}

export async function printPage(sender: WebContents, db: Db, r: PrintRequest): Promise<{ printed: boolean; reason?: string }> {
  if (process.env['SHOP_MANAGER_NO_PRINT']) {
    skipped++
    return { printed: false }
  }
  const choice = printerChoice(db)
  const device = r.kind === 'label' ? choice.label : choice.receipt
  if (device) {
    const known = await sender.getPrintersAsync()
    if (!known.some((p) => p.name === device)) return { printed: false, reason: `the printer “${device}” is not connected to this computer` }
  }
  const mm = (v: number) => Math.round(v * 1000)
  return new Promise((resolve) => {
    sender.print(
      {
        silent: !!device,
        deviceName: device || undefined,
        printBackground: true,
        margins: { marginType: 'none' },
        copies: Math.min(Math.max(r.copies ?? 1, 1), 5),
        ...(r.kind === 'label' && r.widthMm && r.heightMm ? { pageSize: { width: mm(r.widthMm), height: mm(r.heightMm) } } : {})
      },
      (success, failure) => {
        // closing the Windows print window is a choice, not a failure
        if (success || /cancel/i.test(failure ?? '')) resolve({ printed: success })
        else resolve({ printed: false, reason: failure || 'the printer did not answer' })
      }
    )
  })
}
