CREATE TABLE `comment_reactions` (
	`user_id` integer NOT NULL,
	`comment_id` integer NOT NULL,
	`reaction_type` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `comment_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`comment_id`) REFERENCES `comments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_comment_reactions_reaction_type" CHECK("comment_reactions"."reaction_type" IN ('like', 'dislike')),
	CONSTRAINT "ck_comment_reactions_created_at_format" CHECK("comment_reactions"."created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE INDEX `idx_comment_reactions_comment_id` ON `comment_reactions` (`comment_id`);--> statement-breakpoint
CREATE TABLE `comments` (
	`id` integer PRIMARY KEY NOT NULL,
	`post_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`parent_comment_id` integer,
	`body` text,
	`created_at` text NOT NULL,
	`updated_at` text,
	`deleted_at` text,
	`deleted_by_id` integer,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_comment_id`) REFERENCES `comments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`deleted_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_comments_body" CHECK("comments"."body" IS NULL OR length("comments"."body") BETWEEN 1 AND 2200),
	CONSTRAINT "ck_comments_parent_comment_id" CHECK("comments"."parent_comment_id" IS NULL OR "comments"."parent_comment_id" <> "comments"."id"),
	CONSTRAINT "ck_comments_deleted_by" CHECK(("comments"."deleted_at" IS NULL) = ("comments"."deleted_by_id" IS NULL)),
	CONSTRAINT "ck_comments_created_at_format" CHECK("comments"."created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
	CONSTRAINT "ck_comments_updated_at_format" CHECK("comments"."updated_at" IS NULL OR "comments"."updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
	CONSTRAINT "ck_comments_deleted_at_format" CHECK("comments"."deleted_at" IS NULL OR "comments"."deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE INDEX `idx_comments_post_id_created_at` ON `comments` (`post_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_comments_user_id` ON `comments` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_comments_parent_comment_id` ON `comments` (`parent_comment_id`);--> statement-breakpoint
CREATE TABLE `hashtag_trends` (
	`hashtag_id` integer NOT NULL,
	`period` text NOT NULL,
	`post_count` integer NOT NULL,
	`computed_at` text NOT NULL,
	PRIMARY KEY(`hashtag_id`, `period`),
	FOREIGN KEY (`hashtag_id`) REFERENCES `hashtags`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_hashtag_trends_period" CHECK("hashtag_trends"."period" IN ('7d')),
	CONSTRAINT "ck_hashtag_trends_post_count" CHECK("hashtag_trends"."post_count" >= 0),
	CONSTRAINT "ck_hashtag_trends_computed_at_format" CHECK("hashtag_trends"."computed_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE TABLE `hashtags` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "ck_hashtags_name" CHECK("hashtags"."name" = lower("hashtags"."name") AND length("hashtags"."name") BETWEEN 1 AND 100),
	CONSTRAINT "ck_hashtags_created_at_format" CHECK("hashtags"."created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_hashtags_name` ON `hashtags` (`name`);--> statement-breakpoint
CREATE TABLE `media` (
	`id` integer PRIMARY KEY NOT NULL,
	`post_id` integer NOT NULL,
	`media_type` text NOT NULL,
	`file_format` text NOT NULL,
	`sanitized_path` text NOT NULL,
	`display_path` text NOT NULL,
	`transform_params` text,
	`size_bytes` integer NOT NULL,
	`width` integer,
	`height` integer,
	`duration_seconds` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_media_media_type" CHECK("media"."media_type" IN ('photo', 'video')),
	CONSTRAINT "ck_media_file_format" CHECK("media"."file_format" IN ('jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4')),
	CONSTRAINT "ck_media_type_format" CHECK(("media"."media_type" = 'photo' AND "media"."file_format" IN ('jpg', 'jpeg', 'png', 'webp', 'gif'))
        OR ("media"."media_type" = 'video' AND "media"."file_format" IN ('mp4'))),
	CONSTRAINT "ck_media_size_bytes" CHECK("media"."size_bytes" BETWEEN 1 AND 26214400),
	CONSTRAINT "ck_media_duration_seconds" CHECK("media"."duration_seconds" IS NULL
        OR ("media"."media_type" = 'video' AND "media"."duration_seconds" > 0)),
	CONSTRAINT "ck_media_dimensions" CHECK(("media"."width" IS NULL AND "media"."height" IS NULL)
        OR ("media"."width" IS NOT NULL AND "media"."height" IS NOT NULL
          AND "media"."width" > 0 AND "media"."height" > 0)),
	CONSTRAINT "ck_media_sanitized_path" CHECK(length("media"."sanitized_path") BETWEEN 1 AND 512),
	CONSTRAINT "ck_media_display_path" CHECK(length("media"."display_path") BETWEEN 1 AND 512),
	CONSTRAINT "ck_media_transform_params" CHECK("media"."transform_params" IS NULL OR length("media"."transform_params") <= 2000),
	CONSTRAINT "ck_media_created_at_format" CHECK("media"."created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_media_post_id` ON `media` (`post_id`);--> statement-breakpoint
CREATE TABLE `media_staging` (
	`id` integer PRIMARY KEY NOT NULL,
	`file_path` text NOT NULL,
	`state` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "ck_media_staging_state" CHECK("media_staging"."state" IN ('staged', 'orphaned')),
	CONSTRAINT "ck_media_staging_file_path" CHECK(length("media_staging"."file_path") BETWEEN 1 AND 512),
	CONSTRAINT "ck_media_staging_created_at_format" CHECK("media_staging"."created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_media_staging_file_path` ON `media_staging` (`file_path`);--> statement-breakpoint
CREATE TABLE `post_hashtags` (
	`post_id` integer NOT NULL,
	`hashtag_id` integer NOT NULL,
	PRIMARY KEY(`post_id`, `hashtag_id`),
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hashtag_id`) REFERENCES `hashtags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_post_hashtags_hashtag_id` ON `post_hashtags` (`hashtag_id`);--> statement-breakpoint
CREATE TABLE `post_reactions` (
	`user_id` integer NOT NULL,
	`post_id` integer NOT NULL,
	`reaction_type` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `post_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_post_reactions_reaction_type" CHECK("post_reactions"."reaction_type" IN ('like', 'dislike')),
	CONSTRAINT "ck_post_reactions_created_at_format" CHECK("post_reactions"."created_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE INDEX `idx_post_reactions_post_id` ON `post_reactions` (`post_id`);--> statement-breakpoint
CREATE TABLE `posts` (
	`id` integer PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`caption` text,
	`source_post_id` integer,
	`root_post_id` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`published_at` text NOT NULL,
	`updated_at` text,
	`deleted_at` text,
	`deleted_by_id` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`root_post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`deleted_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ck_posts_source_post_id" CHECK("posts"."source_post_id" IS NULL OR "posts"."source_post_id" <> "posts"."id"),
	CONSTRAINT "ck_posts_root" CHECK(("posts"."source_post_id" IS NULL) = ("posts"."root_post_id" IS NULL)),
	CONSTRAINT "ck_posts_deleted_by" CHECK(("posts"."deleted_at" IS NULL) = ("posts"."deleted_by_id" IS NULL)),
	CONSTRAINT "ck_posts_caption" CHECK("posts"."caption" IS NULL OR length("posts"."caption") BETWEEN 1 AND 2200),
	CONSTRAINT "ck_posts_version" CHECK("posts"."version" > 0),
	CONSTRAINT "ck_posts_published_at_format" CHECK("posts"."published_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
	CONSTRAINT "ck_posts_updated_at_format" CHECK("posts"."updated_at" IS NULL OR "posts"."updated_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
	CONSTRAINT "ck_posts_deleted_at_format" CHECK("posts"."deleted_at" IS NULL OR "posts"."deleted_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE INDEX `idx_posts_published_at_id` ON `posts` (`published_at`,`id`) WHERE "posts"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX `idx_posts_user_id_published_at_id` ON `posts` (`user_id`,`published_at`,`id`) WHERE "posts"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX `idx_posts_root_post_id` ON `posts` (`root_post_id`);--> statement-breakpoint
CREATE INDEX `idx_posts_source_post_id` ON `posts` (`source_post_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_posts_user_id_source_post_id` ON `posts` (`user_id`,`source_post_id`) WHERE "posts"."source_post_id" IS NOT NULL AND "posts"."deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `saved_posts` (
	`user_id` integer NOT NULL,
	`post_id` integer NOT NULL,
	`saved_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `post_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_saved_posts_saved_at_format" CHECK("saved_posts"."saved_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE INDEX `idx_saved_posts_user_id_saved_at` ON `saved_posts` (`user_id`,`saved_at`);