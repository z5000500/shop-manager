# Shop Manager · مدير المحل

Offline Windows point-of-sale, inventory and debt-ledger app for small Saudi shops.
Electron + React + TypeScript + Tailwind CSS.

**Status: ready to publish, version 1.5.1** (1.1.0 added the link with ZATCA's Fatoora platform: stamped
simplified invoices and credit notes, reported automatically, see `docs/ZATCA_GUIDE.md` and `src/main/zatca`;
1.2.0 adds browser-style tabs, a review step before a sale is saved, vouchers that pay several suppliers or
collect from several customers at once, a from/to invoice range in the Hijri or Gregorian calendar, free text
sections on the receipt and the label, and a typed line total plus split payment on purchases; 1.3.0 adds a
«make base unit» button that converts the stock, a unit switch on each till line (F3), finishing a sale without
printing (Alt), a four-part sales chart, and keeps a tab's unfinished sale while the tab visits other pages; 1.4.0
fixes crowded text on narrow windows and adds a display size setting, lists untracked products in Inventory (their
first count starts the counting), a barcode-label button on each inventory row, and a right-click menu on till lines
to edit the product or print its barcode in a new tab; 1.5.0 adds a debts-and-payments report, a chart on every report
(exports stay text tables), and expiry dates with a per-product warning period, shown in Inventory and the bell). Every screen reads and saves through the shop's own encrypted
SQLite file on the computer (docs/BACKEND_PLAN.md §10). A new shop starts empty with the first-run steps; the
demo data lives only in the browser preview (`npm run dev:web`). What still waits on the owner or the shop's
own hardware: trying the printing on the real printers, linking to ZATCA's simulation and production
platforms with a code from the owner's Fatoora account, the activation key, code-signing.

Guides for the shop: `docs/USER_GUIDE.md` (daily use), `docs/BACKUP_GUIDE.md` (backup and restore) and
`docs/ZATCA_GUIDE.md` (linking with Fatoora).

## Run it

```bash
npm install          # first time only
npm run dist         # builds the Windows installer: dist/Shop Manager Setup <version>.exe
npm run dev          # the app while developing (Electron, screens served from localhost:5173)
npm run dev:web      # the screens alone in a browser, demo data only (no database)
npm test             # database and operation tests
npm run typecheck
```

Installing puts «مدير المحل» on the desktop and in the Start menu. `dist/win-unpacked/Shop Manager.exe`
runs without installing. The shop's data stays in `%APPDATA%/Shop Manager` (never removed by uninstalling).

## Where things are

| Path | What |
|---|---|
| `docs/` | Specification, original Arabic brief, Tijarty summary, Panda receipt reference |
| `PRODUCT.md` | Product truth (users, purpose, decisions) |
| `.impeccable/surfaces/` | Agreed visual direction ("Riyal Ink") |
| `src/main`, `src/preload` | Electron main process and bridge |
| `src/main/db` | Database: schema, migrations, encryption key (Windows DPAPI), backups of the file |
| `src/main/services` | Every operation, one transaction each, with tests |
| `src/shared` | Rules and types used by both the database and the screens |
| `build/icon.png` | App icon (drawn by `scripts/make-icon.mjs`) |
| `src/renderer/src/styles/index.css` | Design tokens (colours, type, motion) |
| `src/renderer/src/components` | Shell (rail, top bar), UI kit, charts, the money plate |
| `src/renderer/src/features/pos` | Point of sale |
| `src/renderer/src/features/dashboard` | Home dashboard |
| `src/renderer/src/features/receipt` | 80 mm receipt + ZATCA phase-1 QR |
| `src/renderer/src/data` | Domain types and demo data |
| `src/renderer/src/lib` | Money math (integer halalas), Arabic search, dates (Gregorian/Hijri), i18n |

## Rules the code already follows

- Money is integer halalas; quantities are integer milli-units; VAT in basis points (15% = 1500).
- Prices are VAT-inclusive; each line splits into net + VAT; totals are sums of lines.
- Balances are derived from transactions (opening balance + debts − payments); the stored balance is a cache recounted in the same transaction.
- Western digits everywhere; Arabic-Indic digits typed by the user are converted.
- Review page for the receipt: `#/dev/receipt`.
