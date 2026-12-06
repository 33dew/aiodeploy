ALTER TABLE `apps` ADD `source_type` text DEFAULT 'image' NOT NULL;--> statement-breakpoint
ALTER TABLE `apps` ADD `git_url` text;--> statement-breakpoint
ALTER TABLE `apps` ADD `git_branch` text;--> statement-breakpoint
ALTER TABLE `apps` ADD `git_token` text;--> statement-breakpoint
ALTER TABLE `apps` ADD `root_dir` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `apps` ADD `source_updated_at` integer;--> statement-breakpoint
ALTER TABLE `deployments` ADD `image_ref` text;--> statement-breakpoint
ALTER TABLE `deployments` ADD `commit_sha` text;--> statement-breakpoint
ALTER TABLE `deployments` ADD `commit_message` text;--> statement-breakpoint
ALTER TABLE `deployments` ADD `commit_author` text;--> statement-breakpoint
ALTER TABLE `deployments` ADD `rollback_of` text;