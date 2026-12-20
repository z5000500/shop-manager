import { useCallback, useEffect, useState } from 'react'
import type { AuditRow } from '../../../../shared/api'
import { useI18n } from '@/lib/i18n'
import { defineMessages, useMessages } from '@/lib/i18n/messages'
import { call, errorText, hasDatabase } from '@/lib/bridge'
import { fmtShortDate, fmtTime } from '@/lib/format'
import { Button } from '@/components/ui/Button'
import { toast } from '@/components/ui/Toast'

const AM = defineMessages({
  hint: ['كل عملية حساسة تُسجَّل هنا باسم من قام بها ووقتها. هذا السجل لا يُعدَّل ولا يُحذف، حتى من المالك.', 'Every sensitive operation is kept here with who did it and when. This log cannot be edited or deleted, even by the owner.'],
  when: ['الوقت', 'When'],
  who: ['المستخدم', 'User'],
  what: ['العملية', 'Operation'],
  detail: ['التفاصيل', 'Details'],
  system: ['البرنامج', 'The app'],
  more: ['عرض الأقدم', 'Show older'],
  none: ['لا توجد عمليات مسجلة', 'Nothing recorded yet'],
  preview: ['سجل العمليات يعمل في برنامج الجهاز.', 'The operations log works in the desktop app.'],
  'a.account-category.add': ['إضافة تصنيف حسابات', 'Account group added'],
  'a.account.add': ['فتح حساب', 'Account opened'],
  'a.account.delete': ['حذف حساب', 'Account deleted'],
  'a.account.edit': ['تعديل حساب', 'Account edited'],
  'a.catalog.import': ['استيراد منتجات', 'Products imported'],
  'a.category.add': ['إضافة صنف', 'Category added'],
  'a.category.delete': ['حذف صنف', 'Category deleted'],
  'a.category.rename': ['تغيير اسم صنف', 'Category renamed'],
  'a.contact.add': ['إضافة جهة اتصال', 'Contact added'],
  'a.contact.edit': ['تعديل جهة اتصال', 'Contact edited'],
  'a.demo.import': ['نسخ البيانات التجريبية', 'Demo data copied'],
  'a.employee.add': ['إضافة موظف', 'Employee added'],
  'a.employee.edit': ['تعديل موظف', 'Employee edited'],
  'a.expense-category.add': ['إضافة صنف مصروفات', 'Expense category added'],
  'a.expense.add': ['تسجيل مصروف', 'Expense recorded'],
  'a.invoice.cancel': ['إلغاء فاتورة', 'Invoice cancelled'],
  'a.invoice.replace': ['تعديل فاتورة', 'Invoice edited'],
  'a.invoice.reprint': ['إعادة طباعة فاتورة', 'Invoice reprinted'],
  'a.invoice.return': ['مرتجع على فاتورة', 'Return on an invoice'],
  'a.invoice.sell': ['بيع', 'Sale'],
  'a.payroll.accrue': ['تسجيل الرواتب المستحقة', 'Salaries recorded'],
  'a.payroll.add': ['حركة راتب', 'Salary entry'],
  'a.purchase.add': ['فاتورة شراء', 'Purchase'],
  'a.purchase.cancel': ['إلغاء فاتورة شراء', 'Purchase cancelled'],
  'a.purchase.return': ['مرتجع مشتريات', 'Purchase return'],
  'a.session.sign-in': ['تسجيل دخول', 'Signed in'],
  'a.setting.edit': ['تغيير إعداد', 'Setting changed'],
  'a.shift.close': ['إقفال وردية', 'Shift closed'],
  'a.shift.correct': ['تصحيح إقفال', 'Closing corrected'],
  'a.shift.open': ['فتح وردية', 'Shift opened'],
  'a.shop.create': ['إنشاء المحل', 'Shop created'],
  'a.shop.edit': ['تعديل بيانات المحل', 'Shop details edited'],
  'a.shop.erase': ['حذف حساب المحل السابق', 'Previous shop erased'],
  'a.shop.setup': ['إعداد المحل', 'Shop set up'],
  'a.stock.adjust': ['تسوية مخزون', 'Stock adjusted'],
  'a.tx.add': ['قيد في حساب', 'Account entry'],
  'a.tx.delete': ['حذف قيد', 'Entry deleted'],
  'a.tx.edit': ['تعديل قيد', 'Entry edited'],
  'a.unit.add': ['إضافة وحدة', 'Unit added'],
  'a.unit.content': ['محتوى وحدة من فاتورة شراء', 'Unit content learnt from a purchase'],
  'a.user.add': ['إضافة مستخدم', 'User added'],
  'a.user.edit': ['تعديل مستخدم', 'User edited'],
  'a.product.add': ['إضافة منتج', 'Product added'],
  'a.product.edit': ['تعديل منتج', 'Product edited'],
  'a.product.rebase': ['تغيير الوحدة الأساسية', 'Base unit changed'],
  'a.product.expiry': ['تاريخ صلاحية', 'Expiry date'],
  'a.backup.create': ['نسخة احتياطية', 'Backup made'],
  'a.backup.restore': ['استعادة نسخة احتياطية', 'Backup restored'],
  'a.backup.auto': ['نسخة احتياطية تلقائية', 'Automatic backup'],
  'a.products.import': ['استيراد منتجات من ملف', 'Products imported from a file']
})

