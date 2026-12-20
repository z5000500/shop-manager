CREATE TABLE `account_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name_ar` text NOT NULL,
	`name_en` text NOT NULL,
	`built_in` integer NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `account_tx` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`date` text NOT NULL,
	`entered_at` text NOT NULL,
	`method` text,
	`note` text,
	`ref_type` text,
	`ref_id` text,
	`ref_number` text,
	`shift_id` text,
	`user_id` text,
	`deleted_at` text,
	`deleted_by` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "tx_amount_positive" CHECK("account_tx"."amount" > 0)
);
--> statement-breakpoint
CREATE INDEX `tx_account` ON `account_tx` (`account_id`,`date`);--> statement-breakpoint
CREATE INDEX `tx_ref` ON `account_tx` (`ref_type`,`ref_id`);--> statement-breakpoint
CREATE INDEX `tx_shift` ON `account_tx` (`shift_id`);--> statement-breakpoint
CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`contact_id` text NOT NULL,
	`type` text NOT NULL,
	`currency` text NOT NULL,
	`credit_limit` integer,
	`opening_amount` integer,
	`opening_date` text,
	`balance` integer NOT NULL,
	`created_at` text NOT NULL,
	`created_by` text,
	`deleted_at` text,
	`deleted_by` text,
	FOREIGN KEY (`contact_id`) REFERENCES `contacts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `accounts_contact` ON `accounts` (`contact_id`);--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`at` text NOT NULL,
	`user_id` text,
	`action` text NOT NULL,
	`target` text,
	`detail` text,
	`before` text,
	`after` text
);
--> statement-breakpoint
CREATE INDEX `audit_at` ON `audit_log` (`at`);--> statement-breakpoint
CREATE INDEX `audit_target` ON `audit_log` (`target`);--> statement-breakpoint
CREATE TABLE `backups` (
	`id` text PRIMARY KEY NOT NULL,
	`at` text NOT NULL,
	`kind` text NOT NULL,
	`path` text NOT NULL,
	`size` integer NOT NULL,
	`schema_version` integer NOT NULL,
	`ok` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name_ar` text NOT NULL,
	`name_en` text NOT NULL,
	`parent_id` text,
	`created_at` text NOT NULL,
	`created_by` text,
	FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `categories_parent` ON `categories` (`parent_id`);--> statement-breakpoint
