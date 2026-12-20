import { Link, useLocation } from 'react-router'
import { useI18n } from '@/lib/i18n'
import { Button } from '@/components/ui/Button'

/** What each not-yet-designed page will contain, straight from the specification. */
const PLAN: Record<string, { ar: string[]; en: string[] }> = {
  '/invoices': {
    ar: ['أرشيف كل الفواتير مع البحث برقم الفاتورة أو التاريخ أو العميل', 'عرض التفاصيل وإعادة الطباعة بدون أي حركة جديدة', 'المرتجعات الكاملة والجزئية والإلغاء بسبب موثق', 'تصدير PDF و Excel'],
    en: ['Archive of every invoice, searchable by number, date or customer', 'Details and reprint without creating any new movement', 'Full and partial returns, cancellation with a recorded reason', 'PDF and Excel export']
  },
  '/products': {
    ar: ['الاسم، سعر الجملة، سعر البيع، أقل سعر', 'التكلفة قبل الضريبة ومع الضريبة، وكل منهما يُحسب من الآخر', 'وحدات متعددة (حبة، كرتون، كيلو) لكل منها باركود وسعر', 'البيع بالوزن، والكمية في المخزون (اختياري)'],
    en: ['Name, wholesale cost, selling price, minimum price', 'Cost before VAT and with VAT, each worked out from the other', 'Several units (piece, carton, kg), each with its barcode and price', 'Selling by weight, and stock quantity (optional)']
  },
  '/inventory': {
    ar: ['الكميات الحالية وتنبيهات النقص', 'سجل حركة كل منتج (بيع، شراء، مرتجع، تالف، تسوية)', 'الجرد الكامل والجزئي', 'قيمة المخزون بالتكلفة'],
    en: ['Current quantities and low-stock alerts', 'Movement history per product (sale, purchase, return, damage, adjustment)', 'Full and partial stocktaking', 'Inventory value at cost']
  },
  '/purchases': {
    ar: ['فاتورة شراء من المورد مع رقمه الضريبي', 'الاستلام إلى المخزون', 'الدفع نقدًا أو تحويلًا أو آجلًا أو جزئيًا', 'يظهر الدين مرة واحدة في حساب المورد'],
    en: ['Supplier purchase invoice with the supplier’s VAT number', 'Receiving goods into stock', 'Pay in cash, by transfer, on credit, or partly', 'The debt appears once in the supplier’s account']
  },
  '/accounts': {
    ar: ['حسابات دائنة ومدينة منفصلة لنفس الشخص', 'رصيد افتتاحي بتاريخه، ديون ودفعات بتاريخ سابق', 'العملات وحد الائتمان والتنبيهات', 'كشف الحساب وتقرير الفترة والتذكيرات'],
    en: ['Separate creditor and debtor accounts for the same person', 'Opening balance with its date, backdated debts and payments', 'Currencies, credit limits and alerts', 'Account statement, period report and reminders']
  },
  '/expenses': {
    ar: ['إضافة مصروف بتصنيفه وطريقة دفعه', 'المصروف النقدي يدخل في حساب درج الكاشير', 'المصروف الآجل يرتبط بحساب دائن بدون تكرار'],
    en: ['Add an expense with its category and payment method', 'Cash expenses count in the drawer reconciliation', 'Credit expenses link to a creditor account, never twice']
  },
  '/closing': {
    ar: ['مبيعات النقد والشبكة والتحويل والآجل للوردية', 'النقد المتوقع في الدرج مقابل النقد الفعلي', 'العجز أو الزيادة مع السبب', 'قفل الوردية وتحذير اليوم غير المقفل'],
    en: ['Cash, card, transfer and credit sales for the shift', 'Expected cash in the drawer against the counted cash', 'Shortage or overage with its reason', 'Locking the shift and the unclosed-day warning']
  },
  '/contacts': {
    ar: ['العملاء والموردون والمندوبون والجهات', 'الرقم الضريبي ومعلومات التواصل (اختيارية)', 'الحسابات المرتبطة بكل جهة'],
    en: ['Customers, suppliers, representatives and organisations', 'VAT number and contact details (optional)', 'The accounts linked to each contact']
  },
  '/employees': {
    ar: ['بيانات الموظف وراتبه', 'استحقاق الراتب تلقائيًا كدين لكل فترة بدون تكرار', 'دفعات جزئية، إيقاف الراتب للإجازة غير المدفوعة', 'أرشفة الموظف مع حفظ السجل'],
    en: ['Employee details and salary', 'Salary accrues automatically as a debt each period, never twice', 'Partial payments, pausing salary for unpaid leave', 'Archiving an employee while keeping the history']
  },
  '/reports': {
    ar: ['المبيعات حسب الفترة والمنتج والموظف وطريقة الدفع', 'الضريبة والخصومات والمرتجعات', 'المخزون والرواتب والإقفالات', 'تصدير PDF و Excel'],
    en: ['Sales by period, product, employee and payment method', 'VAT, discounts and returns', 'Inventory, payroll and closings', 'PDF and Excel export']
  },
  '/settings': {
    ar: ['بيانات المحل والشعار والرقم الضريبي', 'نسبة الضريبة (15% افتراضيًا) وطريقة إدخال الأسعار', 'تصميم الفاتورة مع معاينة حية ومقاس 80 مم', 'المستخدمون والصلاحيات، التاريخ الهجري، النسخ الاحتياطي المشفر'],
    en: ['Shop details, logo and VAT number', 'VAT rate (15% by default) and how prices are entered', 'Invoice design with live 80 mm preview', 'Users and permissions, Hijri dates, encrypted backup']
  }
}

export function ComingSoon() {
  const { t, lang } = useI18n()
  const { pathname } = useLocation()
  const plan = PLAN[pathname]
  return (
    <div className="flex h-full items-start justify-center overflow-y-auto px-10 py-20">
      <div className="w-full max-w-xl">
        <h2 className="text-2xl font-semibold">{t('soon.title')}</h2>
        <p className="mt-3 text-sm leading-relaxed text-ink-2">{t('soon.body')}</p>
        {plan && (
          <ul className="mt-8 grid gap-4 border-t border-rule-soft pt-8">
            {plan[lang].map((line) => (
              <li key={line} className="flex gap-3 text-[15px] text-ink">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-rail" />
                {line}
              </li>
            ))}
          </ul>
        )}
        <Link to="/pos" className="mt-10 inline-block">
          <Button variant="primary">{t('soon.goPos')}</Button>
        </Link>
      </div>
    </div>
  )
}
