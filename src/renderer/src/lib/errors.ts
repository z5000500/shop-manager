import type { ApiErrorCode } from '../../../shared/api'

/**
 * The database explains a refusal in plain English. The shop works in Arabic,
 * so the same reasons are kept here in Arabic and matched by their wording.
 * A reason not listed here is shown as the database wrote it, so nothing is
 * ever hidden; add it here when it appears.
 */

const sar = (halalas: string) => (Number(halalas) / 100).toFixed(2)

const WHAT: Record<string, string> = {
  'A product on the invoice': 'أحد منتجات الفاتورة',
  'A product on the purchase': 'أحد منتجات فاتورة الشراء',
  'The account': 'الحساب',
  'The category': 'الصنف',
  'The contact': 'جهة الاتصال',
  'The credit note of the edit': 'إشعار التعديل الدائن',
  'The credit note': 'الإشعار الدائن',
  'The customer account': 'حساب العميل',
  'The employee': 'الموظف',
  'The entry': 'القيد',
  'The invoice line': 'بند الفاتورة',
  'The invoice': 'الفاتورة',
  'The main category': 'الصنف الرئيسي',
  'The product': 'المنتج',
  'The purchase': 'فاتورة الشراء',
  'The reminder': 'التذكير',
  'The shift': 'الوردية',
  'The stock movement': 'حركة المخزون',
  'The supplier account': 'حساب المورد',
  'The user': 'المستخدم',
  'The backup': 'النسخة الاحتياطية',
  'The unit': 'الوحدة',
  'The date': 'التاريخ',
  'The amount': 'المبلغ',
  'The salary': 'الراتب',
  'The opening float': 'الرصيد الافتتاحي'
}
const what = (en: string) => WHAT[en] ?? en

const REF: Record<string, string> = { invoice: 'الفاتورة', purchase: 'فاتورة الشراء', 'purchase-return': 'مرتجع المشتريات', salary: 'الراتب', expense: 'المصروف', 'credit-note': 'الإشعار الدائن' }

