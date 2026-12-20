import { app, BrowserWindow, dialog, shell, type WebContents } from 'electron'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { ExportRequest } from '../shared/api'
import { xlsx } from './services/xlsx'

/**
 * PDF and Excel export (docs/BACKEND_PLAN.md phase 7). A screen sends the
 * table it shows (title, columns, rows, totals); the Excel file is written
 * directly, and the PDF is laid out on an A4 page in a hidden window and
 * printed to a file, so it needs no printer. The owner chooses where to save.
 */

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!)
const money = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function html(r: ExportRequest): string {
  const cell = (v: string | number | null, i: number, tag: 'td' | 'th') => {
    const col = r.columns[i]
    const numeric = typeof v === 'number'
    const text = v === null ? '' : numeric ? (col?.money ? money(v) : String(v)) : esc(v)
    return `<${tag}${numeric || col?.money ? ' class="num"' : ''}>${text}</${tag}>`
  }
  const head = r.columns.map((c) => `<th${c.money ? ' class="num"' : ''}>${esc(c.label)}</th>`).join('')
  const body = r.rows.map((row) => `<tr>${row.map((v, i) => cell(v, i, 'td')).join('')}</tr>`).join('')
  const foot = r.footer ? `<tfoot><tr>${r.footer.map((v, i) => cell(v, i, 'td')).join('')}</tr></tfoot>` : ''
  return `<!doctype html><html lang="${r.rtl ? 'ar' : 'en'}" dir="${r.rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>
@page { size: A4 ${r.columns.length > 7 ? 'landscape' : 'portrait'}; margin: 14mm 12mm 16mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: "Segoe UI", Tahoma, Arial, sans-serif; font-size: 9.5pt; color: #13202c; }
.shop { font-size: 10pt; color: #44535e; }
h1 { margin: 2pt 0 0; font-size: 15pt; font-weight: 700; }
.sub { margin: 3pt 0 12pt; font-size: 9pt; color: #44535e; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th { padding: 5pt 6pt; border-bottom: 1.2pt solid #13202c; font-weight: 600; text-align: start; background: #eef2ec; -webkit-print-color-adjust: exact; }
td { padding: 4.5pt 6pt; border-bottom: 0.5pt solid #c9d3cc; text-align: start; vertical-align: top; }
.num { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
tfoot td { border-top: 1.2pt solid #13202c; border-bottom: 0; font-weight: 700; }
</style></head><body>
${r.shop ? `<div class="shop">${esc(r.shop)}</div>` : ''}<h1>${esc(r.title)}</h1><div class="sub">${esc(r.subtitle ?? '')}</div>
<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table>
</body></html>`
}

async function pdf(r: ExportRequest): Promise<Buffer> {
  const page = join(app.getPath('temp'), `shop-manager-export-${Date.now()}.html`)
  writeFileSync(page, html(r), 'utf8')
  const win = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { sandbox: true, javascript: false } })
  try {
    await win.loadFile(page)
    return await win.webContents.printToPDF({
      preferCSSPageSize: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;font-size:8px;color:#555;text-align:center;font-family:Segoe UI,Tahoma,sans-serif"><span class="pageNumber"></span> / <span class="totalPages"></span></div>'
    })
  } finally {
    win.destroy()
    rmSync(page, { force: true })
  }
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'export'

/** writes the table as a PDF or an Excel file where the owner chooses; null when the save window was closed */
export async function exportTable(r: ExportRequest, sender: WebContents): Promise<{ file: string } | null> {
  let file = r.file
  if (!file) {
    const win = BrowserWindow.fromWebContents(sender)
    const options = {
      title: r.title,
      defaultPath: join(app.getPath('documents'), `${safeName(r.fileName)}.${r.format}`),
      filters: [r.format === 'pdf' ? { name: 'PDF', extensions: ['pdf'] } : { name: 'Excel', extensions: ['xlsx'] }]
    }
    const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (picked.canceled || !picked.filePath) return null
    file = picked.filePath
  }
  const bytes = r.format === 'pdf' ? await pdf(r) : xlsx({ title: r.title, subtitle: [r.shop, r.subtitle].filter(Boolean).join(' · ') || undefined, rtl: r.rtl, columns: r.columns, rows: r.rows, footer: r.footer })
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
  // show the saved file in its folder, so it is found without searching
  if (!r.file) shell.showItemInFolder(file)
  return { file }
}
