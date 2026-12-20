# Comprehensive Specification for Shop Manager

## Purpose

This is an implementation-oriented specification to be sent to the AI developer together with the existing project files and the reference invoice image. `Shop Manger.txt` is the primary requirements document. `APP_SUMMARY.md` describes the existing Tijarty application whose functionality must be integrated into Shop Manager.

---

## 1. Instructions for the AI Developer

1. Read all attached files and inspect the actual project source code before making changes.
2. Treat `Shop Manger.txt` as the primary source of requirements and `APP_SUMMARY.md` as the specification of the Tijarty functionality that must be transferred and integrated—not merely as inspiration.
3. Do not assume the programming language, framework, database, UI architecture, or printing system. Inspect the existing project and preserve its architecture unless there is a clear technical reason to change it.
4. Do not create decorative or non-functional screens only. Saving, editing, searching, printing, reporting, and all relationships between records must work with real persisted data.
5. Clearly distinguish between original requirements, recommended enhancements, and settings or decisions that must be determined by the shop owner.
6. Never silently delete financial or inventory transactions. Use documented cancellation, reversal, or correction procedures and maintain an audit trail.
7. Do not use sample data as if it were real business data. Keep test data separate and clearly identify anything that is incomplete.
8. Keep the application simple enough for a small shop. Do not turn it into a complicated ERP system that is difficult to operate.
9. Financial and inventory balances must be traceable. Do not manually overwrite a balance when it can be derived from a transaction history.
10. If the source files contain gaps or ambiguities, document the assumption, choose the safest practical behavior, and make configurable decisions settings wherever possible. Do not conceal invented decisions.
11. Implement the work in stages, test each stage, and report which files were changed, which features work, and what remains incomplete.
12. The final deliverable must be a functioning application, not just a UI prototype or design mock-up.

## 2. Understanding the Application

Shop Manager is a Windows application intended to help small shops manage their daily business from one place. Its scope includes:

- Sales and invoices.
- Products, prices, units, and barcodes.
- Inventory quantities and stock movements.
- Purchases and suppliers.
- Debts, payments, receivable and payable accounts.
- Employees and salaries.
- Payment methods and cash/card movements.
- Daily closing and shifts.
- Dashboard and reports.
- Organization settings, tax settings, invoice settings, and backups.

### 2.1 Integration with Tijarty

The existing **Tijarty** application is focused on tracking debts and balances between a business owner and the people or organizations they deal with. Its complete described functionality must become a native part of Shop Manager and must be connected to sales, purchases, inventory, and employee payroll.

Do not transfer only the debt screen. Transfer the underlying functionality, including:

- Creditor and debtor accounts.
- Separate creditor and debtor accounts for the same contact when both relationships exist.
- Opening balances and their dates.
- Debts and payments.
- Multiple currencies, without combining different currencies.
- Credit limits and alerts.
- Categories and search.
- Backdated transaction dates, stored separately from actual entry timestamps.
- Editing and deleting transactions with automatic balance recalculation.
- Warnings when a payment exceeds the outstanding balance.
- Negative balance display.
- Account summaries on the dashboard.
- Account statements and date-range reports.
- Reminders.
- PDF and Excel export.
- Encrypted backup and restore, adapted for Windows.

Some original Tijarty features were designed for mobile devices, such as Android and iPhone notifications and mobile installation packages. For Shop Manager, implement a realistic Windows equivalent where possible. Do not claim that mobile-specific behavior works on Windows in exactly the same way.

## 3. Account Setup, Organization Information, and Settings

The primary requirements document calls for account creation or login and collection of the following organization information:

1. Organization or shop name.
2. Username and password.
3. Tax registration number.
4. Tax rate applied to prices, purchases, and sales.
5. Contact phone numbers and account/contact details.
6. Organization logo.
7. Invoice layout and customization settings.

### 3.1 Tax Rate

The default tax rate must be **15%**. The user should not be required to enter the rate during initial registration; the application should set it to 15% automatically. The user must be able to change it later from the organization information or settings page.

Implementation rules:

- Store the tax rate in organization settings; do not hard-code 15% throughout the codebase.
- Allow product prices to be entered either before tax or tax-inclusive.
- Calculate the corresponding values automatically.
- Store the tax rate actually applied to each finalized invoice. Changing the organization tax setting must not alter historical invoices.
- Use accurate decimal arithmetic and a consistent rounding rule for financial calculations.
- Where the business or jurisdiction requires it, support zero-rated or exempt items with a clear tax treatment. Do not assume this is required without checking the relevant rules.
- Do not claim official tax compliance until the actual requirements of the relevant country and authority have been verified and implemented.

The 15% value is the default stated in the project brief. It is not a claim that 15% is legally correct for every country, business, or transaction.

### 3.2 Organization Information

The organization information/settings page should allow the owner to edit:

- Organization name.
- Tax registration number.
- Contact numbers.
- Account or contact details that the owner wants displayed.
- Logo.
- Default currency.
- Tax rate.
- Language.
- Invoice layout and print settings.
- Daily closing time.
- Backup settings.

### 3.3 Login and Security

- Passwords must never be stored as plain text. Use an appropriate secure password-hashing method supported by the project's technology stack.
- Restrict sensitive settings, such as the tax number and tax rate, to users with suitable permissions.
- Do not introduce a cloud server, online account system, or remote authentication unless the existing project or the owner explicitly requires it.
- If the application uses local accounts, implement access control consistently rather than providing a login screen that has no effect on permissions.

## 4. Tax and Product Price Calculations

The user must be able to specify whether a product price is entered before tax or inclusive of tax.

If the entered price is before tax:

- Tax amount = pre-tax price × tax rate.
- Tax-inclusive price = pre-tax price + tax amount.

If the entered price includes tax:

- Pre-tax price = tax-inclusive price ÷ (1 + tax rate).
- Tax amount = tax-inclusive price − pre-tax price.

Display the pre-tax price, tax amount, and tax-inclusive price clearly wherever relevant. Apply a consistent rounding policy and avoid floating-point calculation errors in financial totals.

## 5. Invoice Design, Printing, and Reference Image

The owner will send a reference image of a **Panda (Saudi Arabia) invoice** separately from this Markdown document.