/** fixed reasons, word for word */
const FIXED: Record<string, string> = {
  'A pause needs a start day, and its end cannot be before it': 'الإيقاف يحتاج تاريخ بداية، ولا تسبق نهايتُه بدايتَه',
  'A sale on credit needs an account in the shop’s currency': 'البيع الآجل يحتاج حسابًا بعملة المحل',
  'A sub-category cannot have sub-categories of its own': 'التقسيم لا يحمل تقسيمات تحته',
  'A unit must hold more than zero': 'محتوى الوحدة يجب أن يكون أكثر من صفر',
  'Amounts entered must be zero or more': 'المبالغ المُدخلة يجب أن تكون صفرًا أو أكثر',
  'Amounts must be zero or more': 'المبالغ يجب أن تكون صفرًا أو أكثر',
  'Amounts paid must be more than zero': 'المبالغ المدفوعة يجب أن تكون أكثر من صفر',
  'An expense on credit goes on a creditor account': 'المصروف الآجل يُسجَّل على حساب دائن',
  'An expense on credit needs an account in the shop’s currency': 'المصروف الآجل يحتاج حسابًا بعملة المحل',
  'An invoice with returns cannot be edited; return or cancel instead': 'فاتورة فيها مرتجع لا تُعدَّل. استعمل الإرجاع أو الإلغاء',
  'Choose a category for the expense': 'اختر صنف المصروف',
  'Choose a category for the product': 'اختر صنف المنتج',
  'Choose a contact for the account': 'اختر جهة الاتصال للحساب',
  'Choose a group for the contact': 'اختر تصنيف جهة الاتصال',
  'Choose the account the expense is owed to': 'اختر الحساب الذي يُسجَّل عليه المصروف',
  'Choose the customer for a sale on credit': 'اختر العميل للبيع الآجل',
  'Choose what is given back': 'اختر ما يُرجَع',
  'Costs must be zero or more': 'التكلفة يجب أن تكون صفرًا أو أكثر',
  'Each way of paying appears once': 'كل طريقة دفع تُكتب مرة واحدة',
  'Every category needs an Arabic name': 'كل صنف يحتاج اسمًا بالعربية',
  'Every unit needs a name': 'كل وحدة تحتاج اسمًا',
  'Everything on this invoice was already given back': 'كل ما في هذه الفاتورة أُرجع من قبل',
  'Goods from this purchase were already returned; it cannot be cancelled': 'أُرجعت بضاعة من هذه الفاتورة للمورد، فلا يمكن إلغاؤها',
  'More was paid than the purchase total': 'المدفوع أكبر من إجمالي فاتورة الشراء',
  'No amount was changed': 'لم يتغير أي مبلغ',
  'Nothing was changed': 'لم يتغير شيء',
  'Only a closed shift can be corrected': 'التصحيح للوردية المقفلة فقط',
  'Only an invoice on a customer’s account can be given back to the account': 'الرد على الحساب يكون لفاتورة على حساب عميل فقط',
  'Open a shift first: cash from the drawer belongs to a shift': 'لا توجد وردية مفتوحة. اضغط «لا توجد وردية مفتوحة» أعلى الشاشة وافتح وردية أولًا، فالنقد الخارج من الدرج أو الداخل إليه يتبع وردية',
  'Open a shift first: cash paid from the drawer belongs to a shift': 'لا توجد وردية مفتوحة. اضغط «لا توجد وردية مفتوحة» أعلى الشاشة وافتح وردية أولًا، فالنقد الخارج من الدرج يتبع وردية',
  'Open a shift first: every sale and refund belongs to a shift': 'لا توجد وردية مفتوحة. اضغط «لا توجد وردية مفتوحة» أعلى الشاشة وافتح وردية أولًا، فكل بيع ومرتجع يتبع وردية',
  'Payment amounts must be more than zero': 'مبالغ الدفع يجب أن تكون أكثر من صفر',
  'Prices and costs must be zero or more': 'الأسعار والتكاليف يجب أن تكون صفرًا أو أكثر',
  'Purchases go on a creditor (supplier) account': 'المشتريات تُسجَّل على حساب دائن (مورد)',
  'Refund amounts must be more than zero': 'مبالغ الرد يجب أن تكون أكثر من صفر',
  'Sales on credit go on a debtor (customer) account': 'البيع الآجل يُسجَّل على حساب مدين (عميل)',
  'That account was deleted': 'هذا الحساب محذوف',
  'That purchase is from another supplier': 'هذه الفاتورة من مورد آخر',
  'That purchase was cancelled': 'هذه الفاتورة ملغاة',
  'The VAT rate must be between 0% and 100%': 'نسبة الضريبة بين 0% و100%',
  'The cash handed over is less than the cash part': 'النقد المستلم أقل من الجزء النقدي',
  'The category needs an Arabic name': 'الصنف يحتاج اسمًا بالعربية',
  'The category still has products': 'الصنف فيه منتجات',
  'The category still has sub-categories': 'الصنف فيه تقسيمات',
  'The contact needs a name': 'اكتب اسم جهة الاتصال',
  'The content of a unit must be more than zero': 'محتوى الوحدة يجب أن يكون أكثر من صفر',
  'The customer account was deleted': 'حساب العميل محذوف',
  'The discount cannot be more than the invoice': 'الخصم لا يزيد على الفاتورة',
  'The employee needs a name': 'اكتب اسم الموظف',
  'The end of the business day must be a time like 02:00': 'نهاية يوم العمل تُكتب وقتًا مثل 02:00',
  'The first salary date cannot change once salaries are recorded': 'تاريخ أول راتب لا يتغير بعد تسجيل الرواتب',
  'The first salary date is not valid': 'تاريخ أول راتب غير صحيح',
  'The group needs an Arabic name': 'التصنيف يحتاج اسمًا بالعربية',
  'The invoice has no items': 'الفاتورة بلا أصناف',
  'The kind and currency cannot change once the account has entries': 'نوع الحساب وعملته لا يتغيران بعد وجود قيود فيه',
  'The logo is too large': 'صورة الشعار كبيرة جدًا',
  'The lowest price cannot be above the selling price': 'أقل سعر لا يزيد على سعر البيع',
  'The opening balance is not a valid amount': 'الرصيد الافتتاحي ليس مبلغًا صحيحًا',
  'The opening float must be zero or more': 'الرصيد الافتتاحي يجب أن يكون صفرًا أو أكثر',
  'The opening quantity must be zero or more': 'الكمية الافتتاحية يجب أن تكون صفرًا أو أكثر',
  'The product needs an Arabic name': 'المنتج يحتاج اسمًا بالعربية',
  'The product needs at least one unit': 'المنتج يحتاج وحدة واحدة على الأقل',
  'The purchase has no items': 'فاتورة الشراء بلا أصناف',
  'The quantity to add or remove cannot be zero': 'الكمية المضافة أو المخصومة لا تكون صفرًا',
  'The reminder time is not valid': 'وقت التذكير غير صحيح',
  'The shop already has its own records; the demo shop is copied only into an empty one': 'المحل فيه سجلات، والبيانات التجريبية تُنسخ إلى محل فارغ فقط',
  'The shop already has products or categories': 'المحل فيه منتجات أو أصناف',
  'The start date is not valid': 'تاريخ المباشرة غير صحيح',
  'The supplier account was deleted': 'حساب المورد محذوف',
  'The unit needs an Arabic name': 'الوحدة تحتاج اسمًا بالعربية',
  'This account was deleted': 'هذا الحساب محذوف',
  'This contact already has an account of this kind in this currency': 'لهذه الجهة حساب من هذا النوع بهذه العملة',
  'This employee is archived': 'هذا الموظف مؤرشف',
  'This entry was deleted': 'هذا القيد محذوف',
  'This invoice was cancelled': 'هذه الفاتورة ملغاة',
  'This invoice was replaced by an edited one': 'هذه الفاتورة حلّت محلها فاتورة معدّلة',
  'This operation key was already used for something else': 'تعذّر الحفظ: أعد المحاولة',
  'This product does not track stock': 'هذا المنتج لا يُتابَع مخزونه',
  'This product does not track stock yet: count it first': 'كمية هذا المنتج غير متتبعة بعد: اكتب الكمية الموجودة الآن أولًا (تسوية جرد)',
  'The counted quantity cannot be below zero': 'الكمية المعدودة لا تكون أقل من صفر',
  'The expiry date is not a valid date': 'تاريخ الصلاحية غير صحيح',
  'Choose how early to be warned: one, two, two and a half or three months': 'اختر متى يصلك التنبيه: قبل شهر أو شهرين أو شهرين ونصف أو ثلاثة أشهر',
  'This purchase is already cancelled': 'هذه الفاتورة ملغاة من قبل',
  'This shift is already closed; correct it instead': 'هذه الوردية مقفلة. صحّح الإقفال بدل إقفالها من جديد',
  'Write the reason for cancelling': 'اكتب سبب الإلغاء',
  'Write the reason for the change': 'اكتب سبب التغيير',
  'Write the reason for the correction': 'اكتب سبب التصحيح',
  'Write the reason for the deduction': 'اكتب سبب الخصم',
  'Write the reason for the difference': 'اكتب سبب الفارق',
  'Write the reason for the return': 'اكتب سبب المرتجع',
  'Write the reason': 'اكتب السبب',
  'The shop has no owner account': 'لا يوجد حساب للمالك في هذا المحل',
  'Sign in first': 'سجّل الدخول أولًا',
  'The sheet has no products': 'الملف لا يحوي منتجات',
  'A product counted in pieces has a whole quantity': 'المنتج الذي يُعدّ بالحبة كميته عدد صحيح',
  'The file could not be read. Save it as an Excel workbook (.xlsx) or as CSV, then choose it again': 'تعذّرت قراءة الملف. احفظه بصيغة Excel (.xlsx) أو CSV ثم اختره من جديد',
  'The backup password is not right.': 'كلمة مرور النسخة غير صحيحة. لم يتغير شيء',
  'This file is not a Shop Manager backup, or it is damaged.': 'هذا الملف ليس نسخة احتياطية من مدير المحل، أو أنه تالف',
  'The backup was written but could not be read back, so it was removed. Try again, or choose another place.': 'كُتبت النسخة لكن تعذّرت قراءتها للتحقق منها، فحُذفت. أعد المحاولة أو اختر مكانًا آخر',
  'The current data could not be copied aside first, so nothing was restored.': 'تعذّر حفظ نسخة من البيانات الحالية أولًا، فلم يُستعد شيء',
  'The backup opened but its database is damaged. Nothing was changed.': 'فُتحت النسخة لكن بياناتها تالفة. لم يتغير شيء',
  'This backup was made by a newer version of the app. Update the app, then restore it.': 'هذه النسخة من إصدار أحدث من البرنامج. حدّث البرنامج ثم استعدها',
  'That copy is not one of the copies kept on this computer.': 'هذه ليست من النسخ المحفوظة على هذا الجهاز',
  'The file of that copy is no longer on this computer.': 'ملف هذه النسخة لم يعد موجودًا على هذا الجهاز',
  'Choose a backup and type its password': 'اختر النسخة واكتب كلمة مرورها',
  'Your account is not allowed to do this': 'حسابك لا يملك صلاحية هذه العملية',
  'The password or PIN is not right': 'كلمة المرور أو الرمز غير صحيح',
  'This user cannot sign in': 'هذا المستخدم موقوف ولا يستطيع الدخول',
  'This user has no password or PIN yet. The owner sets it in Settings': 'لم يوضع رمز لهذا المستخدم بعد. يضعه المالك من الإعدادات',
  'Selling below the lowest price needs the manager’s approval': 'البيع بأقل من الحد الأدنى يحتاج موافقة المدير',
  'The password needs at least 4 characters': 'كلمة المرور 4 أحرف على الأقل',
  'The password is too long': 'كلمة المرور طويلة جدًا',
  'The PIN is 4 to 6 digits': 'الرمز من 4 إلى 6 أرقام',
  'The user needs a name': 'اكتب اسم المستخدم',
  'An owner signs in with a password': 'المالك يدخل بكلمة مرور',
  'Give the user a PIN of 4 to 6 digits': 'ضع للمستخدم رمزًا من 4 إلى 6 أرقام',
  'Set the owner’s password first, then add users': 'ضع كلمة مرور للمالك أولًا، ثم أضف المستخدمين',
  'The shop needs at least one owner': 'المحل يحتاج مالكًا واحدًا على الأقل',
  'You cannot stop your own account': 'لا يمكنك إيقاف حسابك',
  'The owner keeps a password while the shop has other users': 'تبقى كلمة مرور المالك ما دام في المحل مستخدمون آخرون',
  'This shop is already set up': 'هذا المحل أُعدّ من قبل',
  'Write the shop’s name in Arabic': 'اكتب اسم المحل بالعربية',
  'Write the owner’s name': 'اكتب اسم المالك',
  'No database in the browser preview': 'لا توجد قاعدة بيانات في معاينة المتصفح',
  'Calls are accepted from the app window only.': 'الطلبات تُقبل من نافذة البرنامج فقط',
  'That unit is already the base unit': 'هذه الوحدة هي الأساسية من قبل',
  'How many of the old unit make one new unit must be more than zero': 'عدد الوحدة القديمة في الوحدة الجديدة يجب أن يكون أكثر من صفر',
  'Type how many of the old unit make one new unit, so the stock can be converted': 'اكتب كم من الوحدة القديمة في الوحدة الجديدة، ليُحوَّل المخزون'
}

