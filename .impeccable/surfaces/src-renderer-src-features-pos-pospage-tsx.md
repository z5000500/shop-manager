---
version: 1
slug: "src-renderer-src-features-pos-pospage-tsx"
primary_target: "src/renderer/src/features/pos/PosPage.tsx"
related_targets: ["src/renderer/src/features/dashboard/DashboardPage.tsx","src/renderer/src/features/receipt/Receipt.tsx"]
---

Scope: Shop Manager app shell, point of sale, dashboard, 80 mm receipt. Mode: Operate.
Audience: Saudi grocery owner and cashiers at the counter (scanner + keyboard and touch). Job: sell fast and correctly; owner reads the day at a glance.

## Direction contract

THESIS: Money is printed like money. The one decisive figure on each screen (amount due, change, today's sales, an account balance) is set as a riyal-banknote denomination plate; everything else is quiet security paper. Refuses the grey SaaS card grid and the product-tile POS.

OWN-WORLD: Intaglio-blue rail #17324d on security-paper ground #eef2ec with #fbfcfa work sheets and hairline #c9d3cc rules. Money inks by meaning: cash #0f7d52, mada #1e56a0, on-account #a85d1b, transfer #8e3b84 (validated CVD-safe in that order), owe/danger #b0263f. Readex Pro throughout; tabular digits in columns, proportional in the hero figure. Plate = ink field + guilloche (hypotrochoid rosettes, sine lattice); no microprint border (owner removed it, 2026-11-04).

STORY: The cashier scans, edits quantity/price/total inline, picks a payment ink, and the plate shows the amount due in that ink; finishing shows the change on a cash plate beside the receipt. The owner sees the business day's sales plate, hours, payment split, drawer cash, last invoice, debts both ways per currency, stock alerts, reminders.

FIRST VIEWPORT: RTL. Rail 240px at the start. POS: scan field (F2) over a dense cart table, PLU quick tiles at the bottom; 420–460px payment column with customer, subtotal/discount/VAT, the denomination plate, four method capsules (F5–F8), split, tender, then Finish & print (F12).

FORM: Riyal banknotes, position 3 of 7 on the grounded list; seed:fb0357149573cd65.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

Raises kept from declined challengers: hairline regions on one sheet (plate section); one reversed plate per screen (timetable); a short code on every quick tile (convention catalog); tabular, decimal-aligned figures (datamatics); flat ink capsules that label state (zoo map); fixed column scale across periods (botanical folio).

Unresolved: receipt direction (Arabic RTL vs mirroring the Panda LTR layout); official riyal symbol vs "ر.س"; remaining screens to be designed in the same world.
