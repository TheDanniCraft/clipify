CREATE TABLE "autopost_automations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" varchar NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "autopost_automations_creator" UNIQUE("creator_id"),
	CONSTRAINT "autopost_automations_revision_positive" CHECK ("autopost_automations"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "autopost_connection_states" (
	"digest" varchar(64) PRIMARY KEY NOT NULL,
	"owner_id" varchar NOT NULL,
	"auth_user_id" varchar NOT NULL,
	"session_id" varchar NOT NULL,
	"provider" varchar(20) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "autopost_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" varchar NOT NULL,
	"provider" varchar(20) NOT NULL,
	"external_id" varchar(128) NOT NULL,
	"name" varchar(120) NOT NULL,
	"auth_account_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "autopost_connections_owner_account" UNIQUE("owner_id","provider","external_id"),
	CONSTRAINT "autopost_connections_provider_valid" CHECK ("autopost_connections"."provider" IN ('discord','tiktok','instagram'))
);
--> statement-breakpoint
CREATE TABLE "autopost_destinations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"automation_id" uuid NOT NULL,
	"provider" varchar(20) NOT NULL,
	"mode" varchar(20) DEFAULT 'approve' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"connection_id" uuid,
	"runner_connection_id" uuid,
	"target" varchar(64),
	"target_name" varchar(120),
	"privacy" varchar(20) DEFAULT 'public' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "autopost_destinations_provider" UNIQUE("automation_id","provider"),
	CONSTRAINT "autopost_destinations_provider_valid" CHECK ("autopost_destinations"."provider" IN ('discord','youtube','tiktok','instagram')),
	CONSTRAINT "autopost_destinations_mode_valid" CHECK ("autopost_destinations"."mode" IN ('automatic','approve') AND ("autopost_destinations"."provider" <> 'tiktok' OR "autopost_destinations"."mode" = 'approve')),
	CONSTRAINT "autopost_destinations_privacy_valid" CHECK ("autopost_destinations"."privacy" IN ('public','unlisted','private')),
	CONSTRAINT "autopost_destinations_account" CHECK (("autopost_destinations"."provider" = 'youtube' AND "autopost_destinations"."runner_connection_id" IS NOT NULL AND "autopost_destinations"."connection_id" IS NULL) OR ("autopost_destinations"."provider" <> 'youtube' AND "autopost_destinations"."connection_id" IS NOT NULL AND "autopost_destinations"."runner_connection_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "autopost_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"destination_id" uuid NOT NULL,
	"creator_id" varchar NOT NULL,
	"clip_id" varchar(200) NOT NULL,
	"clip_title" varchar(255) NOT NULL,
	"clip_thumbnail_url" text,
	"clippers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rank" integer NOT NULL,
	"title" varchar(255) DEFAULT '' NOT NULL,
	"caption" text DEFAULT '' NOT NULL,
	"options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" varchar(20) NOT NULL,
	"scheduled_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claimed_by" uuid,
	"claim_expires_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"external_id" varchar(128),
	"external_url" text,
	"last_error" varchar(80),
	"posted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "autopost_posts_clip_destination" UNIQUE("destination_id","clip_id"),
	CONSTRAINT "autopost_posts_status_valid" CHECK ("autopost_posts"."status" IN ('awaiting_approval','queued','claimed','processing','posted','failed','dismissed'))
);
--> statement-breakpoint
CREATE TABLE "autopost_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"automation_id" uuid NOT NULL,
	"creator_id" varchar NOT NULL,
	"stream_started_at" timestamp with time zone NOT NULL,
	"stream_ended_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"claimed_by" uuid,
	"claim_expires_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"candidate_count" integer DEFAULT 0 NOT NULL,
	"last_error" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "autopost_runs_stream" UNIQUE("automation_id","stream_started_at"),
	CONSTRAINT "autopost_runs_status_valid" CHECK ("autopost_runs"."status" IN ('pending','claimed','done','failed'))
);
--> statement-breakpoint
ALTER TABLE "autopost_automations" ADD CONSTRAINT "autopost_automations_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autopost_connection_states" ADD CONSTRAINT "autopost_connection_states_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autopost_connections" ADD CONSTRAINT "autopost_connections_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autopost_connections" ADD CONSTRAINT "autopost_connections_auth_account_id_account_id_fk" FOREIGN KEY ("auth_account_id") REFERENCES "auth"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autopost_destinations" ADD CONSTRAINT "autopost_destinations_automation_id_autopost_automations_id_fk" FOREIGN KEY ("automation_id") REFERENCES "public"."autopost_automations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autopost_destinations" ADD CONSTRAINT "autopost_destinations_connection_id_autopost_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."autopost_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autopost_destinations" ADD CONSTRAINT "autopost_destinations_runner_connection_id_runner_provider_connections_id_fk" FOREIGN KEY ("runner_connection_id") REFERENCES "public"."runner_provider_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autopost_posts" ADD CONSTRAINT "autopost_posts_run_id_autopost_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."autopost_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autopost_posts" ADD CONSTRAINT "autopost_posts_destination_id_autopost_destinations_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."autopost_destinations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autopost_posts" ADD CONSTRAINT "autopost_posts_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autopost_runs" ADD CONSTRAINT "autopost_runs_automation_id_autopost_automations_id_fk" FOREIGN KEY ("automation_id") REFERENCES "public"."autopost_automations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autopost_runs" ADD CONSTRAINT "autopost_runs_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "autopost_posts_due_idx" ON "autopost_posts" USING btree ("status","scheduled_at");--> statement-breakpoint
CREATE INDEX "autopost_posts_run_idx" ON "autopost_posts" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "autopost_posts_creator_idx" ON "autopost_posts" USING btree ("creator_id","created_at");--> statement-breakpoint
CREATE INDEX "autopost_runs_due_idx" ON "autopost_runs" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "autopost_runs_creator_idx" ON "autopost_runs" USING btree ("creator_id","stream_ended_at");