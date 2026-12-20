-- ZATCA (Fatoora) integration: this device's registration, and the archive of stamped documents.
CREATE TABLE `zatca_device` (
	`id` integer PRIMARY KEY NOT NULL,
	`env` text NOT NULL,
	`serial` text NOT NULL,
	`common_name` text NOT NULL,
	`certificate` text NOT NULL,
	`token` text NOT NULL,
	`request_id` text,
	`not_after` text NOT NULL,
	`connected_at` text NOT NULL,
	`connected_by` text,
	`first_counter` integer NOT NULL,
	`last_icv` integer NOT NULL,
	`last_hash` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `zatca_documents` (
	`uuid` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`doc_id` text NOT NULL,
	`number` text NOT NULL,
	`env` text NOT NULL,
	`icv` integer NOT NULL,
	`hash` text NOT NULL,
	`pih` text NOT NULL,
	`qr` text NOT NULL,
	`xml` blob NOT NULL,
	`issued_at` text NOT NULL,
	`stamped_at` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_try_at` text,
	`reported_at` text,
	`response` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `zatca_documents_doc` ON `zatca_documents` (`doc_id`,`kind`);
--> statement-breakpoint
CREATE INDEX `zatca_documents_status` ON `zatca_documents` (`status`,`icv`);
--> statement-breakpoint
CREATE INDEX `zatca_documents_issued` ON `zatca_documents` (`issued_at`);
--> statement-breakpoint
CREATE TRIGGER `zatca_documents_no_delete` BEFORE DELETE ON `zatca_documents` BEGIN SELECT RAISE(ABORT, 'a stamped tax document is never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER `zatca_documents_fixed` BEFORE UPDATE OF uuid, kind, doc_id, number, env, icv, hash, pih, qr, xml, issued_at, stamped_at ON `zatca_documents` BEGIN SELECT RAISE(ABORT, 'a stamped tax document is never altered'); END;
