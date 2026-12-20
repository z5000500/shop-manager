-- Expiry dates (owner, 2026-11-28): one date per product (the nearest on the shelf, empty when the product has none) and how many days before it the shop is warned: 30, 60, 75 or 90.
ALTER TABLE `products` ADD `expires_on` text;
--> statement-breakpoint
ALTER TABLE `products` ADD `expiry_warn_days` integer DEFAULT 30 NOT NULL;
