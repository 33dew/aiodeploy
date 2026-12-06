CREATE TABLE `database_backups` (
	`id` text PRIMARY KEY NOT NULL,
	`database_id` text NOT NULL,
	`file_name` text NOT NULL,
	`size_bytes` integer,
	`status` text DEFAULT 'running' NOT NULL,
	`trigger` text NOT NULL,
	`error` text,
	`created_by` text,
	`created_at` integer NOT NULL,
	`finished_at` integer,
	FOREIGN KEY (`database_id`) REFERENCES `databases`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `database_backups_database_id_idx` ON `database_backups` (`database_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `databases` ADD `backup_schedule` text DEFAULT 'daily' NOT NULL;--> statement-breakpoint
ALTER TABLE `databases` ADD `backup_hour` integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE `databases` ADD `backup_keep` integer DEFAULT 7 NOT NULL;