/** reasons that name a product, an amount or a number */
const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^(.+) was not found$/, (m) => `${what(m[1])} غير موجود`],
  [/^The backup could not be started, so the shop's data is as it was\..*$/, () => 'تعذّر تشغيل النسخة المستعادة، فبقيت بيانات المحل كما كانت'],
  [/^Row (\d+): (.+)$/, (m) => `السطر ${m[1]}: ${arabicError(m[2])}`],
  [/^Too many wrong tries\. Wait (\d+) seconds$/, (m) => `محاولات خاطئة كثيرة. انتظر ${m[1]} ثانية ثم حاول`],
  [/^(.+) cannot be in the future$/, (m) => `${what(m[1])} لا يكون في المستقبل`],
  [/^(.+) is not a valid date$/, (m) => `${what(m[1])} ليس تاريخًا صحيحًا`],
  [/^(.+) must be more than zero$/, (m) => `${what(m[1])} يجب أن يكون أكثر من صفر`],
  [/^(.+) is given back in whole pieces$/, (m) => `«${m[1]}» يُرجَع بالحبة الكاملة`],
  [/^(.+) cannot be sold below its lowest price$/, (m) => `لا يُباع «${m[1]}» بأقل من حده الأدنى`],
  [/^(.+) is not available for sale$/, (m) => `«${m[1]}» غير متاح للبيع`],
  [/^(.+) is sold in whole pieces$/, (m) => `«${m[1]}» يُباع بالحبة الكاملة`],
  [/^Only (.+) of (.+) is left to give back$/, (m) => `الباقي للإرجاع من «${m[2]}» هو ${m[1]} فقط`],
  [/^Selling (.+) below its lowest price needs the manager’s approval$/, (m) => `بيع «${m[1]}» بأقل من حده الأدنى يحتاج موافقة المدير`],
  [/^The barcode (.+) already belongs to another product$/, (m) => `الباركود ${m[1]} مستعمل في منتج آخر`],
  [/^The barcode (.+) is used twice in this product$/, (m) => `الباركود ${m[1]} مكرر في هذا المنتج`],
  [/^The cost of (.+) must be more than zero$/, (m) => `تكلفة «${m[1]}» يجب أن تكون أكثر من صفر`],
  [/^The money given back must equal the credit note \((\d+)\)$/, (m) => `المبلغ المردود يجب أن يساوي الإشعار الدائن (${sar(m[1])})`],
  [/^The payments \((\d+)\) must equal the invoice total \((\d+)\)$/, (m) => `المدفوع (${sar(m[1])}) يجب أن يساوي إجمالي الفاتورة (${sar(m[2])})`],
  [/^The price of (.+) is not valid$/, (m) => `سعر «${m[1]}» غير صحيح`],
  [/^The quantity of (.+) must be more than zero$/, (m) => `كمية «${m[1]}» يجب أن تكون أكثر من صفر`],
  [/^The short code (.+) is already used by another product$/, (m) => `الرمز المختصر ${m[1]} مستعمل في منتج آخر`],
  [/^The unit of (.+) is not on the product any more$/, (m) => `وحدة «${m[1]}» لم تعد في المنتج`],
  [/^One (.+) would be less than a thousandth of a (.+)$/, (m) => `«${m[1]}» ستكون أقل من جزء من ألف من «${m[2]}». راجع العدد`],
  [/^The base unit of (.+) changed after this purchase, so it cannot be cancelled; return the goods instead$/, (m) => `تغيّرت الوحدة الأساسية لـ«${m[1]}» بعد هذه الفاتورة، فلا يمكن إلغاؤها. سجّل مرتجعًا للمورد بدلًا من ذلك`],
  [/^This entry belongs to (\S+) ?(.*) and changes only with it$/, (m) => `هذا القيد يتبع ${REF[m[1]] ?? m[1]} ${m[2]} ولا يتغير إلا معه`.replace(/\s+/g, ' ')]
]

const BY_CODE: Partial<Record<ApiErrorCode, string>> = {
  'bad-input': 'البيانات المُدخلة غير مقبولة. راجعها ثم أعد المحاولة',
  'not-ready': 'قاعدة بيانات المحل غير جاهزة. أغلق البرنامج وافتحه من جديد',
  'unknown-op': 'هذه العملية غير معروفة في هذه النسخة من البرنامج',
  failed: 'تعذّر الحفظ بسبب خطأ غير متوقع. لم يتغير شيء'
}

/** more reasons, added by later sections (sign-in, backup …) */
export function addErrorTexts(fixed: Record<string, string>, patterns: [RegExp, (m: RegExpMatchArray) => string][] = []): void {
  Object.assign(FIXED, fixed)
  PATTERNS.push(...patterns)
}

export function arabicError(message: string, code?: ApiErrorCode): string {
  const known = FIXED[message]
  if (known) return known
  for (const [re, say] of PATTERNS) {
    const m = message.match(re)
    if (m) return say(m)
  }
  const general = code ? BY_CODE[code] : undefined
  // an unexpected failure keeps its technical wording after the plain sentence, for whoever supports the shop
  return general ? `${general} (${message})` : message
}