The AI developer must inspect that image before implementing the invoice design. The image is the primary visual reference for the invoice dimensions and layout.

### 5.1 Requirements for the Reference Image

1. Open and inspect the image visually.
2. Determine its width-to-height ratio and, if possible, its physical print dimensions. If DPI or physical size cannot be inferred, state that limitation and select the closest practical print size while keeping it configurable.
3. Examine the order of elements, spacing, alignment, font sizes, separators, product rows, and totals section.
4. Match the reference dimensions and proportions as closely as practical.
5. Do not assume the paper is A4. The reference may be a narrow thermal receipt.
6. Use the user's organization logo and information. Do not use Panda's logo, branding, or business data.
7. Test the preview and actual printing or PDF output, checking that no text or totals are clipped.

### 5.2 Default Invoice Content

The primary requirements document specifies this general order:

1. Organization logo at the top.
2. Organization name below the logo.
3. Date and invoice number.
4. List of purchased products.
5. Product price excluding tax.
6. Product price including tax.
7. Total of products excluding tax.
8. Net/total tax amount.
9. Grand total representing the amount the customer pays.

Depending on the selected layout and available space, the invoice may also include:

- Organization tax registration number.
- Contact number and address, if provided.
- Customer name and customer tax number, where needed.
- Payment method.
- Quantity and unit of measure.
- Unit price and line total.
- Discount, if applicable.
- Amount paid and outstanding balance, for partial or credit payments.
- An editable thank-you message or footer note.

Do not overcrowd a narrow thermal receipt. Preserve legibility and prioritize the required information.

### 5.3 Invoice Calculations

For each invoice line:

- Line subtotal before tax = quantity × unit price before tax.
- Line tax = line subtotal before tax × applicable tax rate.
- Line total including tax = line subtotal before tax + line tax.

Invoice totals:

- Invoice subtotal before tax = sum of all line subtotals before tax.
- Total tax = sum of all line tax amounts.
- Final total = subtotal before tax + total tax − applicable discount, using a clearly defined discount allocation/rounding rule.

Never label the pre-tax subtotal as the amount paid by the customer. Clearly distinguish the pre-tax subtotal, tax, and final payable amount.

### 5.4 Invoice Customization

The invoice settings page should provide:

- A live invoice preview.
- Options to show or hide optional elements.
- Logo selection.
- Font-size adjustment within print-safe limits.
- Editable footer text.
- Printer and paper-size selection where supported by the technology stack.
- Option to print an additional copy.
- Reprinting of historical invoices from the invoice archive.

Reprinting must not create a new sale, new payment, or additional inventory deduction.

## 6. Dashboard

### 6.1 Original Requirements

The dashboard must display:

- Sales summaries.
- The most recent invoice.

### 6.2 Tijarty Dashboard Features to Integrate

Preserve the following Tijarty summaries:

- Total amounts owed by the business and owed to the business, separately for each currency.
- Largest balance in each currency.
- Account with the longest period of inactivity, including the number of days.
- Number of accounts with no activity for 30 days or more.
- Today's reminders and upcoming reminders.
- Quick actions for adding a debt or payment, searching, opening an account statement, and generating a period report.

Never combine balances in different currencies into one total.

### 6.3 Recommended Dashboard Enhancements

Add useful, clickable summary cards for:

- Today's sales.
- Number of invoices today.
- Cash received.
- Card/network payments received.
- Credit sales or outstanding customer balances.
- Discounts.
- Tax collected on sales.
- Purchases during the selected period.
- Expenses.
- Expected cash in the drawer.
- Low-stock alerts.
- Cancelled or returned invoices.
- Warning when a previous business day or shift has not been closed.

These are recommended enhancements; the original required dashboard items must remain available.

## 7. Product Management

### 7.1 Original Product Fields

Each product must support:

1. Product name.
2. Wholesale/purchase cost (the price paid by the shop owner).
3. Selling price.
4. Minimum permitted selling price.
5. Type or sales unit, such as piece, carton, or weight.
6. Barcode.
7. Stock quantity, which is optional in the original brief.

### 7.2 Multiple Product Units and Variants

The original brief states that a product may have more than one type/unit, and that the price may be the only value that differs between types.

The application should therefore support multiple sales units or product variants. For example:

- Product: bottled water.
- Unit: one bottle, with its own selling price.
- Unit: one carton, with its own selling price.
- A different barcode may be assigned to each unit.
- If a carton contains a known number of bottles, an optional conversion factor can be defined.

For products sold by weight:

- Allow the user to enter the weight and calculate the price.
- Also allow the user to enter the desired price and calculate the corresponding weight.
- Clearly display the unit used, such as kilogram or gram.

Do not assume that every carton contains a fixed number of pieces. Make conversion factors configurable. Distinguish the inventory unit from the sales unit. If no conversion factor is known, do not perform an invented automatic conversion. Store the selected unit in the invoice line so that later changes to the product setup do not alter historical invoice details.

### 7.3 Price Floor

- Store wholesale cost, normal selling price, and minimum selling price separately.
- Warn when an employee attempts to sell below the minimum price.
- Allow the owner to decide whether the application blocks the sale or permits it with manager authorization.
- Do not expose purchase cost to employees who do not have permission to see it.

### 7.4 Barcode Support

- Allow manual barcode entry.
- Support USB barcode scanners or devices that behave like a keyboard, if compatible with the existing Windows technology.
- Search for and add products by scanning their barcode on the sales screen.
- Warn about duplicate barcodes and prevent ambiguous product lookup.
- Support a different barcode for each product unit where needed.
- Barcode label printing is a recommended enhancement.
- Weight-encoded or price-encoded barcodes must only be supported after their format has been explicitly configured; do not guess the encoding.

### 7.5 Recommended Additional Product Fields

- Product category.
- Short description.
- Reorder point/minimum stock threshold.
- Product image.
- Active or discontinued status.
- Creation and update timestamps.
- Price change history.
- Internal notes.

These are recommended enhancements and do not replace the original fields.

## 8. Inventory Management

Inventory must be connected to purchases, sales, returns, and adjustments.

### 8.1 Core Inventory Rules

