import { create } from 'zustand'
import type { ZatcaState } from '../../../shared/zatca'
import { addErrorTexts } from '@/lib/errors'
import { call, hasDatabase } from '@/lib/bridge'

/**
 * The link with ZATCA's Fatoora platform as the screens see it: connected or
 * not, how many documents wait, and the last problem. Read when the app opens
 * and every minute, so a rejected or late document shows as a notification.
 */
interface ZatcaStore {
  state: ZatcaState | null
  set: (state: ZatcaState) => void
  refresh: () => Promise<void>
}

export const useZatca = create<ZatcaStore>()((set) => ({
  state: null,
  set: (state) => set({ state }),
  refresh: async () => {
    if (!hasDatabase) return
    set({ state: await call('zatca.get', undefined) })
  }
}))

let timer: ReturnType<typeof setInterval> | undefined
export function watchZatca(): void {
  if (!hasDatabase || timer) return
  const read = () => void useZatca.getState().refresh().catch(() => undefined)
  read()
  timer = setInterval(read, 60_000)
}

/** true while the shop stamps and reports its invoices */
export const zatcaConnected = (): boolean => !!useZatca.getState().state?.device

const FIELD: Record<string, string> = {
  name: 'اسم المحل',
  vat: 'الرقم الضريبي (15 رقمًا يبدأ وينتهي بـ 3)',
  id: 'رقم السجل التجاري',
  street: 'الشارع',
  building: 'رقم المبنى (4 أرقام)',
  district: 'الحي',
  city: 'المدينة',
  postal: 'الرمز البريدي (5 أرقام)',
  additional: 'الرقم الإضافي (4 أرقام)',
  branch: 'اسم الفرع',
  industry: 'نشاط المنشأة',
  location: 'عنوان الفرع المختصر'
}

addErrorTexts(
  {
    'Set a password for the owner first: ZATCA does not allow a program that opens without signing in': 'ضع كلمة مرور للمالك أولًا: الهيئة لا تقبل برنامجًا يفتح بدون تسجيل دخول',
    'The one-time code is 6 digits': 'الرمز المؤقت ستة أرقام',
    'The owner keeps a password while the shop is connected to ZATCA': 'تبقى كلمة مرور المالك ما دام المحل مربوطًا بمنصة فاتورة',
    'Send the waiting documents to ZATCA first, then disconnect': 'أرسل الفواتير المنتظرة إلى المنصة أولًا، ثم افصل الربط',
    'This shop reports its invoices to ZATCA: its data cannot be erased from the program': 'هذا المحل يرسل فواتيره إلى هيئة الزكاة والضريبة والجمارك، فلا تُحذف بياناته من البرنامج',
    'This document has no ZATCA stamp': 'هذا المستند صدر قبل الربط، فليس له ملف XML موقّع',
    'No stamped documents in this period': 'لا توجد فواتير موقّعة في هذه الفترة',
    'The Fatoora platform did not answer in time': 'لم تردّ منصة فاتورة في الوقت. تأكد من الإنترنت ثم أعد المحاولة',
    'The certificate ZATCA sent does not belong to this device': 'الشهادة التي أرسلتها المنصة لا تخص هذا الجهاز. أعد الربط برمز جديد',
    'The production certificate ZATCA sent does not belong to this device': 'الشهادة التي أرسلتها المنصة لا تخص هذا الجهاز. أعد الربط برمز جديد',
    'The stamping key could not be saved on this computer': 'تعذّر حفظ مفتاح الختم على هذا الجهاز، فلم يتم الربط'
  },
  [
    [/^The shop's tax details are not complete: (.+)$/, (m) => `أكمل البيانات الضريبية أولًا: ${m[1].split(', ').map((k) => FIELD[k] ?? k).join('، ')}`],
    [/^The Fatoora platform could not be reached: (.+)$/, () => 'تعذّر الوصول إلى منصة فاتورة. تأكد من الإنترنت ثم أعد المحاولة'],
    [/^The one-time code was not accepted: (.*)$/, (m) => `لم تقبل المنصة الرمز المؤقت. خذ رمزًا جديدًا من بوابة فاتورة (صالح ساعة واحدة). ${m[1]}`],
    [/^The Fatoora platform has a problem right now \((\d+)\): (.*)$/, (m) => `منصة فاتورة لا تستجيب الآن (${m[1]}). حاول بعد قليل`],
    [/^The Fatoora platform did not accept the device's (credentials|certificate): (.*)$/, (m) => `لم تقبل المنصة شهادة هذا الجهاز. أعد الربط برمز جديد. ${m[2]}`],
    [/^The certificate request was refused \((\d+)\): (.*)$/, (m) => `رفضت المنصة طلب الشهادة (${m[1]}): ${m[2]}`],
    [/^The production certificate was refused \((\d+)\): (.*)$/, (m) => `رفضت المنصة إصدار الشهادة النهائية (${m[1]}): ${m[2]}`],
    [/^The platform refused the request \((\d+)\): (.*)$/, (m) => `رفضت المنصة الطلب (${m[1]}): ${m[2]}`],
    [/^ZATCA's compliance check refused the sample (\w+): (.*)$/, (m) => `رفض فحص المطابقة الفاتورة التجريبية: ${m[2]}`]
  ]
)
