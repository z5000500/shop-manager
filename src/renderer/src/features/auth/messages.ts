import { defineMessages } from '@/lib/i18n/messages'

export const AUM = defineMessages({
  who: ['من يعمل الآن؟', 'Who is working now?'],
  whoHint: ['اختر اسمك ثم اكتب كلمة المرور أو الرمز', 'Choose your name, then type your password or PIN'],
  password: ['كلمة المرور', 'Password'],
  pin: ['الرمز السري', 'PIN'],
  pinHint: ['من 4 إلى 6 أرقام', '4 to 6 digits'],
  enter: ['دخول', 'Sign in'],
  other: ['مستخدم آخر', 'Someone else'],
  locked: ['البرنامج مقفل', 'The app is locked'],
  lock: ['قفل الشاشة', 'Lock the screen'],
  lockHint: ['قفل الشاشة أو تبديل المستخدم', 'Lock the screen or switch user'],
  noSecret: ['لم يوضع رمز لهذا المستخدم بعد. يضعه المالك من الإعدادات.', 'This user has no PIN yet. The owner sets it in Settings.'],

  // start-up problems
  'boot.title': ['تعذّر فتح بيانات المحل', 'The shop’s data could not be opened'],
  'boot.body': ['لم يتغير شيء في بياناتك. أغلق أي نسخة أخرى من البرنامج ثم أعد المحاولة. إذا تكرر ذلك، استعد آخر نسخة احتياطية.', 'Nothing in your data was changed. Close any other copy of the app, then try again. If it keeps happening, restore the latest backup.'],
  'boot.retry': ['إعادة المحاولة', 'Try again'],
  'boot.folder': ['مكان بيانات المحل', 'Where the shop’s data is kept'],
  'boot.detail': ['التفاصيل', 'Details'],
  'boot.key-missing': ['مفتاح قاعدة بيانات المحل غير موجود على هذا الجهاز. استعد نسخة احتياطية.', 'The key for this shop’s database is missing on this computer. Restore a backup.'],
  'boot.key-unreadable': ['تعذّر فتح مفتاح قاعدة بيانات المحل على هذا الجهاز. استعد نسخة احتياطية.', 'The key for this shop’s database cannot be unlocked on this computer. Restore a backup.'],
  'boot.wrong-key': ['ملف قاعدة البيانات لا يُفتح بمفتاح هذا الجهاز.', 'The database file does not open with this computer’s key.'],
  'boot.newer': ['قاعدة بيانات المحل أحدث من هذا البرنامج. حدّث البرنامج.', 'The shop’s database is newer than this app. Update the app.'],
  'boot.failed': ['تعذّر فتح قاعدة بيانات المحل.', 'The shop’s database could not be opened.'],
  'boot.read': ['فُتحت قاعدة البيانات لكن تعذّرت قراءة بعض السجلات.', 'The database opened, but some records could not be read.']
})