- A finalized sale decreases stock according to the sold quantity, unit, and conversion factor.
- A purchase increases stock when goods are actually received.
- A returned item that is suitable for resale is added back to sellable stock.
- A damaged returned item must be tracked separately and must not be added to sellable stock.
- Damage, loss, and stock adjustments must be recorded as explicit inventory movements with a reason.
- Do not deduct stock merely because the sales screen was opened or an unsaved item was added to a cart.
- Reprinting an invoice must not deduct stock a second time.
- Do not silently delete historical stock movements.

### 8.2 Inventory Movement History

Each stock movement should record:

- Product and unit.
- Quantity before the movement.
- Incoming or outgoing quantity.
- Quantity after the movement.
- Movement type: sale, purchase, return, damage, loss, adjustment, or other defined reason.
- Related invoice, purchase, or source document number.
- Transaction date and entry timestamp.
- User/employee responsible.
- Note or reason.

### 8.3 Inventory Alerts and Reports

Recommended features:

- Low-stock alerts based on each product's reorder threshold.
- Out-of-stock report.
- Slow-moving product report.
- Best-selling product report.
- Inventory valuation at cost.
- Damage, loss, and adjustment history.
- Full and partial stocktaking.
- Product import from Excel/CSV, if useful and supported.

## 9. Sales Page and Point of Sale (POS)

The sales screen is one of the most important screens and must be fast and straightforward for shop staff.

### 9.1 Creating a Sale

The original requirements specify:

1. Enter or scan a product.
2. Enter its quantity.
3. For a piece-based product, enter the number of pieces.
4. For a weight-based product, enter the weight or the price the customer wants to purchase.
5. Calculate the total.
6. Select the payment method before printing the invoice.
7. Print the invoice.
8. Save all invoices so the seller can retrieve any invoice if a problem occurs.

### 9.2 Recommended Sales Screen Layout

- Prominent, fast product search/barcode field.
- List of products added to the current invoice.
- Product name, unit, quantity, unit price, and line total.
- Ability to change quantities before finalizing the sale.
- Ability to remove an item before finalization.
- Subtotal before tax, tax amount, and final total.
- Payment method selection.
- Optional customer selection for cash sales; require or suggest a customer according to the transaction type and settings.
- Clear finalize-and-print action.
- Save-as-draft option if needed.
- Keyboard shortcuts for frequent actions where supported.

### 9.3 Payment Methods

The minimum required methods are:

- Cash.
- Card/network.

Recommended additional methods:

- Bank transfer.
- Split payment, such as part cash and part card.
- Credit/on-account sale.
- Partial payment with an outstanding balance.

The payment method must be selected before printing, as required by the original brief. If split payment is enabled, the sum of the payment components must equal the amount due, or the application must clearly show the remaining amount or overpayment.

### 9.4 Credit Sales and Tijarty Integration

If the customer buys on credit or pays only part of the invoice:

- Create or use a debtor account for the customer.
- Record the unpaid amount as a debt owed by the customer.
- Record any immediate payment as a payment in the customer's account according to the account rules.
- Display the remaining balance clearly.
- Link the debt to the invoice number.
- When the customer pays later, record a payment against the account and, where appropriate, allocate it to the invoice.
- Never record the same amount twice in the customer's account.

### 9.5 Invoice Archive

Every invoice must retain:

- Unique sequential invoice number.
- Date and time.
- User who issued it.
- Products, quantities, and units.
- Pre-tax prices and tax-inclusive prices.
- Tax rate stored at the time of sale.
- Discounts.
- Invoice total.
- Payment method and split-payment details, if applicable.
- Customer, if specified.
- Invoice status.
- Relevant print/template information where needed.

Users must be able to search by invoice number, date, or customer; view details; reprint; export a PDF; and identify whether an invoice was returned, cancelled, or otherwise adjusted.

### 9.6 Cancellations and Returns

Recommended essential safeguards:

- Never erase a completed invoice without an audit trail.
- Use a cancelled status or a reversal/return document with a reason.
- Restore inventory correctly when a sale is reversed, considering whether returned goods are sellable or damaged.
- Reverse the financial, payment, and tax effects correctly.
- Record who performed the cancellation/return, when, and why.
- Support full and partial returns rather than only whole-invoice cancellation.

## 10. Purchases and Suppliers

The primary requirements include supplier/debt management and purchasing, and explicitly require the supplier's tax number and optional contact details.

### 10.1 Supplier Profile

Required fields:

1. Supplier name.
2. Supplier tax registration number.
3. Phone number (optional).
4. Email address (optional).
5. Other optional contact details.
6. Notes.
7. Supplier category, if useful.

### 10.2 Purchase Entry

Provide a purchase screen that supports:

- Selecting a supplier.
- Adding products, quantities, and units.
- Entering purchase cost.
- Specifying whether the entered price includes tax.
- Calculating tax and total.
- Recording payment method: cash, card/network, transfer, or credit, with partial payment where appropriate.
- Recording the supplier's document number and date.
- Purchase status, such as draft, received, partially received, or cancelled, if these states are implemented.

### 10.3 Purchase Effects on Stock and Accounts

- Increase stock only when goods are actually received, unless the application deliberately treats an approved purchase as an immediate receipt.
- A credit purchase creates one payable balance in the supplier's creditor account.
- A partial payment reduces that supplier balance by the amount paid.
- A fully paid purchase must not leave an outstanding payable balance.
- Link the purchase to the supplier, stock movement, and payment record.
- Do not create the same supplier debt once from the purchase screen and again from the debt screen. The transaction must be created once and shown in both relevant areas.

## 11. Debt and Account Management — Full Tijarty Integration

This is one of the most important sections. The rules described in `APP_SUMMARY.md` must be preserved.

### 11.1 Contacts and Account Types

An account may be created for a new or existing contact, including:

- Individual.
- Company.
- Supplier.
- Customer.
- Sales representative.
- Organization or institution.
- Other user-defined contact types.

Keep the contact entity separate from its financial accounts. One contact may have more than one account.

### 11.2 Creditor and Debtor Accounts

**Creditor account:** The business buys from this party on credit and pays them later. The business owes money to this party.

**Debtor account:** The business sells to this party on credit and collects payment later. This party owes money to the business.

