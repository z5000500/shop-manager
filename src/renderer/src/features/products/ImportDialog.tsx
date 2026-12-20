import { useEffect, useRef, useState } from 'react'
import { CircleAlert, CircleCheck, FileSpreadsheet, Upload } from 'lucide-react'
import type { ImportColumn, ProductImportPreview } from '../../../../shared/api'
import { useI18n } from '@/lib/i18n'
import { defineMessages, useMessages } from '@/lib/i18n/messages'
import { call, errorText } from '@/lib/bridge'
import { fmtMoney } from '@/lib/money'
import { useCatalog } from '@/store/catalog'
import { useSettings } from '@/store/settings'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { exportTable } from '@/components/ui/ExportMenu'
import { toast } from '@/components/ui/Toast'

const XM = defineMessages({
  title: ['استيراد المنتجات من Excel', 'Import products from Excel'],
  intro: ['كل سطر في الملف منتج واحد. السطر الأول عناوين الأعمدة. يكفي عمودا «الاسم» و«سعر البيع»، والباقي اختياري.', 'Each row of the file is one product. The first row holds the column headings. “Name” and “Sale price” are enough; the rest are optional.'],
  columns: ['الأعمدة التي يقرؤها البرنامج', 'Columns the app reads'],
  'c.name': ['الاسم', 'Name'],
  'c.nameEn': ['الاسم بالإنجليزية', 'English name'],
  'c.category': ['الصنف', 'Category'],
  'c.sub': ['التقسيم', 'Sub-category'],
  'c.unit': ['الوحدة', 'Unit'],
  'c.barcode': ['الباركود', 'Barcode'],
  'c.price': ['سعر البيع', 'Sale price'],
  'c.minPrice': ['أقل سعر', 'Lowest price'],
  'c.cost': ['التكلفة', 'Cost'],
  'c.stock': ['الكمية', 'Quantity'],
  'c.reorderAt': ['حد إعادة الطلب', 'Reorder level'],
  'c.plu': ['الرمز المختصر', 'Short code'],
  'c.vat': ['نسبة الضريبة', 'VAT rate'],
  notes: ['الأسعار والتكلفة تُكتب شاملة الضريبة. المنتج بلا باركود يأخذ باركودًا داخليًا. الصنف أو الوحدة غير الموجودين يُضافان تلقائيًا. الكمية الفارغة تبدأ من صفر.', 'Prices and cost are typed with VAT. A product without a barcode gets an internal one. A category or unit that does not exist yet is added. An empty quantity starts at zero.'],
  template: ['تنزيل ملف نموذج', 'Download a sample file'],
  pick: ['اختيار الملف', 'Choose the file'],
  again: ['اختيار ملف آخر', 'Choose another file'],
  found: ['في الملف {n} منتج', 'The file holds {n} products'],
  ready: ['الملف سليم وجاهز للاستيراد', 'The file is sound and ready to import'],
  problems: ['في الملف {n} ملاحظة. صحّحها في Excel ثم اختر الملف من جديد.', 'The file has {n} problems. Fix them in Excel, then choose the file again.'],
  noHead: ['لم أجد عمود «الاسم» في الملف. تأكد أن السطر الأول فيه عناوين الأعمدة.', 'No “Name” column was found. Make sure the first row holds the column headings.'],
  row: ['السطر {n}', 'Row {n}'],
  'k.missing': ['{col}: فارغ', '{col}: empty'],
  'k.bad': ['{col}: قيمة غير صحيحة', '{col}: not a valid value'],
  'k.duplicate': ['{col}: مكرر في الملف', '{col}: repeated in the file'],
  moreProblems: ['و{n} ملاحظة أخرى', 'and {n} more'],
  sample: ['أول المنتجات كما قُرئت', 'The first products as read'],
  go: ['استيراد {n} منتج', 'Import {n} products'],
  busy: ['جارٍ الاستيراد…', 'Importing…'],
  done: ['أُضيف {n} منتج', '{n} products added'],
  general: ['عام', 'General'],
  piece: ['حبة', 'Piece'],
  sampleTitle: ['نموذج استيراد المنتجات', 'Product import sample']
})

const COLS: ImportColumn[] = ['name', 'nameEn', 'category', 'sub', 'unit', 'barcode', 'price', 'minPrice', 'cost', 'stock', 'reorderAt', 'plu', 'vat']