CREATE TABLE `closing_corrections` (
	`id` text PRIMARY KEY NOT NULL,
	`shift_id` text NOT NULL,
	`at` text NOT NULL,
	`by` text NOT NULL,
	`reason` text NOT NULL,
	`cash` integer NOT NULL,
	`mada` integer NOT NULL,
	`transfer` integer NOT NULL,
	`total` integer NOT NULL,
	`difference` integer NOT NULL,
	FOREIGN KEY (`shift_id`) REFERENCES `shift_closings`(`shift_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `corrections_shift` ON `closing_corrections` (`shift_id`,`at`);--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`search` text NOT NULL,
	`kind` text NOT NULL,
	`phone` text,
	`email` text,
	`vat_number` text,
	`category_id` text NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	`created_by` text,
	`updated_at` text,
	FOREIGN KEY (`category_id`) REFERENCES `account_categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `contacts_phone` ON `contacts` (`phone`);--> statement-breakpoint
CREATE TABLE `credit_note_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`credit_note_id` text NOT NULL,
	`line_index` integer NOT NULL,
	`qty` integer NOT NULL,
	`gross` integer NOT NULL,
	`net` integer NOT NULL,
	`tax` integer NOT NULL,
	`restock` text NOT NULL,
	FOREIGN KEY (`credit_note_id`) REFERENCES `credit_notes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `credit_note_lines_note` ON `credit_note_lines` (`credit_note_id`);--> statement-breakpoint
CREATE TABLE `credit_note_refunds` (
	`id` text PRIMARY KEY NOT NULL,
	`credit_note_id` text NOT NULL,
	`method` text NOT NULL,
	`amount` integer NOT NULL,
	FOREIGN KEY (`credit_note_id`) REFERENCES `credit_notes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `credit_note_refunds_note` ON `credit_note_refunds` (`credit_note_id`);--> statement-breakpoint
CREATE TABLE `credit_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`number` text NOT NULL,
	`uuid` text NOT NULL,
	`counter` integer NOT NULL,
	`kind` text NOT NULL,
	`invoice_id` text NOT NULL,
	`at` text NOT NULL,
	`business_date` text NOT NULL,
	`shift_id` text,
	`user_id` text NOT NULL,
	`reason` text NOT NULL,
	`net` integer NOT NULL,
	`tax` integer NOT NULL,
	`total` integer NOT NULL,
	`hash` text,
	`prev_hash` text,
	FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `credit_notes_number` ON `credit_notes` (`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `credit_notes_counter` ON `credit_notes` (`counter`);--> statement-breakpoint
CREATE INDEX `credit_notes_invoice` ON `credit_notes` (`invoice_id`);--> statement-breakpoint
CREATE INDEX `credit_notes_shift` ON `credit_notes` (`shift_id`);--> statement-breakpoint
CREATE TABLE `employee_pauses` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`from` text NOT NULL,
	`to` text,
	`reason` text,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `pauses_employee` ON `employee_pauses` (`employee_id`);--> statement-breakpoint
CREATE TABLE `employees` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`phone` text,
	`job_title` text,
	`id_number` text,
	`salary` integer NOT NULL,
	`frequency` text NOT NULL,
	`start_date` text NOT NULL,
	`first_pay_date` text NOT NULL,
	`status` text NOT NULL,
	`user_id` text,
	`note` text,
	`created_at` text NOT NULL,
	`created_by` text,
	`updated_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `expense_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name_ar` text NOT NULL,
	`name_en` text NOT NULL,
	`created_at` text NOT NULL,
	`created_by` text
);
--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`number` text NOT NULL,
	`category_id` text NOT NULL,
	`amount` integer NOT NULL,
	`method` text NOT NULL,
	`account_id` text,
	`date` text NOT NULL,
	`entered_at` text NOT NULL,
	`user_id` text NOT NULL,
	`shift_id` text,
	`note` text,
	FOREIGN KEY (`category_id`) REFERENCES `expense_categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "expense_amount_positive" CHECK("expenses"."amount" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `expenses_number` ON `expenses` (`number`);--> statement-breakpoint
CREATE INDEX `expenses_date` ON `expenses` (`date`);--> statement-breakpoint
CREATE INDEX `expenses_shift` ON `expenses` (`shift_id`);--> statement-breakpoint
CREATE TABLE `invoice_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`invoice_id` text NOT NULL,
	`position` integer NOT NULL,
	`product_id` text NOT NULL,
	`unit_id` text,
	`name_ar` text NOT NULL,
	`name_en` text NOT NULL,
	`unit_name_ar` text NOT NULL,
	`unit_name_en` text NOT NULL,
	`sale_type` text NOT NULL,
	`symbol_ar` text,
	`symbol_en` text,
	`qty` integer NOT NULL,
	`unit_price` integer NOT NULL,
	`tax_rate` integer NOT NULL,
	`net` integer NOT NULL,
	`tax` integer NOT NULL,
	`gross` integer NOT NULL,
	`discount` integer NOT NULL,
	`note` text,
	`unit_cost` integer,
	FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`unit_id`) REFERENCES `product_units`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_lines_pos` ON `invoice_lines` (`invoice_id`,`position`);--> statement-breakpoint
CREATE INDEX `invoice_lines_product` ON `invoice_lines` (`product_id`);--> statement-breakpoint
CREATE TABLE `invoice_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`invoice_id` text NOT NULL,
	`method` text NOT NULL,
	`amount` integer NOT NULL,
	FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `invoice_payments_invoice` ON `invoice_payments` (`invoice_id`);--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`number` text NOT NULL,
	`uuid` text NOT NULL,
	`counter` integer NOT NULL,
	`issued_at` text NOT NULL,
	`business_date` text NOT NULL,
	`shift_id` text,
	`cashier_id` text NOT NULL,
	`customer_account_id` text,
	`net` integer NOT NULL,
	`tax` integer NOT NULL,
	`discount` integer NOT NULL,
	`total` integer NOT NULL,
	`tendered` integer,
	`change` integer,
	`status` text NOT NULL,
	`replaces_id` text,
	`replaced_by_id` text,
	`reason` text,
	`reprints` integer DEFAULT 0 NOT NULL,
	`hash` text,
	`prev_hash` text,
	FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cashier_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`replaces_id`) REFERENCES `invoices`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_number` ON `invoices` (`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_uuid` ON `invoices` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_counter` ON `invoices` (`counter`);--> statement-breakpoint
CREATE INDEX `invoices_issued` ON `invoices` (`issued_at`);--> statement-breakpoint
CREATE INDEX `invoices_business_date` ON `invoices` (`business_date`);--> statement-breakpoint
CREATE INDEX `invoices_shift` ON `invoices` (`shift_id`);--> statement-breakpoint
CREATE INDEX `invoices_customer` ON `invoices` (`customer_account_id`);--> statement-breakpoint
CREATE TABLE `meta` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `notice_state` (
	`key` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL,
	`until` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `operations` (
	`key` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`result_id` text,
	`at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `organization` (
	`id` integer PRIMARY KEY NOT NULL,
	`name_ar` text NOT NULL,
	`name_en` text NOT NULL,
	`vat_number` text NOT NULL,
	`cr_number` text,
	`phones` text NOT NULL,
	`address_ar` text NOT NULL,
	`address_en` text NOT NULL,
	`currency` text NOT NULL,
	`tax_rate` integer NOT NULL,
	`prices_include_tax` integer NOT NULL,
	`closing_time` text NOT NULL,
	`logo` text,
	`updated_at` text NOT NULL,
	`updated_by` text,
	CONSTRAINT "organization_single_row" CHECK("organization"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `payroll_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`period` text,
	`date` text NOT NULL,
	`entered_at` text NOT NULL,
	`method` text,
	`note` text,
	`user_id` text,
	`shift_id` text,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "payroll_amount_positive" CHECK("payroll_entries"."amount" > 0)
);
--> statement-breakpoint
CREATE INDEX `payroll_employee` ON `payroll_entries` (`employee_id`,`date`);--> statement-breakpoint
CREATE INDEX `payroll_shift` ON `payroll_entries` (`shift_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `payroll_one_salary_a_month` ON `payroll_entries` (`employee_id`,`period`) WHERE "payroll_entries"."kind" = 'accrual';--> statement-breakpoint
CREATE TABLE `price_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`unit_id` text NOT NULL,
	`field` text NOT NULL,
	`old_value` integer,
	`new_value` integer NOT NULL,
	`source` text NOT NULL,
	`source_id` text,
	`at` text NOT NULL,
	`user_id` text,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`unit_id`) REFERENCES `product_units`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `price_changes_product` ON `price_changes` (`product_id`,`at`);--> statement-breakpoint
CREATE TABLE `product_units` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`position` integer NOT NULL,
	`def_id` text,
	`name_ar` text NOT NULL,
	`name_en` text NOT NULL,
	`sale_type` text NOT NULL,
	`symbol_ar` text,
	`symbol_en` text,
	`factor` integer,
	`barcode` text,
	`price` integer NOT NULL,
	`min_price` integer NOT NULL,
	`cost` integer NOT NULL,
	`removed_at` text,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`def_id`) REFERENCES `unit_defs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `units_product` ON `product_units` (`product_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `units_barcode` ON `product_units` (`barcode`) WHERE "product_units"."barcode" is not null and "product_units"."removed_at" is null;--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`name_ar` text NOT NULL,
	`name_en` text NOT NULL,
	`search` text NOT NULL,
	`category_id` text NOT NULL,
	`plu` text,
	`tax_rate` integer NOT NULL,
	`stock` integer,
	`reorder_at` integer,
	`quick` integer NOT NULL,
	`active` integer NOT NULL,
	`avg_cost` integer NOT NULL,
	`price_entry` text NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	`created_by` text,
	`updated_at` text NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `products_category` ON `products` (`category_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `products_plu` ON `products` (`plu`);--> statement-breakpoint
CREATE TABLE `purchase_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`purchase_id` text NOT NULL,
	`position` integer NOT NULL,
	`product_id` text NOT NULL,
	`unit_id` text NOT NULL,
	`name_ar` text NOT NULL,
	`name_en` text NOT NULL,
	`unit_name_ar` text NOT NULL,
	`unit_name_en` text NOT NULL,
	`sale_type` text NOT NULL,
	`qty` integer NOT NULL,
	`cost` integer NOT NULL,
	`tax_rate` integer NOT NULL,
	`net` integer NOT NULL,
	`tax` integer NOT NULL,
	`gross` integer NOT NULL,
	`stock_qty` integer,
	FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`unit_id`) REFERENCES `product_units`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `purchase_lines_purchase` ON `purchase_lines` (`purchase_id`);--> statement-breakpoint
CREATE INDEX `purchase_lines_product` ON `purchase_lines` (`product_id`);--> statement-breakpoint
CREATE TABLE `purchase_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`purchase_id` text NOT NULL,
	`method` text NOT NULL,
	`amount` integer NOT NULL,
	FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `purchase_payments_purchase` ON `purchase_payments` (`purchase_id`);--> statement-breakpoint
CREATE TABLE `purchase_return_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`return_id` text NOT NULL,
	`position` integer NOT NULL,
	`product_id` text NOT NULL,
	`unit_id` text NOT NULL,
	`name_ar` text NOT NULL,
	`name_en` text NOT NULL,
	`unit_name_ar` text NOT NULL,
	`unit_name_en` text NOT NULL,
	`sale_type` text NOT NULL,
	`qty` integer NOT NULL,
	`cost` integer NOT NULL,
	`tax_rate` integer NOT NULL,
	`net` integer NOT NULL,
	`tax` integer NOT NULL,
	`gross` integer NOT NULL,
	`stock_qty` integer,
	FOREIGN KEY (`return_id`) REFERENCES `purchase_returns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`unit_id`) REFERENCES `product_units`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `purchase_return_lines_return` ON `purchase_return_lines` (`return_id`);--> statement-breakpoint
CREATE TABLE `purchase_returns` (
	`id` text PRIMARY KEY NOT NULL,
	`number` text NOT NULL,
	`supplier_account_id` text NOT NULL,
	`purchase_id` text,
	`date` text NOT NULL,
	`entered_at` text NOT NULL,
	`currency` text NOT NULL,
	`net` integer NOT NULL,
	`tax` integer NOT NULL,
	`total` integer NOT NULL,
	`reason` text NOT NULL,
	`user_id` text NOT NULL,
	`shift_id` text,
	FOREIGN KEY (`supplier_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchase_returns_number` ON `purchase_returns` (`number`);--> statement-breakpoint
CREATE INDEX `purchase_returns_supplier` ON `purchase_returns` (`supplier_account_id`);--> statement-breakpoint
CREATE TABLE `purchases` (
	`id` text PRIMARY KEY NOT NULL,
	`number` text NOT NULL,
	`supplier_account_id` text NOT NULL,
	`supplier_ref` text,
	`date` text NOT NULL,
	`entered_at` text NOT NULL,
	`currency` text NOT NULL,
	`net` integer NOT NULL,
	`tax` integer NOT NULL,
	`total` integer NOT NULL,
	`credit` integer NOT NULL,
	`status` text NOT NULL,
	`user_id` text NOT NULL,
	`shift_id` text,
	`note` text,
	`cancel_reason` text,
	`cancelled_at` text,
	`cancelled_by` text,
	FOREIGN KEY (`supplier_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchases_number` ON `purchases` (`number`);--> statement-breakpoint
CREATE INDEX `purchases_supplier` ON `purchases` (`supplier_account_id`);--> statement-breakpoint
CREATE INDEX `purchases_date` ON `purchases` (`date`);--> statement-breakpoint
CREATE TABLE `reminders` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`at` text NOT NULL,
	`note` text NOT NULL,
	`done` integer NOT NULL,
	`done_at` text,
	`created_at` text NOT NULL,
	`created_by` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `reminders_at` ON `reminders` (`at`);--> statement-breakpoint
CREATE TABLE `sequences` (
	`name` text PRIMARY KEY NOT NULL,
	`next` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by` text
);
--> statement-breakpoint
CREATE TABLE `shift_closings` (
	`shift_id` text PRIMARY KEY NOT NULL,
	`sales_total` integer NOT NULL,
	`entered` integer NOT NULL,
	`adjusted` integer NOT NULL,
	`adj_expenses` integer NOT NULL,
	`adj_suppliers` integer NOT NULL,
	`adj_payroll` integer NOT NULL,
	`adj_refunds` integer NOT NULL,
	`adj_collections` integer NOT NULL,
	`difference` integer NOT NULL,
	`note` text,
	`cash_sales` integer NOT NULL,
	`mada_sales` integer NOT NULL,
	`transfer_sales` integer NOT NULL,
	`cash_entered` integer NOT NULL,
	`mada_entered` integer NOT NULL,
	`transfer_entered` integer NOT NULL,
	`closed_at` text NOT NULL,
	`closed_by` text NOT NULL,
	FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `shifts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`opened_at` text NOT NULL,
	`opening_float` integer NOT NULL,
	`business_date` text NOT NULL,
	`ended_at` text,
	`closed_at` text,
	`closed_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `shifts_opened` ON `shifts` (`opened_at`);--> statement-breakpoint
CREATE INDEX `shifts_business_date` ON `shifts` (`business_date`);--> statement-breakpoint
CREATE TABLE `stock_moves` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`qty` integer NOT NULL,
	`kind` text NOT NULL,
	`ref_type` text,
	`ref_id` text,
	`reason` text,
	`unit_cost` integer,
	`at` text NOT NULL,
	`user_id` text,
	`shift_id` text,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `stock_moves_product` ON `stock_moves` (`product_id`,`at`);--> statement-breakpoint
CREATE INDEX `stock_moves_ref` ON `stock_moves` (`ref_type`,`ref_id`);--> statement-breakpoint
CREATE TABLE `unit_defs` (
	`id` text PRIMARY KEY NOT NULL,
	`name_ar` text NOT NULL,
	`name_en` text NOT NULL,
	`sale_type` text NOT NULL,
	`symbol_ar` text,
	`symbol_en` text,
	`built_in` integer NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`username` text,
	`role` text NOT NULL,
	`password_hash` text,
	`pin_hash` text,
	`active` integer NOT NULL,
	`created_at` text NOT NULL,
	`created_by` text,
	`updated_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username` ON `users` (`username`);