Critical rule: if the same person or organization is both a supplier and a customer, create two separate linked accounts. Display them side by side if helpful. Never automatically offset one account's balance against the other merely because the contact name or phone number is the same.

### 11.3 Transaction Types and Balance Formula

Tijarty has only two basic transaction types:

1. **Debt:** increases the outstanding amount on the account.
2. **Payment:** decreases the outstanding amount on the account.

Outstanding balance:

**Balance = total debts (including the opening balance) − total payments.**

The UI must clearly explain what a positive or negative balance means for the relevant account type. Do not force users to infer whether the business owes money or is owed money.

### 11.4 Opening Balance

- Optional when creating an account.
- Must have an associated date.
- Allows a business to move from a paper ledger or previous application without re-entering every historical transaction.
- Must appear clearly as an opening balance, not as a fictitious sale or purchase.

### 11.5 Currencies

The original Tijarty summary states that Saudi riyal is the default currency and that 11 additional currencies are available.

For Shop Manager:

- Preserve multi-currency account support if the currency list exists in the project, or provide an extensible currency structure.
- Each account has one selected currency.
- Never add balances in different currencies together.
- Do not automatically convert balances into one currency without an explicit exchange rate, date, and clearly defined conversion action.
- The default currency for the new business should be configurable; do not assume that the Saudi riyal must be the default for every Shop Manager installation.

### 11.6 Credit Limit

- Optional credit limit for each account.
- Alert when the balance reaches 80% of the limit.
- Alert when the limit is exceeded.
- A warning may also appear when attempting a credit sale to a customer who is near or above the limit.
- Blocking the transaction should be configurable or controlled by suitable permissions.

### 11.7 Categories and Search

Original Tijarty categories include:

- Customers.
- Suppliers.
- Personal.
- Additional categories created by the user.

Search must support:

- Name.
- Phone number.
- Arabic normalization so search is not disrupted by hamza variants or diacritics, as described in the original app.
- Filters by account type, category, currency, and balance status.

### 11.8 Adding a Debt or Payment

Each transaction should record:

- Account.
- Transaction type: debt or payment.
- Amount.
- Transaction date.
- Actual entry timestamp, stored separately.
- Payment method when the transaction is a payment: cash, card/network, transfer, or another enabled method.
- Note.
- Related invoice/reference number, if applicable.

Date rules from Tijarty:

- Allow today's date or a past date.
- Do not accept a future transaction date under the original Tijarty rule, unless a separate future scheduling feature is deliberately introduced later.
- Store the actual time the transaction was entered separately from its business transaction date. This is important when a user enters a backdated transaction today.

### 11.9 Editing and Deleting Transactions

- Allow editing and deletion according to permissions.
- Recalculate account balances automatically after changes.
- Update relevant statements and reports.
- Maintain an audit trail for changes and deletions, especially for transactions generated by a sale or purchase document.
- If a transaction is linked to an invoice or purchase, do not allow an edit or deletion that leaves the document, account balance, and inventory inconsistent. Prefer reversing or correcting the originating document through a documented process.

### 11.10 Payment Larger Than the Outstanding Balance

- Show a warning before saving a payment greater than the remaining balance.
- The application may allow the user to proceed after confirmation, consistent with the original Tijarty behavior.
- If the balance becomes negative, display it in green as in Tijarty and explain that it represents an excess balance/credit in favor of the other party, according to the account type.
- Do not hide the negative balance or present it as an unexplained calculation error.

### 11.11 Reminders

- A reminder can be created for any account.
- Each reminder has a date, time, and note.
- Show today's and upcoming reminders on the dashboard.
- On Windows, use native system notifications or in-app reminders according to the existing technology and what can actually be implemented and tested.
- If the application is closed, clearly establish whether reminders can still be delivered in the background. Do not claim that they work while the application is closed unless this has been implemented and tested.
- Avoid displaying financial amounts in lock-screen notifications by default.
- Opening a reminder should navigate directly to its associated account.

## 12. Employees and Payroll

The primary requirements place employee management within the debt/purchase management area.

### 12.1 Employee Profile

Store:

- Employee name.
- Phone/contact information, if provided.
- Salary.
- Employment start date.
- Employment status.
- Notes.
- Login credentials and permissions if the employee will use the application.

### 12.2 Salary Logic

The primary requirements specify that salaries can be treated like debts:

- When an employee and salary are registered, the salary amount is automatically added as an amount owed to that employee.
- Each amount paid to the employee is recorded as a payment.
- Each employee has a control to stop salary accrual.
- This may be needed for unpaid leave.
- There is also a delete control for employees who are dismissed or resign.

Important implementation clarification:

Do not create the same salary obligation every time the screen is opened or the application restarts. Use a defined salary accrual schedule that prevents duplicate obligations for the same period.

Recommended behavior:

1. Store the salary amount, pay frequency, and accrual start date.
2. Create one salary obligation for each eligible pay period.
3. Show the obligation in the employee's account as an amount owed by the business to the employee.
4. Record every payment as a payment against that obligation/account.
5. Support multiple partial salary payments.
6. Keep any unpaid amount outstanding.
7. Prevent duplicate accrual for the same employee and pay period.

### 12.3 Stopping Salary and Unpaid Leave

- Provide a control to stop future salary accrual.
- Do not delete previously accrued salaries or recorded payments.
- Record the effective stop date and reason.
- Record a restart/resumption date when the employee returns.
- For unpaid leave, either pause accrual or calculate a partial-period deduction according to a clearly defined policy.
- Keep a history of suspensions and resumptions.

### 12.4 Employee Deletion

- If an employee has no financial history, deletion may be allowed according to permissions.
- If the employee has salary or payment history, archive or deactivate the employee instead of permanently deleting the historical record.
- Preserve all previous salary statements and payments.
- Prevent an inactive employee from logging in.

### 12.5 Recommended Payroll Enhancements

- Monthly payroll statement.
- Total accrued, paid, and outstanding salary summaries.
- PDF/Excel payroll export.
- Employee advances recorded as a distinct transaction or account, without confusing advances with unpaid salary.
- Different permissions for managers and staff.

## 13. Daily Closing and Shifts

The primary requirements call for a closing page showing cash and card/network amounts so the worker can verify them and close the business day. The shop owner chooses the closing time.

