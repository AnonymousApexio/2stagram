CREATE TABLE `comment_idempotency_reservations` (
	`user_id` integer NOT NULL,
	`key` text NOT NULL,
	`request_hash` text NOT NULL,
	`comment_id` integer NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `key`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`comment_id`) REFERENCES `comments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_comment_idempotency_reservations_key" CHECK(length("comment_idempotency_reservations"."key") BETWEEN 1 AND 128),
	CONSTRAINT "ck_comment_idempotency_reservations_hash" CHECK(length("comment_idempotency_reservations"."request_hash") = 64 AND "comment_idempotency_reservations"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "ck_comment_idempotency_reservations_created_at_format" CHECK("comment_idempotency_reservations"."created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
	CONSTRAINT "ck_comment_idempotency_reservations_expires_at_format" CHECK("comment_idempotency_reservations"."expires_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
	CONSTRAINT "ck_comment_idempotency_reservations_lifetime" CHECK("comment_idempotency_reservations"."expires_at" IS strftime('%Y-%m-%dT%H:%M:%fZ', "comment_idempotency_reservations"."created_at", '+1 day'))
);
--> statement-breakpoint
CREATE INDEX `idx_comment_idempotency_reservations_expires_at` ON `comment_idempotency_reservations` (`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_comment_idempotency_reservations_comment_id` ON `comment_idempotency_reservations` (`comment_id`);