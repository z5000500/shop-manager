import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { RotateCw } from 'lucide-react'
import type { PrinterChoice } from '../../../../shared/api'
import { defineMessages, useMessages } from '@/lib/i18n/messages'
import { call, errorText } from '@/lib/bridge'
import { Button } from '@/components/ui/Button'
import { Field, inputClass } from '@/components/ui/Input'
import { toast } from '@/components/ui/Toast'

const PM = defineMessages({
  title: ['الطابعات', 'Printers'],
  hint: ['اختر الطابعة لكل نوع ورق. بعد الاختيار تخرج الفاتورة مباشرة عند إتمام البيع، بدون نافذة الطباعة. إن لم تختر طابعة، تظهر نافذة ويندوز للطباعة كل مرة.', 'Choose the printer for each kind of paper. Once chosen, the invoice prints as soon as the sale is done, without the print window. With none chosen, the Windows print window opens each time.'],
  receipt: ['طابعة الفواتير (ورق 80 مم)', 'Receipt printer (80 mm paper)'],
  label: ['طابعة ملصقات الباركود', 'Barcode label printer'],
  ask: ['اسأل كل مرة (نافذة ويندوز)', 'Ask each time (Windows window)'],
  gone: ['{name} (غير متصلة الآن)', '{name} (not connected now)'],
  refresh: ['تحديث القائمة', 'Refresh the list'],
  none: ['لا توجد طابعات معرّفة على هذا الجهاز. عرّف الطابعة في ويندوز أولًا، ثم اضغط «تحديث القائمة».', 'No printers are installed on this computer. Install the printer in Windows first, then press “Refresh the list”.'],
  saved: ['حُفظ اختيار الطابعة', 'Printer choice saved'],
  drawer: ['درج النقد', 'Cash drawer'],
  drawerHint: ['الدرج الموصول بطابعة الفواتير يفتح من إعدادات تعريف الطابعة في ويندوز: خصائص الطابعة ← Cash Drawer ← «افتح قبل الطباعة». لا يحتاج إعدادًا هنا.', 'A drawer plugged into the receipt printer opens from the printer driver’s own settings in Windows: Printer properties → Cash Drawer → “Open before printing”. Nothing to set here.'],
  paper: ['مقاس الورق', 'Paper size'],
  paperHint: ['يؤخذ مقاس الفاتورة من إعدادات الطابعة في ويندوز (لفّة 80 مم)، ومقاس الملصق من «ملصقات الباركود» هنا.', 'The receipt’s paper size comes from the printer’s settings in Windows (80 mm roll); the label’s size comes from “Barcode labels” here.']
})

type CardProps = { title: string; children: ReactNode; aside?: ReactNode }

/** Settings → «الطابعات» (owner only): which printer takes receipts and which takes labels */
export function PrintersCard({ Card }: { Card: (p: CardProps) => ReactNode }) {
  const m = useMessages(PM)
  const [printers, setPrinters] = useState<{ name: string; label: string; isDefault: boolean }[]>([])
  const [choice, setChoice] = useState<PrinterChoice>({ receipt: '', label: '' })
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await call('printers.list', undefined)
      setPrinters(r.printers)
      setChoice(r.choice)
      setLoaded(true)
    } catch (e) {
      toast(errorText(e), 'warn')
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const save = async (next: PrinterChoice) => {
    setChoice(next)
    try {
      await call('settings.save', { key: 'printers', value: next })
      toast(m('saved'))
    } catch (e) {
      toast(errorText(e), 'warn')
    }
  }

  const picker = (kind: keyof PrinterChoice, id: string) => (
    <Field label={m(kind)} htmlFor={id}>
      <select id={id} value={choice[kind]} onChange={(e) => void save({ ...choice, [kind]: e.target.value })} className={inputClass}>
        <option value="">{m('ask')}</option>
        {choice[kind] && !printers.some((p) => p.name === choice[kind]) && <option value={choice[kind]}>{m('gone', { name: choice[kind] })}</option>}
        {printers.map((p) => (
          <option key={p.name} value={p.name}>
            {p.label}
          </option>
        ))}
      </select>
    </Field>
  )

  return (
    <div className="grid gap-12">
      <Card
        title={m('title')}
        aside={
          <Button size="sm" icon={<RotateCw className="size-4" />} onClick={() => void load()}>
            {m('refresh')}
          </Button>
        }
      >
        <p className="max-w-3xl text-xs leading-relaxed text-ink-2">{m('hint')}</p>
        {loaded && printers.length === 0 && <p className="mt-5 border-s-4 border-warn-line bg-warn-soft px-4 py-3 text-[13px] leading-relaxed text-ink">{m('none')}</p>}
        <div className="mt-6 grid max-w-2xl items-start gap-5 sm:grid-cols-2">
          {picker('receipt', 'pr-receipt')}
          {picker('label', 'pr-label')}
        </div>
        <dl className="mt-8 grid max-w-3xl gap-4 border-t border-rule-soft pt-6 text-xs leading-relaxed">
          <div>
            <dt className="font-semibold text-ink">{m('paper')}</dt>
            <dd className="mt-1 text-ink-2">{m('paperHint')}</dd>
          </div>
          <div>
            <dt className="font-semibold text-ink">{m('drawer')}</dt>
            <dd className="mt-1 text-ink-2">{m('drawerHint')}</dd>
          </div>
        </dl>
      </Card>
    </div>
  )
}