### 13.1 Closing Time

- Let the owner configure the closing time.
- Do not assume the business day ends at midnight.
- Support a business-day boundary that differs from the calendar-day boundary, for example when the shop closes after midnight.

### 13.2 Closing Screen

Display at least:

- Shift/business-date period.
- Responsible employee.
- Total cash sales.
- Total card/network sales.
- Transfers and other enabled payment methods.
- Returns/refunds.
- Cash expenses recorded during the shift.
- Cash paid into or removed from the drawer.
- Expected cash amount.
- Actual cash counted and entered by the employee.
- Difference between expected and actual cash.
- Closing notes.

### 13.3 Expected Versus Actual Cash

- Calculate expected cash from recorded cash movements, not simply from total sales.
- Do not include card/network payments in the cash drawer total.
- Split payments must be allocated to the correct payment methods.
- Clearly show a cash shortage or overage.
- Do not hide a difference. Closing may be allowed with a documented reason and appropriate permission.
- Once closed, the shift should be locked. Any later correction must be documented rather than silently changing the historical close.

### 13.4 Unclosed-Day Warning

If a new business day begins and the previous day has not been closed, display a warning on the dashboard. The application may block a new shift or allow it with a warning, according to the owner's setting. Never create an automatic closing using guessed amounts.

### 13.5 Recommended Enhancements

- Open and close shifts per employee.
- Historical shift archive.
- Cash-difference report by employee.
- Separate permissions for opening/closing shifts and editing transactions.
- Support for multiple cash drawers or POS stations if the business grows.

## 14. Reports and Account Statements

All reports must support date filters and remain consistent with the underlying transaction records.

### 14.1 Sales Reports

- Sales by day, week, month, or custom date range.
- Invoice count.
- Sales by product.
- Sales by category.
- Sales by employee.
- Sales by payment method.
- Tax totals.
- Discounts.
- Returns and cancellations.
- Average invoice value.
- Best-selling products.

### 14.2 Inventory Reports

- Current quantities.
- Low-stock products.
- Product movement history.
- Purchases and sales.
- Damage, loss, and adjustments.
- Inventory value at cost.
- Slow-moving products.

### 14.3 Tijarty Account Statement

Preserve the original account statement functionality:

- All transactions in chronological order.
- Balance after each transaction.
- Date-from/date-to filtering.
- Correct balance calculated from the beginning of the account history even when only a date range is displayed.
- Total debts.
- Total payments.
- Remaining balance.
- PDF and Excel export.
- Sharing through Windows-supported methods, such as email or messaging applications.

### 14.4 Tijarty Period Report

- All account transactions between two selected dates.
- Separate totals for each currency.
- Debts and payments for creditor accounts.
- Debts and payments for debtor accounts.
- Category filtering.
- PDF and Excel export.

### 14.5 Employee and Payroll Reports

- Amount accrued per employee.
- Amount paid.
- Outstanding amount.
- Salaries by month.
- Advances and deductions, if enabled.
- Employees with suspended salary accrual.

### 14.6 Closing Reports

- Each closing record.
- Expected and actual cash.
- Card/network total.
- Difference.
- Responsible employee.
- Recorded reasons for differences.

## 15. Exporting and Printing

Tijarty already supports PDF and Excel exports for account statements and period reports. Preserve this functionality and extend it to:

- Sales reports.
- Invoice archive.
- Inventory reports.
- Purchase reports.
- Payroll reports.
- Daily closing reports.

Export rules:

- Respect Arabic RTL and English LTR layouts.
- Respect the selected Gregorian/Hijri date display setting.
- Format numbers and currency correctly.
- Never combine different currencies in totals.
- Include organization name and report creation date.
- Do not include sensitive information unless the user's permissions allow it.
- PDFs must be readable and printable; Excel files must support sorting and analysis.

## 16. Gregorian and Hijri Dates

Preserve the date functionality from Tijarty, where technically feasible:

- Display Gregorian dates alongside Hijri dates.
- The original application uses the Umm al-Qura calendar.
- Provide these settings:
  1. Gregorian + Hijri.
  2. Hijri + Gregorian.
  3. Gregorian only.
  4. Hijri only.
- Apply the selected display format to screens, PDFs, and Excel files.
- Store dates internally in a consistent format suitable for sorting and calculations; convert them for display only.
- Changing the display preference must not change the actual transaction date.

## 17. Privacy, Security, and Backups

### 17.1 Privacy and Local Storage

The original Tijarty application has these properties:

- Works without an internet connection.
- Does not require an online account or login in its original version.
- Stores data locally on the device.
- Encrypts its database using SQLCipher.
- Uses an encryption key that does not leave the device.
- Data leaves the device only when the user chooses to share a file.

When integrating this into Shop Manager, inspect the current technology and determine which protections can be preserved. Do not assume that Shop Manager already uses SQLCipher. If it does not, evaluate an encryption approach suitable for its actual database and platform.

### 17.2 Backup and Restore

The original Tijarty backup behavior includes:

- One encrypted file protected by a password.
- The file contains all application data.
- The user can share the file.
- It can be restored on a new phone, including between Android and iPhone in the original app.
- An incorrect password must not change anything.
- If the password is forgotten, the file cannot be opened.

For the Windows version:

- Provide an encrypted backup file protected by a password.
- Include the database and all required related files, such as the organization logo, product images, and templates.
- Verify the backup's integrity before restoring it.
- A wrong password or corrupt file must never overwrite or damage the current database.
- Display the backup date, file size, and database/schema version.
- Test restore on a separate test database before accepting it as successful.
- Provide a reminder to create backups regularly.

### 17.3 Audit Log

Recommended audit logging for sensitive events:

- Login and logout.
- Adding, editing, or deleting products.
- Price changes.
- Tax-rate changes.
- Invoice creation and cancellation.
- Debt or payment changes.
- Payroll payments.
- Employee permission changes.
- Shift opening and closing.
- Backup creation and restoration.

Record the event, user, date/time, and previous/new values where relevant. Ordinary employees must not be able to delete audit records.

## 18. Users and Permissions

The primary document mentions login and employee management. Keep application user accounts logically distinct from employee records, while allowing them to be linked.