const PAGE = 150
/** ids are long and mean nothing to the reader; numbers and short notes do */
const isId = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(s)
const short = (s: string) => (s.length > 140 ? `${s.slice(0, 140)}…` : s)

/** the log of sensitive operations, newest first (owner only) */
export function AuditReport() {
  const { lang } = useI18n()
  const m = useMessages(AM)
  const [rows, setRows] = useState<AuditRow[]>([])
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async (before?: string) => {
    setBusy(true)
    try {
      const next = await call('audit.list', { before, limit: PAGE })
      setRows((old) => (before ? [...old, ...next] : next))
      setDone(next.length < PAGE)
    } catch (e) {
      toast(errorText(e), 'warn')
    } finally {
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    if (hasDatabase) void load()
  }, [load])

  if (!hasDatabase) return <p className="py-12 text-center text-ink-3">{m('preview')}</p>
  const label = (action: string) => (`a.${action}` in AM ? m(`a.${action}` as keyof typeof AM) : action)

  return (
    <section>
      <p className="mb-6 max-w-2xl text-xs leading-relaxed text-ink-3">{m('hint')}</p>
      {rows.length === 0 && !busy ? (
        <p className="py-12 text-center text-ink-3">{m('none')}</p>
      ) : (
        <table className="w-full table-fixed">
          <colgroup>
            <col className="w-[176px]" />
            <col className="w-[150px]" />
            <col className="w-[200px]" />
            <col />
          </colgroup>
          <thead className="text-xs text-ink-3">
            <tr>
              <th className="border-b border-rule pb-3 pe-3 text-start font-medium">{m('when')}</th>
              <th className="border-b border-rule pb-3 pe-3 text-start font-medium">{m('who')}</th>
              <th className="border-b border-rule pb-3 pe-3 text-start font-medium">{m('what')}</th>
              <th className="border-b border-rule pb-3 text-start font-medium">{m('detail')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const parts = [r.target && !isId(r.target) ? r.target : '', r.detail ?? ''].filter(Boolean)
              return (
                <tr key={r.id} className="border-t border-rule-soft align-top">
                  <td className="num whitespace-nowrap py-2.5 pe-3 text-ink-2">
                    {fmtShortDate(r.at, lang, 'g')} · {fmtTime(r.at, lang)}
                  </td>
                  <td className="truncate py-2.5 pe-3 text-ink">{r.user || m('system')}</td>
                  <td className="py-2.5 pe-3 text-ink">{label(r.action)}</td>
                  <td className="break-all py-2.5 text-ink-2" title={parts.join(' · ')}>
                    <bdi>{short(parts.join(' · '))}</bdi>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {!done && rows.length > 0 && (
        <div className="mt-6 text-center">
          <Button size="sm" disabled={busy} onClick={() => void load(rows.at(-1)?.at)}>
            {m('more')}
          </Button>
        </div>
      )}
    </section>
  )
}
