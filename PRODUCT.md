# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Electron + React (chosen by the owner, 2026-11-03). A Windows desktop app whose UI is a React web renderer; fully offline; local encrypted SQLite planned for the back-end phase. Work order agreed with the owner: the front-end is built and approved screen by screen first, the back-end (persistence, printing, backup) second.

## Users

- **Shop owner / manager.** First user is the project owner's own grocery / mini-market (Saudi Arabia). After that, the owner gives the app to other small shops, who use it the same way with their own name, logo, and tax number.
- **Cashiers** at the counter, selling with a USB barcode scanner and keyboard, and also on touch monitors (hybrid: both must feel native).
- **Inventory staff** receiving supplier deliveries, adjusting and counting stock.

Primary jobs: sell fast and correctly at the counter; keep stock right; know exactly who owes the shop and whom the shop owes; pay salaries; close the business day with cash that matches.

## Product Purpose

One offline Windows app for a small shop: point of sale and invoices (80 mm thermal receipts with VAT), products with several sale units and weight-based selling, inventory movements, purchases and suppliers, debtor/creditor ledgers (the owner's earlier app "Tijarty", fully integrated), employees and salary accrual, expenses, daily closing and shifts, reports with PDF/Excel export, settings, and encrypted backups.

Success: every sale, purchase, payment, and salary is recorded once and can be traced; the drawer reconciles at closing; the owner sees what is owed in both directions, per currency, at a glance.

## Positioning

A grocery POS with a real debt ledger built in. Separate creditor and debtor accounts per contact, opening balances, backdated entries with separate entry timestamps, credit limits, reminders, and statements, all connected to sales, purchases, and payroll, so a credit sale or a supplier purchase lands in the ledger automatically and only once. It replaces the paper credit notebook that Saudi grocery owners keep for regular customers.

## Operating Context

- Saudi Arabia retail. VAT 15% by default (editable, and stored on each finalized invoice). Default currency SAR; accounts can use 11 other currencies, never summed together.
- Arabic-first right-to-left UI with a complete English left-to-right UI. Western digits (0-9) everywhere. Dates shown Gregorian + Hijri (Umm al-Qura), with four display options.
- Counter hardware: keyboard-wedge barcode scanner, 80 mm thermal receipt printer, regular or touch monitor, possibly a cash drawer.
- The business day can end after midnight; the owner sets the closing time.
- Receipt layout reference: a Panda (KSA) supermarket thermal receipt (docs/reference/panda-receipt-reference.jpg): 80 mm roll, Arabic and English item names, "qty @ price" lines, totals at the bottom. Layout reference only; never Panda branding.

## Capabilities and Constraints

- Requirements: docs/Shop_Manager_Specification_EN.md (full spec), docs/Shop_Manger_original_AR.txt (owner's original brief), docs/APP_SUMMARY.md (Tijarty).
- Financial rules: no silent deletion (cancel/reverse with audit trail); balances derived from transactions; one business event creates one financial effect; sales value is separate from cash collected.
- Roles: owner/manager, cashier, inventory staff (configurable permissions; purchase cost hidden from cashiers by default).
- POS cart: quantity, unit price, and line total are all editable by the cashier (owner request, 2026-11-03); price edits respect the product's minimum price.
- Decided by the owner (2026-11-04, docs/BACKEND_PLAN.md §7): one till now, built so more devices can join later; cost per product is a weighted average from purchases or fixed as typed (a switch on each product, default from Settings); ZATCA phase 2 comes later in an update; owner signs in with a password, cashiers with a 4-6 digit PIN; one backup on this computer, replaced every 24 hours; a new employee's first salary date defaults to the start date; reminders show when the app opens and the app starts with Windows (on by default); fully offline for now.

## Brand Commitments

- Product name: "Shop Manager" in English, "مدير المحل" in the Arabic interface (chosen by the owner, 2026-11-03).
- Customer-facing documents (receipts, statements, reports) carry the shop's own logo, name, and tax number, not the app's brand.
- No Panda branding, logo, or business data anywhere.

## Evidence on Hand

- Specification documents and the Panda receipt photo in docs/.
- No real product catalog, customers, suppliers, employees, or shop logo yet. All front-end data is demo data and must be labeled as demo, never presented as real business data.

## Product Principles

1. Counter speed first: the sales screen never makes a cashier wait, hunt, or reach for the mouse.
2. One event, one record: every money or stock effect is created once, linked to its source, and never silently erased.
3. Every number says what it means: who owes whom, how much, in which currency, as of when.
4. Small-shop simple: ERP-grade correctness underneath, nothing ERP-like on the surface.
5. Arabic first, and equally good in English.

## Accessibility & Inclusion

- Hybrid touch and keyboard: counter controls at least 44 px, full keyboard operation with shortcuts, visible focus.
- Large tabular numerals readable at arm's length under shop lighting; color never the only carrier of meaning (owed vs. owing, shortage vs. overage).

## Owner decisions from the front-end review (2026-11-04)

- POS: per-line note column (printed under the item only when written); card payments are labelled «شبكة» (mada, Visa, Mastercard).
- Products: owner-made units (by weight or by count), owner-made categories and sub-categories, no "contains" field; products without a barcode get an internal EAN-13 (prefix 20) and the user is told. Cost has two linked boxes (owner, 2026-11-13): «التكلفة» before VAT and «مع الضريبة» with VAT; typing in either fills the other, and the with-VAT figure is the one saved.
- Invoices: edit = credit note + replacement invoice (ZATCA-safe); returns and cancellations are credit notes.
- Accounts: statement has a purchase/sale column that never moves the balance; only the unpaid part is a debt. Accounts can be deleted (warning when the balance is not zero) and kept for history.
- Purchases: «شراء» and «مرتجع»; a purchase return deducts its value from the supplier balance and lowers stock. Purchases and supplier accounts must stay linked in the back-end. No cost switch on the purchase screen (owner removed «تحديث التكلفة في بطاقات المنتجات», 2026-11-05): each product's «متوسط التكلفة» decides, e.g. 10 at 1.00 in stock + 20 bought at 1.30 → 1.20 when on, stays 1.00 when off.
- Daily closing (owner, 2026-11-04; the printed report's opening-float line removed 2026-11-13): the plate shows «إجمالي المبيعات» (cash + card + transfer), the same figure as the sales card; there is no "total expected" any more. The cashier types the drawer cash without the opening float, the card total and the transfer total, and one «الفارق» compares them with total sales: it starts at minus total sales and rises to zero (or above); no shortage per method. Once amounts are typed, money that moved for things other than sales shows as its own line, taken from the records: cash paid out of the drawer (expenses, suppliers, salaries) and refunds are added back, debt payments received are taken off. Saved: total sales, entered total, those lines, difference, reason (required when the difference is not zero) and the amounts per method. «آجل» is not counted as a sale there (it stays on the customer's account), and the drawer-movement cards are gone. The printed closing report and Reports → «الإقفالات اليومية» show the same.
- Money plates (owner, 2026-11-04): no text runs around the border (the repeated «SHOP MANAGER» microprint is removed everywhere); only the ink field and the engraved lines remain.
- Closed days are never rewritten (spec 13.3): the owner corrects one later with new amounts and a required reason; the original close and every correction stay visible on the closing page, the printed report and Reports → «الإقفالات اليومية».
- Home: the last-invoice card keeps only «عرض الفاتورة» (no reprint button); printing from that view is counted as a reprint.
- Settings: receipt sections can be reordered, aligned, resized and hidden; barcode labels are designed freely (drag every element, in millimetres).
- Payroll (owner, 2026-11-04): a new employee has a monthly salary and the date of the first salary; the salary is recorded automatically on that day and on the same day every month (once per month). The employee account reads: salary and bonus negative (owed by the shop), payment and deduction positive, down to zero. No advance («سلفة») button: «صرف راتب» covers it. Bonus reason optional, deduction reason required. Salaries also count as an expense category («رواتب») while keeping their own page.
- Customers & Suppliers uses the same «حساب جديد» form as Accounts & Debts.
- Settings → «بيانات المحل» ends with «حذف حساب المحل», shown to the owner only (owner, 2026-11-04; reworked 2026-11-13): it first asks «هل تريد حفظ نسخة احتياطية قبل الحذف؟», then the owner types «متأكد» (or "confirmed"); every shop record on this computer is erased and the app starts as newly installed. A chosen backup is saved and checked before anything is deleted.
- Settings → «بيانات المحل» is saved with a «حفظ» button (owner, 2026-11-13); the other settings sections still save by themselves. Once saved, the side bar shows the shop's logo and name in place of «مدير المحل» (the rosette and «مدير المحل» stay until a name or logo is saved), and the window title carries the shop name. Leaving with unsaved changes asks: save, discard, or stay. A VAT number may be left empty; a wrong one blocks saving.
- Prices and VAT (owner, 2026-11-13): there is no "with VAT / before VAT" switch on any page. Sale and minimum prices are typed with VAT, as the customer pays them. Wherever a cost is typed (product «التكلفة», purchase «التكلفة للوحدة») a «مع الضريبة» box sits beside it; the products list shows both cost columns.
- Purchases and purchase returns: the supplier is found by typing part of the name or phone, like adding a product (owner, 2026-11-13).
- The printed closing report has no opening-float line (owner, 2026-11-13); the closing page still tells the cashier to count the drawer without it.
- Products: «متوسط التكلفة» switch on every product (on = cost follows purchases as a weighted average; off = cost stays as typed). Settings → «الضريبة والأسعار» holds the starting choice for new products (on).
- Owner withdrawals have no button of their own: they are expenses in a category the shop creates (e.g. «سحب المدير»).
