import { defineMessages } from '@/lib/i18n/messages'

export const NM = defineMessages({
  title: ['الإشعارات', 'Notifications'],
  markAll: ['تحديد الكل كمقروء', 'Mark all as read'],
  markRead: ['تحديد كمقروء', 'Mark as read'],
  all: ['عرض كل الإشعارات', 'All notifications'],
  empty: ['لا توجد إشعارات جديدة', 'No new notifications'],
  emptyHint: ['ستظهر هنا التذكيرات وتنبيهات الديون والمخزون.', 'Reminders, debt and stock alerts will show up here.'],
  details: ['التفاصيل', 'Details'],
  go: ['الانتقال', 'Go to'],
  unread: ['غير مقروءة', 'Unread'],
  allTab: ['الكل', 'All'],
  upcoming: ['تذكيرات قادمة', 'Upcoming reminders'],
  noUpcoming: ['لا توجد تذكيرات قادمة.', 'No upcoming reminders.'],
  later: ['لاحقًا', 'Later'],
  open: ['فتح', 'Open'],
  dueNow: ['تذكير الآن', 'Reminder due'],
  snooze: ['تأجيل ساعة', 'Snooze 1 hour'],
  done: ['تم', 'Done'],
  doneToast: ['تم إنهاء التذكير', 'Reminder marked done'],
  snoozedToast: ['أُجّل التذكير ساعة', 'Reminder snoozed for an hour'],
  privacy: ['يظهر في إشعار النظام اسم الحساب والملاحظة فقط، بدون أي مبالغ.', 'System notifications show only the account name and the note, never amounts.'],

  'kind.reminder': ['تذكير', 'Reminder'],
  'kind.limit': ['حد الائتمان', 'Credit limit'],
  'kind.stock': ['المخزون', 'Stock'],
  'kind.unclosed': ['الإقفال', 'Closing'],
  'kind.idle': ['حسابات راكدة', 'Idle accounts'],

  'reminder.title': ['تذكير: {name}', 'Reminder: {name}'],
  'reminder.go': ['فتح الحساب', 'Open account'],
  'reminder.due': ['موعده', 'Due'],
  'limit.overTitle': ['تجاوز حد الائتمان: {name}', 'Over credit limit: {name}'],
  'limit.nearTitle': ['اقترب من حد الائتمان: {name}', 'Near credit limit: {name}'],
  'limit.body': ['الرصيد {balance} من حد {limit}', 'Balance {balance} of a {limit} limit'],
  'limit.go': ['فتح الحساب', 'Open account'],
  'stock.title': ['{count} قاربت على النفاد', '{count} running low'],
  'stock.go': ['عرض المنتجات', 'View products'],
  'stock.col.qty': ['المتوفر', 'In stock'],
  'stock.col.reorder': ['حد الطلب', 'Reorder at'],
  'unclosed.title': ['يوم عمل لم يُقفل', 'A business day is still open'],
  'unclosed.body': ['وردية {date} ما زالت مفتوحة. أقفلها قبل بداية يوم جديد.', 'The {date} shift is still open. Close it before a new day starts.'],
  'unclosed.go': ['الذهاب إلى الإقفال', 'Go to closing'],
  'idle.title': ['{count} بلا حركة منذ 30 يومًا', '{count} idle for 30+ days'],
  'idle.go': ['عرض الحسابات', 'View accounts'],
  'idle.days': ['منذ {days}', '{days} ago']
})

export const PRODUCT_FORMS = {
  ar: ['لا منتجات', 'منتج واحد', 'منتجان', '{n} منتجات', '{n} منتجًا', '{n} منتج'],
  en: ['{n} product', '{n} products']
} as const

export const ACCOUNT_FORMS = {
  ar: ['لا حسابات', 'حساب واحد', 'حسابان', '{n} حسابات', '{n} حسابًا', '{n} حساب'],
  en: ['{n} account', '{n} accounts']
} as const
