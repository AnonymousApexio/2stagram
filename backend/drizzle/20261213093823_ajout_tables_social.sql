CREATE TABLE `blocks` (
	`blocker_id` integer NOT NULL,
	`blocked_id` integer NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`blocker_id`, `blocked_id`),
	FOREIGN KEY (`blocker_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`blocked_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_blocks_self" CHECK("blocks"."blocker_id" <> "blocks"."blocked_id"),
	CONSTRAINT "ck_blocks_created_at_format" CHECK("blocks"."created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE INDEX `idx_blocks_blocked_id` ON `blocks` (`blocked_id`);--> statement-breakpoint
CREATE TABLE `conversation_members` (
	`conversation_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`added_by_id` integer NOT NULL,
	`added_at` text NOT NULL,
	`last_read_at` text,
	PRIMARY KEY(`conversation_id`, `user_id`),
	FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`added_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_conversation_members_added_at_format" CHECK("conversation_members"."added_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
	CONSTRAINT "ck_conversation_members_last_read_at_format" CHECK("conversation_members"."last_read_at" IS NULL OR "conversation_members"."last_read_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE INDEX `idx_conversation_members_user_id` ON `conversation_members` (`user_id`);--> statement-breakpoint
CREATE TABLE `conversations` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text,
	`is_group` integer NOT NULL,
	`created_by_id` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_conversations_is_group" CHECK("conversations"."is_group" IN (0, 1)),
	CONSTRAINT "ck_conversations_name" CHECK("conversations"."name" IS NULL OR length("conversations"."name") BETWEEN 1 AND 100),
	CONSTRAINT "ck_conversations_created_at_format" CHECK("conversations"."created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE TABLE `friendships` (
	`low_user_id` integer NOT NULL,
	`high_user_id` integer NOT NULL,
	`requester_id` integer NOT NULL,
	`status` text NOT NULL,
	`requested_at` text NOT NULL,
	PRIMARY KEY(`low_user_id`, `high_user_id`),
	FOREIGN KEY (`low_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`high_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requester_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_friendships_order" CHECK("friendships"."low_user_id" < "friendships"."high_user_id"),
	CONSTRAINT "ck_friendships_requester" CHECK("friendships"."requester_id" IN ("friendships"."low_user_id", "friendships"."high_user_id")),
	CONSTRAINT "ck_friendships_status" CHECK("friendships"."status" IN ('pending', 'accepted')),
	CONSTRAINT "ck_friendships_requested_at_format" CHECK("friendships"."requested_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE INDEX `idx_friendships_high_user_id` ON `friendships` (`high_user_id`);--> statement-breakpoint
CREATE TABLE `message_attachments` (
	`id` integer PRIMARY KEY NOT NULL,
	`message_id` integer NOT NULL,
	`media_type` text NOT NULL,
	`file_format` text NOT NULL,
	`file_path` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`width` integer,
	`height` integer,
	`duration_seconds` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_message_attachments_media_type" CHECK("message_attachments"."media_type" IN ('photo', 'video')),
	CONSTRAINT "ck_message_attachments_file_format" CHECK("message_attachments"."file_format" IN ('jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4')),
	CONSTRAINT "ck_message_attachments_type_format" CHECK(("message_attachments"."media_type" = 'photo' AND "message_attachments"."file_format" IN ('jpg', 'jpeg', 'png', 'webp', 'gif'))
        OR ("message_attachments"."media_type" = 'video' AND "message_attachments"."file_format" IN ('mp4'))),
	CONSTRAINT "ck_message_attachments_size_bytes" CHECK("message_attachments"."size_bytes" BETWEEN 1 AND 26214400),
	CONSTRAINT "ck_message_attachments_duration_seconds" CHECK("message_attachments"."duration_seconds" IS NULL
        OR ("message_attachments"."media_type" = 'video' AND "message_attachments"."duration_seconds" > 0)),
	CONSTRAINT "ck_message_attachments_dimensions" CHECK(("message_attachments"."width" IS NULL AND "message_attachments"."height" IS NULL)
        OR ("message_attachments"."width" IS NOT NULL AND "message_attachments"."height" IS NOT NULL
          AND "message_attachments"."width" > 0 AND "message_attachments"."height" > 0)),
	CONSTRAINT "ck_message_attachments_file_path" CHECK(length("message_attachments"."file_path") BETWEEN 1 AND 512),
	CONSTRAINT "ck_message_attachments_created_at_format" CHECK("message_attachments"."created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_message_attachments_message_id` ON `message_attachments` (`message_id`);--> statement-breakpoint
CREATE TABLE `messages` (
	`id` integer PRIMARY KEY NOT NULL,
	`conversation_id` integer NOT NULL,
	`author_id` integer NOT NULL,
	`body` text,
	`sent_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`conversation_id`) REFERENCES `conversations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_messages_body" CHECK("messages"."body" IS NULL OR length("messages"."body") BETWEEN 1 AND 5000),
	CONSTRAINT "ck_messages_sent_at_format" CHECK("messages"."sent_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
	CONSTRAINT "ck_messages_deleted_at_format" CHECK("messages"."deleted_at" IS NULL OR "messages"."deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE INDEX `idx_messages_conversation_id_sent_at_id` ON `messages` (`conversation_id`,`sent_at`,`id`);