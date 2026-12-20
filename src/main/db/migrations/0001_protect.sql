-- Protections the database itself enforces, whatever the code does (docs/BACKEND_PLAN.md §2):
-- the audit log only grows; issued documents, closings and stock moves are never edited or deleted;
-- other records are only marked deleted. Erasing the whole shop removes the file, not rows.
CREATE TRIGGER `audit_log_no_update` BEFORE UPDATE ON `audit_log` BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
--> statement-breakpoint
CREATE TRIGGER `audit_log_no_delete` BEFORE DELETE ON `audit_log` BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
--> statement-breakpoint
CREATE TRIGGER `invoices_no_delete` BEFORE DELETE ON `invoices` BEGIN SELECT RAISE(ABORT, 'an issued invoice is never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `invoices_fixed` BEFORE UPDATE OF number, uuid, counter, issued_at, business_date, shift_id, cashier_id, customer_account_id, net, tax, discount, total, tendered, change, replaces_id ON `invoices` BEGIN SELECT RAISE(ABORT, 'an issued invoice is never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `invoice_lines_no_update` BEFORE UPDATE ON `invoice_lines` BEGIN SELECT RAISE(ABORT, 'invoice_lines rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `invoice_lines_no_delete` BEFORE DELETE ON `invoice_lines` BEGIN SELECT RAISE(ABORT, 'invoice_lines rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `invoice_payments_no_update` BEFORE UPDATE ON `invoice_payments` BEGIN SELECT RAISE(ABORT, 'invoice_payments rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `invoice_payments_no_delete` BEFORE DELETE ON `invoice_payments` BEGIN SELECT RAISE(ABORT, 'invoice_payments rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `credit_notes_no_update` BEFORE UPDATE ON `credit_notes` BEGIN SELECT RAISE(ABORT, 'credit_notes rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `credit_notes_no_delete` BEFORE DELETE ON `credit_notes` BEGIN SELECT RAISE(ABORT, 'credit_notes rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `credit_note_lines_no_update` BEFORE UPDATE ON `credit_note_lines` BEGIN SELECT RAISE(ABORT, 'credit_note_lines rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `credit_note_lines_no_delete` BEFORE DELETE ON `credit_note_lines` BEGIN SELECT RAISE(ABORT, 'credit_note_lines rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `credit_note_refunds_no_update` BEFORE UPDATE ON `credit_note_refunds` BEGIN SELECT RAISE(ABORT, 'credit_note_refunds rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `credit_note_refunds_no_delete` BEFORE DELETE ON `credit_note_refunds` BEGIN SELECT RAISE(ABORT, 'credit_note_refunds rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `purchase_lines_no_update` BEFORE UPDATE ON `purchase_lines` BEGIN SELECT RAISE(ABORT, 'purchase_lines rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `purchase_lines_no_delete` BEFORE DELETE ON `purchase_lines` BEGIN SELECT RAISE(ABORT, 'purchase_lines rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `purchase_payments_no_update` BEFORE UPDATE ON `purchase_payments` BEGIN SELECT RAISE(ABORT, 'purchase_payments rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `purchase_payments_no_delete` BEFORE DELETE ON `purchase_payments` BEGIN SELECT RAISE(ABORT, 'purchase_payments rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `purchase_returns_no_update` BEFORE UPDATE ON `purchase_returns` BEGIN SELECT RAISE(ABORT, 'purchase_returns rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `purchase_returns_no_delete` BEFORE DELETE ON `purchase_returns` BEGIN SELECT RAISE(ABORT, 'purchase_returns rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `purchase_return_lines_no_update` BEFORE UPDATE ON `purchase_return_lines` BEGIN SELECT RAISE(ABORT, 'purchase_return_lines rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `purchase_return_lines_no_delete` BEFORE DELETE ON `purchase_return_lines` BEGIN SELECT RAISE(ABORT, 'purchase_return_lines rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `stock_moves_no_update` BEFORE UPDATE ON `stock_moves` BEGIN SELECT RAISE(ABORT, 'stock_moves rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `stock_moves_no_delete` BEFORE DELETE ON `stock_moves` BEGIN SELECT RAISE(ABORT, 'stock_moves rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `shift_closings_no_update` BEFORE UPDATE ON `shift_closings` BEGIN SELECT RAISE(ABORT, 'shift_closings rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `shift_closings_no_delete` BEFORE DELETE ON `shift_closings` BEGIN SELECT RAISE(ABORT, 'shift_closings rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `closing_corrections_no_update` BEFORE UPDATE ON `closing_corrections` BEGIN SELECT RAISE(ABORT, 'closing_corrections rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `closing_corrections_no_delete` BEFORE DELETE ON `closing_corrections` BEGIN SELECT RAISE(ABORT, 'closing_corrections rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `payroll_entries_no_update` BEFORE UPDATE ON `payroll_entries` BEGIN SELECT RAISE(ABORT, 'payroll_entries rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `payroll_entries_no_delete` BEFORE DELETE ON `payroll_entries` BEGIN SELECT RAISE(ABORT, 'payroll_entries rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `price_changes_no_update` BEFORE UPDATE ON `price_changes` BEGIN SELECT RAISE(ABORT, 'price_changes rows are never altered'); END;
--> statement-breakpoint
CREATE TRIGGER `price_changes_no_delete` BEFORE DELETE ON `price_changes` BEGIN SELECT RAISE(ABORT, 'price_changes rows are never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `purchases_no_delete` BEFORE DELETE ON `purchases` BEGIN SELECT RAISE(ABORT, 'a purchase is never deleted; cancel it'); END;
--> statement-breakpoint
CREATE TRIGGER `purchases_fixed` BEFORE UPDATE OF number, supplier_account_id, supplier_ref, date, entered_at, currency, net, tax, total, credit, user_id, shift_id ON `purchases` BEGIN SELECT RAISE(ABORT, 'a received purchase is never altered; cancel it'); END;
--> statement-breakpoint
CREATE TRIGGER `expenses_no_delete` BEFORE DELETE ON `expenses` BEGIN SELECT RAISE(ABORT, 'an expense is never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `account_tx_no_delete` BEFORE DELETE ON `account_tx` BEGIN SELECT RAISE(ABORT, 'a transaction is marked deleted, never removed'); END;
--> statement-breakpoint
CREATE TRIGGER `accounts_no_delete` BEFORE DELETE ON `accounts` BEGIN SELECT RAISE(ABORT, 'an account is marked deleted, never removed'); END;
--> statement-breakpoint
CREATE TRIGGER `shifts_no_delete` BEFORE DELETE ON `shifts` BEGIN SELECT RAISE(ABORT, 'a shift is never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `contacts_no_delete` BEFORE DELETE ON `contacts` BEGIN SELECT RAISE(ABORT, 'a contact is never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `employees_no_delete` BEFORE DELETE ON `employees` BEGIN SELECT RAISE(ABORT, 'an employee is archived, never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `products_no_delete` BEFORE DELETE ON `products` BEGIN SELECT RAISE(ABORT, 'a product is made inactive, never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `product_units_no_delete` BEFORE DELETE ON `product_units` BEGIN SELECT RAISE(ABORT, 'a unit is marked removed, never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `users_no_delete` BEFORE DELETE ON `users` BEGIN SELECT RAISE(ABORT, 'a user is deactivated, never deleted'); END;
