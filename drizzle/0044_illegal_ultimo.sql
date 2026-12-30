CREATE TABLE "discord_follows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" varchar(32) NOT NULL,
	"channel_id" varchar(32) NOT NULL,
	"creator_id" varchar NOT NULL,
	"post_clips" boolean DEFAULT true NOT NULL,
	"post_live" boolean DEFAULT false NOT NULL,
	"stream_started_at" timestamp with time zone,
	"stream_ended_at" timestamp with time zone,
	"clips_due_at" timestamp with time zone,
	"live_started_at" timestamp with time zone,
	"live_due_at" timestamp with time zone,
	"refusals" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discord_follows_guild_creator" UNIQUE("guild_id","creator_id")
);
--> statement-breakpoint
ALTER TABLE "discord_follows" ADD CONSTRAINT "discord_follows_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "discord_follows_creator_idx" ON "discord_follows" USING btree ("creator_id");--> statement-breakpoint
CREATE INDEX "discord_follows_clips_due_idx" ON "discord_follows" USING btree ("clips_due_at");--> statement-breakpoint
CREATE INDEX "discord_follows_live_due_idx" ON "discord_follows" USING btree ("live_due_at");