Suggested roles (make permissions configurable):

### Owner/Manager

- Access to all screens.
- Edit organization settings and tax settings.
- View purchase costs and profit-related information.
- Manage users and permissions.
- View and correct invoices with an audit trail.
- View all accounts and payroll records.
- Complete closings and authorized corrections.

### Cashier

- Create sales.
- Select payment methods.
- Print invoices.
- View invoices allowed by permissions.
- Cannot view purchase cost, profit, or payroll by default.
- Cannot change tax or organization settings.

### Inventory Employee

- Manage products within assigned permissions.
- Receive purchases.
- Perform stocktaking and adjustments.
- Cannot view payroll or sensitive financial accounts without permission.

These are suggested roles. Do not hard-code inflexible roles if configurable permissions can be implemented in the existing architecture.

## 19. Additional Recommendations Based on Similar Applications

This section contains recommended enhancements based on published functionality of comparable POS, inventory, and billing products. These are not original requirements from the two supplied project files.

### 19.1 Loyverse POS

Loyverse's published feature set includes fast sales, printed and electronic receipts, multiple payment methods, open tickets/orders, discounts and returns, product variants, cash management, barcodes including weight barcodes, printer/scanner/cash-drawer support, inventory management, low-stock alerts, purchase orders, stocktaking, inventory history, and sales/tax/shift/employee reports.

References:

- https://loyverse.com/features
- https://loyverse.com/en-us/back-office

Recommended features for Shop Manager:

1. Discounts per invoice or per product.
2. Partial and full returns.
3. Saving an open sale/order and continuing it later.
4. Tracking cash movements inside the drawer.
5. Low-stock alerts.
6. Stocktaking and adjustment history.
7. Sales reports by employee.
8. Printer, barcode scanner, and cash-drawer support where compatible with the Windows technology.
9. More than one payment method per invoice.
10. Shift and cash-difference reports.

These do not all need to be implemented in the first release. Prioritize them according to the implementation plan.

### 19.2 Zoho Inventory

Zoho Inventory's published functionality includes inventory management and item movement, product groups and composite items, serial/batch tracking, price lists, sales and purchase orders, purchase receiving, vendor bills, multiple warehouses, barcodes, stock adjustments, and inventory/sales/purchase reports.

References:

- https://www.zoho.com/us/inventory/kb/general-overview/zom-feature-list.html
- https://www.zoho.com/us/inventory/

Recommended features:

1. Reorder thresholds for products.
2. Clear supplier goods-receiving workflow.
3. Full and partial stocktaking.
4. A data model that can support another warehouse in the future, even if the first version has one warehouse.
5. Purchase and selling price history.
6. Inventory valuation report.
7. Composite products or packs only if relevant to the shop's business.

### 19.3 Vyapar

Vyapar's published functionality includes customizable invoices, thermal printing and PDF, inventory management, low-stock alerts, expense tracking, profit-and-loss reports, receivables/payables, and cash-flow reporting.

Reference:

- https://vyaparapp.in/pricing-detail

Recommended features:

1. Shop expenses.
2. Income and expense report.
3. Cash-flow summary.
4. Customizable invoice template.
5. Expiry-date and batch tracking for products that need it, such as food or medicines, if relevant to the shop.
6. Linking payments to invoices so users can identify paid and outstanding amounts.

### 19.4 Enhancement Priorities

**High priority — preferably alongside the core features:**

- Returns.
- Discounts.
- Low-stock alerts.
- Shop expenses.
- Inventory movement history.
- Reports by payment method.
- Audit logs for sensitive operations.
- Employee permissions.
- Tested backup and restore.
- Account statements linked to invoices and purchases.

**Medium priority:**

- Open orders/drafts.
- Partial and full stocktaking.
- Best- and slow-moving product reports.
- Inventory valuation.
- Barcode label printing.
- Multiple cash drawers.
- Expiry-date and batch tracking.
- Multiple warehouses.

**Future priority:**

- Multi-device synchronization.
- Online store integration.
- Payment gateway integration.
- Customer loyalty program.
- Multiple branches.
- Advanced analytics.

Do not prioritize future features before sales, inventory, accounts, and daily closing are reliable.

## 20. Financial and Inventory Integration Rules

This application combines several financial workflows. The following rules are essential to prevent duplicated or inconsistent transactions.

### 20.1 Never Duplicate a Financial Transaction

Each business event must create one consistent financial effect.

Examples:

- Credit purchase from a supplier: create one payable obligation, linked to the inventory receipt.
- Credit sale to a customer: create one receivable, linked to the sales invoice.
- Payment to a supplier: reduce the supplier's balance once.
- Payment received from a customer: reduce the customer's balance once.
- Salary payment: reduce the employee's outstanding salary once.
- Invoice reprinting: create no new financial or inventory movement.

### 20.2 Separate Sales from Collections

The invoice value is not necessarily equal to the amount of cash received.

Example:

- Invoice total: 115.
- Customer pays 100 in cash.
- Remaining 15 is on credit.

The application must show:

- Sale value: 115.
- Cash received: 100.
- Customer receivable: 15.

Do not report 115 as cash received by the drawer.

### 20.3 Separate Profit from Cash

- Sales are not the same as profit.
- Cash in the drawer is not profit.
- Inventory value is not a new cash expense each time it appears in a report.
- Cost of goods sold must follow a defined costing policy.
- If cost of goods sold is not implemented correctly, do not present a supposedly accurate net-profit figure.

### 20.4 Inventory Costing Method

The supplied files do not specify an inventory costing method. Choose and document one appropriate method, such as weighted average or FIFO, after considering the shop's needs. Do not mix methods within the same calculation or retroactively change historical costing without a migration and reconciliation plan.

### 20.5 Expenses

Recommended expense management:

- Add an expense.
- Category, such as rent, electricity, transport, maintenance, or other user-defined categories.
- Amount and currency.
- Date.
- Payment method.
- Optional note or attachment.
- Employee who recorded it.
- Cash expenses must affect cash movement and daily closing.
- Credit expenses may be linked to a suitable creditor account without recording the payable twice.

### 20.6 Deleting and Correcting Transactions

