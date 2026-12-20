import { useState } from 'react'
import { Popover } from 'radix-ui'
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react'
import type { ExportRequest } from '../../../../shared/api'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { call, errorText, hasDatabase } from '@/lib/bridge'
import { useShop } from '@/store/shop'
import { toast } from './Toast'

/** what a screen hands over to be exported: the table it shows */
export type ExportTable = Pick<ExportRequest, 'title' | 'subtitle' | 'columns' | 'rows' | 'footer'> & { fileName?: string }

const TEXT = {
  ar: { pdf: 'ملف PDF', xlsx: 'ملف Excel', saved: 'حُفظ الملف: {file}', empty: 'لا توجد بيانات للتصدير', preview: 'التصدير يعمل في برنامج الجهاز', label: 'تصدير' },
  en: { pdf: 'PDF file', xlsx: 'Excel file', saved: 'File saved: {file}', empty: 'There is nothing to export', preview: 'Export works in the desktop app', label: 'Export' }
}

/** money as Excel and the PDF take it: riyals with halalas as a plain number */
export const sar = (halalas: number): number => Math.round(halalas) / 100
/** a quantity kept in thousandths as a plain number */
export const qty = (milli: number): number => milli / 1000

/** saves a table as a PDF or an Excel file where the owner chooses, and says where it went */
export async function exportTable(format: 'pdf' | 'xlsx', table: ExportTable, lang: 'ar' | 'en'): Promise<void> {
  const text = TEXT[lang]
  if (!hasDatabase) return toast(text.preview, 'info')
  if (!table.rows.length) return toast(text.empty, 'warn')
  const org = useShop.getState().org
  try {
    const r = await call('export.table', {
      format,
      fileName: table.fileName ?? table.title,
      title: table.title,
      subtitle: table.subtitle,
      shop: (org.name[lang] || org.name.ar).trim(),
      rtl: lang === 'ar',
      columns: table.columns,
      rows: table.rows,
      footer: table.footer
    })
    if (r) toast(text.saved.replace('{file}', r.file))
  } catch (e) {
    toast(errorText(e), 'warn')
  }
}

/** «PDF · Excel»: a small menu that exports what the page shows. `table` is built only when a format is picked. */
export function ExportMenu({ table, label, variant = 'button', className }: { table: () => ExportTable; label?: string; variant?: 'button' | 'link'; className?: string }) {
  const { lang, dir } = useI18n()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const text = TEXT[lang]
  const run = async (format: 'pdf' | 'xlsx') => {
    setOpen(false)
    if (busy) return
    setBusy(true)
    try {
      await exportTable(format, table(), lang)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          disabled={busy}
          aria-label={text.label}
          className={cn(
            variant === 'button'
              ? 'inline-flex h-9 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-rule bg-field px-3.5 text-[13px] font-medium text-ink transition-colors hover:border-rule-strong hover:bg-paper-2 disabled:text-ink-3'
              : 'inline-flex items-center gap-1.5 rounded-md py-1 text-[13px] font-medium text-mada hover:underline disabled:text-ink-3',
            className
          )}
        >
          <FileDown className="size-4" />
          {label ?? 'PDF · Excel'}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content dir={dir} align="end" sideOffset={6} className="z-50 grid min-w-[170px] gap-0.5 rounded-xl bg-sheet p-1.5 shadow-pop outline-none data-[state=open]:animate-pop-in">
          <button type="button" onClick={() => void run('pdf')} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-start text-sm text-ink hover:bg-paper-2">
            <FileText className="size-4 text-owe" />
            {text.pdf}
          </button>
          <button type="button" onClick={() => void run('xlsx')} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-start text-sm text-ink hover:bg-paper-2">
            <FileSpreadsheet className="size-4 text-cash" />
            {text.xlsx}
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
