CREATE TABLE "discord_approval_notices" (
	"run_id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discord_muted_people" (
	"auth_user_id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "discord_approval_notices" ADD CONSTRAINT "discord_approval_notices_run_id_autopost_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."autopost_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discord_muted_people" ADD CONSTRAINT "discord_muted_people_auth_user_id_user_id_fk" FOREIGN KEY ("auth_user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;