- Never erase a finalized financial transaction without a trace.
- Use cancellation, reversal, or documented correction.
- Store the reason for the correction or cancellation.
- Recalculate balances and reports from the transaction records.
- Prevent a correction from leaving an invoice without its stock movement or a stock movement without a source document, except for a properly documented standalone stock adjustment.

## 21. Suggested Screens and Navigation

Suggested application sections:

1. Dashboard.
2. Sales.
3. Invoices.
4. Products.
5. Inventory.
6. Purchases.
7. Accounts and debts.
8. Suppliers and customers.
9. Employees and payroll.
10. Expenses.
11. Daily closing and shifts.
12. Reports.
13. Settings.

Some sections may be grouped to keep the interface simple, but no required functionality should be hidden or difficult to find.

### 21.1 User Experience Principles

- Clear Arabic interface with right-to-left layout.
- English interface with left-to-right layout.
- Large, understandable buttons.
- Keep the sales screen uncluttered and fast.
- Make search and barcode scanning easy.
- Use clear success and error messages.
- Confirm sensitive operations before execution.
- Do not ask users to enter values that the application can calculate.
- Display currency beside every financial amount.
- Maintain consistent design across screens.
- Avoid unnecessary cards and metrics that make the interface crowded.

## 22. Suggested Data Model and Relationships

This is a logical proposal, not a mandatory database schema. Adapt it to the project's actual database and architecture.

Suggested entities:

- Organization/settings.
- Users.
- Roles and permissions.
- Employees.
- Contacts.
- Financial accounts.
- Account categories.
- Debt and payment transactions.
- Reminders.
- Products.
- Product units/variants.
- Barcodes.
- Inventory movements.
- Purchases.
- Purchase line items.
- Sales invoices.
- Sales invoice line items.
- Invoice payments.
- Payment methods.
- Expenses.
- Salary accruals.
- Salary payments.
- Shifts and daily closings.
- Audit log.
- Backup metadata/schema version.

### 22.1 Core Relationships

- One contact may have a separate creditor account and debtor account.
- One invoice contains multiple product lines.
- One invoice may have multiple payment components if split payment is enabled.
- An invoice is linked to the inventory movements it causes.
- A purchase is linked to its supplier, inventory receipt, and payment/debt record.
- An employee is linked to salary accruals and salary payments.
- A shift is linked to its employee and the cash/payment movements within the shift.
- Each transaction stores its actual entry timestamp separately from its business transaction date and records the responsible user.

### 22.2 Data Integrity Requirements

- Use unique identifiers for entities.
- Use database transactions when finalizing an invoice or purchase: either all related changes are saved successfully, or none are.
- Prevent duplicate finalization when a user clicks the action more than once.
- Enforce unique invoice numbers within the organization.
- Do not treat values displayed in the UI as the source of truth; calculate totals from persisted records.
- Preserve historical prices and tax rates on finalized documents.

## 23. Mandatory Acceptance Tests

The application must pass actual functional tests, not merely launch without errors.

### 23.1 Tax Tests

- Create an organization with the default 15% rate.
- Add a product with a pre-tax price and verify the tax and inclusive price.
- Enter a tax-inclusive price and verify the extracted pre-tax price.
- Change the organization tax rate and verify historical invoices remain unchanged.

### 23.2 Product Unit Tests

- Create a product sold by piece and carton.
- Set a conversion factor.
- Sell a carton and verify the correct number of pieces is deducted from stock.
- Create a weight-based product.
- Enter weight and then price in separate tests, verifying the corresponding calculation.

### 23.3 Sales Tests

- Sell a product for cash.
- Sell a product by card/network.
- Test split payment if enabled.
- Finalize and print an invoice.
- Reprint the invoice and verify that no duplicate sale or inventory deduction occurs.
- Verify the pre-tax amount, tax, and final total.

### 23.4 Debt and Account Tests

- Create a supplier as a creditor account.
- Create the same contact as a debtor account.
- Add debts and payments to both accounts.
- Verify the two balances remain separate.
- Add an opening balance with a past date.
- Enter a backdated transaction and verify the actual entry timestamp is current.
- Attempt to enter a future transaction date and verify it is rejected under the original rule.
- Enter a payment greater than the outstanding balance and verify the warning.
- Edit a transaction and verify all balances and statements are recalculated.

### 23.5 Purchase and Sales Integration Tests

- Record a credit purchase and verify exactly one debt appears in the supplier account.
- Make a partial supplier payment and verify the balance decreases once.
- Record a credit sale and verify exactly one debt appears in the customer account.
- Receive a customer payment and verify the balance decreases once.
- Cancel an invoice and verify the inventory, account, payment, and tax effects are reversed correctly.

### 23.6 Payroll Tests

- Register an employee with a salary.
- Create one salary accrual for a pay period.
- Restart the application and verify the same accrual is not duplicated.
- Pay part of the salary and then the remainder.
- Suspend salary accrual and verify only future accruals are stopped.
- Archive the employee while preserving history.

### 23.7 Daily Closing Tests

- Open a shift.
- Record cash and card sales.
- Record a cash expense.
- Enter the actual cash counted.
- Compare expected and actual cash.
- Record a difference and its reason.
- Close the shift.
- Verify the dashboard warns about any previous shift/business day left open.

### 23.8 Backup and Restore Tests

- Create an encrypted backup.
- Restore it using the correct password.
- Attempt restoration using an incorrect password.
- Attempt restoration from a corrupt backup file.
- Verify that failed restoration attempts do not damage the original database.
- Compare record counts, balances, and invoices before and after a successful restore.

### 23.9 Reference Invoice Tests

After receiving the Panda invoice image:

- Compare the aspect ratio.
- Compare element order and layout.
- Compare spacing and text sizes.
- Test actual printing at the intended size.
- Verify that the logo, totals, and text are not clipped.
- Test long product names, decimal quantities, and different prices.
- Test Arabic text direction and number readability.

## 24. Recommended Implementation Plan

Implement and test the project in stages rather than attempting everything at once.

### Stage 1: Inspect the Existing Project

- Inspect all files.
- Identify the programming language, framework, database, UI structure, and printing approach.
- Run the existing project and identify current issues.
- Understand the data model.
- Document the change plan without removing existing functionality.

### Stage 2: Organization Settings and Products