/** Products → «استيراد من Excel»: read and check the sheet first, show it, then save every row or none */
export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const m = useMessages(XM)
  const { t, lang } = useI18n()
  const [preview, setPreview] = useState<ProductImportPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const going = useRef(false)

  useEffect(() => {
    if (open) setPreview(null)
  }, [open])

  const pick = async () => {
    try {
      const p = await call('products.pickImport', undefined)
      if (p) setPreview(p)
    } catch (e) {
      toast(errorText(e), 'warn')
    }
  }

  const template = () =>
    void exportTable(
      'xlsx',
      {
        title: m('sampleTitle'),
        fileName: 'products-sample',
        columns: COLS.map((c) => ({ label: m(`c.${c}`) })),
        rows: [
          ['حليب طازج 1 لتر', 'Fresh milk 1 L', 'ألبان', 'حليب', 'حبة', '6281000000011', 6.5, 6, 5.2, 24, 6, '', 15],
          ['طماطم', 'Tomato', 'خضار وفواكه', '', 'كيلو', '', 4.5, 4, 3, 12.5, 5, '101', 15]
        ]
      },
      lang
    )

  const go = async () => {
    if (!preview || preview.problems.length || going.current) return
    going.current = true
    setBusy(true)
    try {
      const r = await call('products.import', { rows: preview.rows, general: m('general'), piece: m('piece'), avgCost: useSettings.getState().avgCostDefault })
      useCatalog.setState(r.catalog)
      toast(m('done', { n: r.added }))
      onClose()
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      going.current = false
      setBusy(false)
    }
  }

  const noHead = !!preview && preview.rows.length === 0 && preview.problems.length > 0
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && !busy && onClose()}
      title={m('title')}
      width="max-w-3xl"
      footer={
        <>
          <Button onClick={onClose} disabled={busy} className="me-auto">
            {t('common.cancel')}
          </Button>
          {preview && (
            <Button icon={<Upload className="size-4" />} onClick={() => void pick()} disabled={busy}>
              {m('again')}
            </Button>
          )}
          {preview ? (
            <Button variant="primary" disabled={busy || preview.problems.length > 0 || !preview.rows.length} onClick={() => void go()}>
              {busy ? m('busy') : m('go', { n: preview.rows.length })}
            </Button>
          ) : (
            <Button variant="primary" icon={<Upload className="size-4" />} onClick={() => void pick()}>
              {m('pick')}
            </Button>
          )}
        </>
      }
    >
      {!preview ? (
        <div className="grid gap-5 text-[13px]">
          <p className="leading-relaxed text-ink">{m('intro')}</p>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-ink">{m('columns')}</h3>
            <ul className="flex flex-wrap gap-2">
              {COLS.map((c) => (
                <li key={c} className={`rounded-full border px-3 py-1 text-xs ${c === 'name' || c === 'price' ? 'border-rail bg-select font-semibold text-ink' : 'border-rule text-ink-2'}`}>
                  {m(`c.${c}`)}
                </li>
              ))}
            </ul>
          </div>
          <p className="leading-relaxed text-ink-2">{m('notes')}</p>
          <div>
            <Button size="sm" icon={<FileSpreadsheet className="size-4" />} onClick={template}>
              {m('template')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-5 text-[13px]">
          <p dir="ltr" className="break-all text-start text-xs text-ink-3">
            {preview.file}
          </p>
          {noHead ? (
            <p className="flex items-start gap-2.5 border-s-4 border-owe-line bg-owe-soft px-4 py-3 leading-relaxed text-ink">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-owe" />
              {m('noHead')}
            </p>
          ) : preview.problems.length ? (
            <div className="border-s-4 border-owe-line bg-owe-soft px-4 py-3">
              <p className="flex items-start gap-2.5 font-medium leading-relaxed text-ink">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-owe" />
                {m('problems', { n: preview.problems.length })}
              </p>
              <ul className="mt-2 grid gap-1 ps-6 text-xs text-ink-2">
                {preview.problems.slice(0, 12).map((p, i) => (
                  <li key={i}>
                    <span className="num font-medium text-ink">{m('row', { n: p.row })}</span> · {m(`k.${p.kind}`, { col: m(`c.${p.column}`) })}
                  </li>
                ))}
                {preview.problems.length > 12 && <li>{m('moreProblems', { n: preview.problems.length - 12 })}</li>}
              </ul>
            </div>
          ) : (
            <p className="flex items-start gap-2.5 border-s-4 border-cash-line bg-cash-soft px-4 py-3 font-medium leading-relaxed text-ink">
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-cash" />
              {m('found', { n: preview.rows.length })} · {m('ready')}
            </p>
          )}
          {preview.rows.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink">{m('sample')}</h3>
              <table className="w-full text-xs">
                <thead className="text-ink-3">
                  <tr className="border-b border-rule">
                    {(['name', 'category', 'unit', 'barcode', 'price', 'cost', 'stock'] as const).map((c, i) => (
                      <th key={c} className={`py-2 pe-3 font-medium ${i >= 4 ? 'text-end' : 'text-start'}`}>
                        {m(`c.${c}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(0, 6).map((r) => (
                    <tr key={r.row} className="border-b border-rule-soft last:border-b-0">
                      <td className="py-2 pe-3 font-medium text-ink">{r.nameAr}</td>
                      <td className="py-2 pe-3 text-ink-2">{[r.category, r.sub].filter(Boolean).join(' / ') || m('general')}</td>
                      <td className="py-2 pe-3 text-ink-2">{r.unit || m('piece')}</td>
                      <td className="num py-2 pe-3 text-ink-2">{r.barcode || '—'}</td>
                      <td className="num py-2 pe-3 text-end text-ink">{fmtMoney(r.price)}</td>
                      <td className="num py-2 pe-3 text-end text-ink-2">{fmtMoney(r.cost)}</td>
                      <td className="num py-2 text-end text-ink-2">{r.stock === null ? '0' : String(r.stock / 1000)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}
