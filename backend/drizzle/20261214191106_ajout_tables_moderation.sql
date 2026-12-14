CREATE TABLE `idempotency_reservations` (
	`user_id` integer NOT NULL,
	`key` text NOT NULL,
	`request_hash` text NOT NULL,
	`post_id` integer,
	`created_at` text NOT NULL,
	`heartbeat_at` text NOT NULL,
	`expires_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `key`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_idempotency_reservations_key" CHECK(length("idempotency_reservations"."key") BETWEEN 1 AND 128),
	CONSTRAINT "ck_idempotency_reservations_created_at_format" CHECK("idempotency_reservations"."created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
	CONSTRAINT "ck_idempotency_reservations_heartbeat_at_format" CHECK("idempotency_reservations"."heartbeat_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
	CONSTRAINT "ck_idempotency_reservations_expires_at_format" CHECK("idempotency_reservations"."expires_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` integer PRIMARY KEY NOT NULL,
	`recipient_id` integer NOT NULL,
	`actor_id` integer,
	`notification_type` text NOT NULL,
	`post_id` integer,
	`comment_id` integer,
	`message_id` integer,
	`report_id` integer,
	`sanction_id` integer,
	`is_read` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`recipient_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`comment_id`) REFERENCES `comments`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`report_id`) REFERENCES `reports`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`sanction_id`) REFERENCES `user_sanctions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "ck_notifications_self" CHECK("notifications"."actor_id" IS NULL OR "notifications"."actor_id" <> "notifications"."recipient_id"),
	CONSTRAINT "ck_notifications_target" CHECK(("notifications"."post_id" IS NOT NULL) + ("notifications"."comment_id" IS NOT NULL)
          + ("notifications"."message_id" IS NOT NULL) + ("notifications"."report_id" IS NOT NULL)
          + ("notifications"."sanction_id" IS NOT NULL) <= 1
        AND ("notifications"."post_id" IS NULL OR "notifications"."notification_type" IN ('like', 'reshare'))
        AND ("notifications"."comment_id" IS NULL OR "notifications"."notification_type" IN ('like', 'comment', 'reply'))
        AND ("notifications"."message_id" IS NULL OR "notifications"."notification_type" = 'message')
        AND ("notifications"."report_id" IS NULL OR "notifications"."notification_type" = 'moderation')
        AND ("notifications"."sanction_id" IS NULL OR "notifications"."notification_type" = 'moderation')),
	CONSTRAINT "ck_notifications_notification_type" CHECK("notifications"."notification_type" IN ('like', 'comment', 'reply', 'reshare', 'friend_request', 'friend_accepted', 'message', 'moderation')),
	CONSTRAINT "ck_notifications_is_read" CHECK("notifications"."is_read" IN (0, 1)),
	CONSTRAINT "ck_notifications_created_at_format" CHECK("notifications"."created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE INDEX `idx_notifications_recipient_id_is_read_created_at` ON `notifications` (`recipient_id`,`is_read`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_notifications_report_id` ON `notifications` (`report_id`);--> statement-breakpoint
CREATE INDEX `idx_notifications_recipient_id_created_at` ON `notifications` (`recipient_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `reports` (
	`id` integer PRIMARY KEY NOT NULL,
	`reporter_id` integer NOT NULL,
	`target_type` text NOT NULL,
	`post_id` integer,
	`comment_id` integer,
	`reported_user_id` integer,
	`target_snapshot` text,
	`reason` text NOT NULL,
	`details` text,
	`status` text NOT NULL,
	`moderator_id` integer,
	`reported_at` text NOT NULL,
	`resolved_at` text,
	FOREIGN KEY (`reporter_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`comment_id`) REFERENCES `comments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reported_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`moderator_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_reports_target_type" CHECK("reports"."target_type" IN ('post', 'comment', 'user')),
	CONSTRAINT "ck_reports_reason" CHECK("reports"."reason" IN ('spam', 'harassment', 'offensive_content', 'other')),
	CONSTRAINT "ck_reports_status" CHECK("reports"."status" IN ('pending', 'resolved', 'dismissed')),
	CONSTRAINT "ck_reports_target" CHECK(("reports"."post_id" IS NOT NULL) + ("reports"."comment_id" IS NOT NULL)
          + ("reports"."reported_user_id" IS NOT NULL) <= 1
        AND ("reports"."post_id" IS NULL OR "reports"."target_type" = 'post')
        AND ("reports"."comment_id" IS NULL OR "reports"."target_type" = 'comment')
        AND ("reports"."reported_user_id" IS NULL OR "reports"."target_type" = 'user')),
	CONSTRAINT "ck_reports_resolution" CHECK(("reports"."status" = 'pending' AND "reports"."resolved_at" IS NULL
          AND "reports"."moderator_id" IS NULL)
        OR ("reports"."status" IN ('resolved', 'dismissed')
          AND "reports"."resolved_at" IS NOT NULL AND "reports"."moderator_id" IS NOT NULL)),
	CONSTRAINT "ck_reports_self" CHECK("reports"."reported_user_id" IS NULL OR "reports"."reporter_id" <> "reports"."reported_user_id"),
	CONSTRAINT "ck_reports_details" CHECK("reports"."details" IS NULL OR length("reports"."details") BETWEEN 1 AND 2000),
	CONSTRAINT "ck_reports_reported_at_format" CHECK("reports"."reported_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
	CONSTRAINT "ck_reports_resolved_at_format" CHECK("reports"."resolved_at" IS NULL OR "reports"."resolved_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE INDEX `idx_reports_status_reported_at` ON `reports` (`status`,`reported_at`);--> statement-breakpoint
CREATE INDEX `idx_reports_post_id` ON `reports` (`post_id`) WHERE "reports"."post_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_reports_comment_id` ON `reports` (`comment_id`) WHERE "reports"."comment_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_reports_reported_user_id` ON `reports` (`reported_user_id`) WHERE "reports"."reported_user_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_reports_reporter_id_post_id` ON `reports` (`reporter_id`,`post_id`) WHERE "reports"."post_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_reports_reporter_id_comment_id` ON `reports` (`reporter_id`,`comment_id`) WHERE "reports"."comment_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_reports_reporter_id_reported_user_id` ON `reports` (`reporter_id`,`reported_user_id`) WHERE "reports"."reported_user_id" IS NOT NULL;