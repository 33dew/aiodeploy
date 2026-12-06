CREATE TABLE `database_links` (
	`database_id` text NOT NULL,
	`app_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`database_id`, `app_id`),
	FOREIGN KEY (`database_id`) REFERENCES `databases`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`app_id`) REFERENCES `apps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `database_links_app_id_idx` ON `database_links` (`app_id`);--> statement-breakpoint
CREATE TABLE `databases` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`engine` text NOT NULL,
	`version` text NOT NULL,
	`image` text NOT NULL,
	`username` text NOT NULL,
	`database_name` text,
	`password` text NOT NULL,
	`root_password` text,
	`host_port` integer NOT NULL,
	`memory_mb` integer,
	`desired_state` text DEFAULT 'running' NOT NULL,
	`last_error` text,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `databases_name_unique` ON `databases` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `databases_host_port_unique` ON `databases` (`host_port`);