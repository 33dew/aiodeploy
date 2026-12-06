CREATE TABLE `domains` (
	`id` text PRIMARY KEY NOT NULL,
	`hostname` text NOT NULL,
	`kind` text DEFAULT 'app' NOT NULL,
	`app_id` text,
	`created_by` text,
	`created_at` integer NOT NULL,
	`dns_status` text DEFAULT 'unknown' NOT NULL,
	`dns_addresses` text DEFAULT '[]' NOT NULL,
	`dns_checked_at` integer,
	`cert_status` text DEFAULT 'unknown' NOT NULL,
	`cert_issuer` text,
	`cert_expires_at` integer,
	`cert_error` text,
	`cert_checked_at` integer,
	FOREIGN KEY (`app_id`) REFERENCES `apps`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `domains_hostname_unique` ON `domains` (`hostname`);--> statement-breakpoint
CREATE INDEX `domains_app_id_idx` ON `domains` (`app_id`);