- Organization profile.
- Tax number and tax settings.
- Logo.
- Language.
- Products, units, variants, and barcodes.
- Core inventory functions.

### Stage 3: Sales and Invoices

- Sales screen.
- Payment methods.
- Tax calculations.
- Invoice persistence.
- Invoice layout based on the reference image.
- Printing and reprinting.
- Invoice archive.

### Stage 4: Tijarty Accounts

- Contacts and creditor/debtor accounts.
- Opening balances.
- Debts and payments.
- Currencies, categories, and search.
- Credit limits.
- Reminders.
- Account statements and reports.
- Credit-sale integration.

### Stage 5: Suppliers and Purchases

- Supplier profiles and tax numbers.
- Purchase entry.
- Goods receiving.
- Debts and payments.
- Integration with inventory and accounts.

### Stage 6: Employees and Payroll

- Employee records.
- Salary accruals.
- Salary payments.
- Suspension and resumption.
- Archiving and payroll reports.

### Stage 7: Expenses and Daily Closing

- Expenses.
- Shifts.
- Cash and card totals.
- Expected and actual cash.
- Differences and warnings.

### Stage 8: Reports and Security

- Sales, inventory, and account reports.
- PDF and Excel.
- Hijri/Gregorian date settings.
- Permissions and audit logs.
- Encrypted backup and restore.

### Stage 9: Testing and Delivery

- Run all acceptance tests.
- Fix defects.
- Verify data integrity.
- Prepare a Windows installation package or runnable build appropriate to the existing project.
- Document operation and backup procedures.
- Provide a list of completed and incomplete features.

## 25. Decisions That Must Not Be Assumed

The supplied files do not fully determine the following points:

1. **Exact invoice dimensions:** determine these from the reference image that the owner will send.
2. **Country and tax compliance:** 15% is the default in the brief, but actual legal requirements must be verified before claiming compliance.
3. **Inventory costing method:** the files do not specify FIFO, weighted average, or another method. Choose and document one.
4. **Multiple warehouses:** the brief mentions shop inventory but does not establish a requirement for multiple warehouses. Start with one warehouse and keep the design extensible if practical.
5. **Credit sales:** the sales section does not define them in detail. Integrating Tijarty makes customer credit accounts a logical and useful feature; make the behavior explicit and configurable.
6. **Discounts and returns:** these are useful POS enhancements but are not fully specified in the primary requirements. Implement them with clear accounting and inventory rules.
7. **Multiple simultaneous users/devices:** the number of concurrent users and multi-device operating model are not specified. Do not assume a central server or automatic synchronization.
8. **Default currency:** Tijarty used Saudi riyal by default, but the new Shop Manager organization should be able to select its own default currency.
9. **Salary accrual schedule:** the files require salary debts but do not define the pay date or partial-month policy. Make these explicit settings and prevent duplicate accruals.
10. **Reminders while the application is closed:** this depends on Windows capabilities and the way the application runs in the background. Test it and do not overstate support.
11. **Printer and barcode hardware:** verify compatibility with the actual framework and devices; do not claim universal printer support.
12. **Purchase and sales taxes:** document the treatment of input and output tax. Do not combine them into an unclear report.

## 26. Required Final Result

The final result must be a fully functioning Windows application for managing a small shop. The owner or an authorized employee should be able to use one application to:

1. Add products and define prices, units, and barcodes.
2. View available inventory quantities.
3. Sell products quickly and print an invoice using the same dimensions and a layout closely matching the separately supplied reference image.
4. See the pre-tax amount, tax, and final total.
5. Record the payment method accurately.
6. Retrieve any historical invoice.
7. Record supplier purchases and receive goods into inventory.
8. See what the business owes and what is owed to it for every customer and supplier.
9. Manage debts and payments without mixing creditor and debtor accounts.
10. Register employees and manage their salaries, accruals, and payments.
11. Review cash and card/network amounts, close the business day, and investigate discrepancies.
12. View clear sales, inventory, account, and employee reports.
13. Export PDF and Excel files.
14. Store and protect local data and create restorable backups.
15. Use a straightforward Arabic and English interface.

**Success criterion:** all modules must be functionally connected. A sale must affect its invoice, inventory, payment method, and customer account when sold on credit. A purchase must affect inventory and the supplier account. Payroll must affect the employee's outstanding entitlement and payments. Daily closing must reconcile actual cash movements. Separate screens that do not exchange data correctly do not constitute a completed application.

## 27. Research References

The following products were reviewed as references for features and workflows. They are not instructions to copy proprietary branding or designs.

1. **Loyverse POS — Features**  
   https://loyverse.com/features  
   Reference for POS, inventory, employees, shifts, barcodes, and receipts.

2. **Loyverse Back Office**  
   https://loyverse.com/en-us/back-office  
   Reference for analytics and sales, inventory, and employee reporting.

3. **Zoho Inventory — Feature List**  
   https://www.zoho.com/us/inventory/kb/general-overview/zom-feature-list.html  
   Reference for inventory, suppliers, purchase orders, receiving, barcodes, and reports.

4. **Zoho Inventory**  
   https://www.zoho.com/us/inventory/  
   Reference for purchasing, warehouse, order, and invoice management.

5. **Vyapar — Billing and Inventory**  
   https://vyaparapp.in/pricing-detail  
   Reference for customizable invoices, inventory, expenses, receivables/payables, and financial reports.

## 28. Files That Must Be Provided to the AI Developer

Send the following files together:

- `Shop Manger.txt` — the original primary requirements.
- `APP_SUMMARY.md` — the specification of the existing Tijarty application.
- `Shop_Manager_Specification_EN.md` — this comprehensive implementation specification.
- **The Panda invoice reference image** — to be sent separately and used as the visual reference for invoice dimensions and layout.
- The actual Shop Manager source-code/project files.

This document does not replace the source-code files. The AI developer must inspect the actual Shop Manager project so that changes are made inside the existing application rather than creating an unrelated replacement project.

**Final instruction:** Start by reading all supplied documents and inspecting the actual project. Then present an implementation plan tied to the existing files and architecture. Implement the requirements incrementally and test financial and inventory consistency at every stage. The deliverable must be a working application, not merely a visual design or UI prototype.
