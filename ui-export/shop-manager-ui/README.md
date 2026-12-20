# واجهة «مدير المحل» — ملفات للتعديل

هذه نسخة من شاشات البرنامج وحدها، تعمل في المتصفح ببيانات تجريبية، بدون قاعدة البيانات وبدون برنامج سطح المكتب.
التعديل هنا لا يغيّر البرنامج المثبّت ولا بيانات محلك.

نسخة 13 نوفمبر 2026، وفيها آخر التعديلات: لا رصيد افتتاحي في تقرير الإقفال، البحث عن المورد بالاسم، خانة «مع الضريبة» بجانب التكلفة، الحذف الجديد لحساب المحل، وزر «حفظ» لبيانات المحل.

## التشغيل

تحتاج Node.js الإصدار 20 أو أحدث.

1. افتح الطرفية (Terminal) داخل مجلد `shop-manager-ui`.
2. اكتب `npm install` (مرة واحدة فقط).
3. اكتب `npm run dev` ثم افتح http://localhost:5173 في المتصفح.

أي تعديل تحفظه في الملفات يظهر في المتصفح فورًا.

## أين تجد كل شيء

| المكان | ما فيه |
|---|---|
| `src/renderer/src/features/` | كل صفحة في مجلد: `dashboard` الرئيسية، `pos` نقطة البيع، `invoices` الفواتير، `products` المنتجات، `inventory` المخزون، `purchases` المشتريات، `accounts` الحسابات والديون، `expenses` المصروفات، `closing` الإقفال اليومي، `contacts` العملاء والموردون، `employees` الموظفون والرواتب، `reports` التقارير، `settings` الإعدادات، `receipt` الفاتورة المطبوعة، `notifications` الإشعارات |
| `messages.ts` داخل مجلد كل صفحة | نصوص تلك الصفحة: العربي أولًا ثم الإنجليزي |
| `src/renderer/src/lib/i18n/ar.ts` و `en.ts` | النصوص العامة (القائمة، الأزرار المشتركة) |
| `src/renderer/src/components/ui/` | العناصر المشتركة: الأزرار، الحقول، النوافذ، المبلغ الكبير (`Plate.tsx`) |
| `src/renderer/src/components/shell/` | الشريط الجانبي (`Rail.tsx`) والشريط العلوي (`Topbar.tsx`) |
| `src/renderer/src/styles/index.css` | الألوان والخطوط والظلال، في أعلى الملف |
| `src/renderer/src/data/` | البيانات التجريبية |

الأدوات المستخدمة: React 19 و TypeScript و Tailwind CSS 4 و Vite، والنوافذ من Radix UI، والأيقونات من lucide.

## ملفات لا تغيّرها

هذه تربط الشاشات بقاعدة البيانات في البرنامج الكامل، وتغييرها هنا يكسر الربط عند الدمج:

- `src/renderer/src/lib/bridge.ts`
- `src/renderer/src/store/connect.ts`
- مجلد `src/shared/`: قواعد الحساب المشتركة مع قاعدة البيانات (المبالغ بالهللة، الضريبة، الإقفال)
- `src/preload/index.d.ts`

## إرجاع التعديلات

عندما تنتهي، اضغط المجلد كاملًا بدون مجلد `node_modules` وأرسله. سأدمج التعديلات في البرنامج وأتحقق أن كل شيء يعمل، ثم أبني نسخة جديدة. أبقِ أسماء الملفات والمجلدات كما هي قدر الإمكان.

---

# Shop Manager screens, for editing

The app's screens on their own, running in the browser with demo data: no database and no desktop app. Editing here changes neither the installed app nor the shop's data.

## Run

Needs Node.js 20 or later. In this folder: `npm install` once, then `npm run dev`, and open http://localhost:5173. Saved edits show in the browser at once.

## Where things are

- `src/renderer/src/features/<page>/`: one folder per page; each page's text is in its `messages.ts` (Arabic first, then English).
- `src/renderer/src/lib/i18n/ar.ts`, `en.ts`: shared text.
- `src/renderer/src/components/ui/`: shared parts (buttons, fields, dialogs, the money plate).
- `src/renderer/src/components/shell/`: side bar and top bar.
- `src/renderer/src/styles/index.css`: colours, fonts and shadows (top of the file).
- `src/renderer/src/data/`: demo data.

## Leave these unchanged

They connect the screens to the database in the full app: `src/renderer/src/lib/bridge.ts`, `src/renderer/src/store/connect.ts`, the `src/shared/` folder, and `src/preload/index.d.ts`.

## Sending changes back

Zip the whole folder without `node_modules` and send it back. The changes are merged into the app and checked before a new version is built.
