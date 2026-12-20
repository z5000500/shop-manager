-- Vouchers: a payment voucher («سند صرف») pays several suppliers in one go; a receipt voucher («سند قبض») takes money from several customers.
CREATE TABLE `vouchers` (
	`id` text PRIMARY KEY NOT NULL,
	`number` text NOT NULL,
	`kind` text NOT NULL,
	`date` text NOT NULL,
	`entered_at` text NOT NULL,
	`currency` text NOT NULL,
	`total` integer NOT NULL,
	`status` text NOT NULL,
	`user_id` text NOT NULL,
	`shift_id` text,
	`note` text,
	`cancel_reason` text,
	`cancelled_at` text,
	`cancelled_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vouchers_number` ON `vouchers` (`number`);
--> statement-breakpoint
CREATE INDEX `vouchers_date` ON `vouchers` (`date`);
--> statement-breakpoint
CREATE TABLE `voucher_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`voucher_id` text NOT NULL,
	`position` integer NOT NULL,
	`account_id` text NOT NULL,
	`amount` integer NOT NULL,
	`note` text,
	FOREIGN KEY (`voucher_id`) REFERENCES `vouchers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `voucher_lines_voucher` ON `voucher_lines` (`voucher_id`);
--> statement-breakpoint
CREATE INDEX `voucher_lines_account` ON `voucher_lines` (`account_id`);
--> statement-breakpoint
CREATE TABLE `voucher_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`voucher_id` text NOT NULL,
	`method` text NOT NULL,
	`amount` integer NOT NULL,
	FOREIGN KEY (`voucher_id`) REFERENCES `vouchers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `voucher_payments_voucher` ON `voucher_payments` (`voucher_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `sequences` (`name`, `next`) VALUES ('voucher_payment', 1), ('voucher_receipt', 1);
--> statement-breakpoint
CREATE TRIGGER `vouchers_no_delete` BEFORE DELETE ON `vouchers` BEGIN SELECT RAISE(ABORT, 'a voucher is cancelled, never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `voucher_lines_no_delete` BEFORE DELETE ON `voucher_lines` BEGIN SELECT RAISE(ABORT, 'a voucher line is never deleted'); END;
