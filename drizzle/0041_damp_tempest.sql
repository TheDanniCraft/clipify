CREATE TYPE "public"."billing_migration_phase" AS ENUM('closed', 'open', 'cutoff_scheduled', 'cutoff_done');--> statement-breakpoint
CREATE TYPE "public"."billing_migration_state" AS ENUM('checkout_created', 'checkout_completed', 'creem_active', 'stripe_cancel_scheduled', 'complete', 'failed', 'abandoned', 'stripe_ended_unmigrated');--> statement-breakpoint
CREATE TYPE "public"."billing_migration_stripe_action" AS ENUM('cancel_at_period_end', 'cancel_now', 'none');--> statement-breakpoint
CREATE TYPE "public"."billing_migration_tier" AS ENUM('legacy_bonus', 'new_price', 'past_due_bonus');--> statement-breakpoint
CREATE TYPE "public"."billing_provider" AS ENUM('stripe', 'creem');--> statement-breakpoint
CREATE TABLE "billing_migration_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"phase" "billing_migration_phase" DEFAULT 'closed' NOT NULL,
	"opens_at" timestamp with time zone,
	"cutoff_at" timestamp with time zone,
	"bonus_days_monthly" integer DEFAULT 30 NOT NULL,
	"bonus_days_yearly" integer DEFAULT 30 NOT NULL,
	"reminder_offsets_days" jsonb DEFAULT '[30,14,7,3,1]'::jsonb NOT NULL,
	"late_migration_allowed" boolean DEFAULT true NOT NULL,
	"creem_rollout_percent" integer DEFAULT 0 NOT NULL,
	"creem_allowlist_user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cutoff_started_at" timestamp with time zone,
	"cutoff_completed_at" timestamp with time zone,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_migration_settings_singleton" CHECK ("billing_migration_settings"."id" = 1),
	CONSTRAINT "billing_migration_settings_bonus_range" CHECK ("billing_migration_settings"."bonus_days_monthly" BETWEEN 0 AND 120 AND "billing_migration_settings"."bonus_days_yearly" BETWEEN 0 AND 120),
	CONSTRAINT "billing_migration_settings_rollout_range" CHECK ("billing_migration_settings"."creem_rollout_percent" BETWEEN 0 AND 100),
	CONSTRAINT "billing_migration_settings_reminders_array" CHECK (jsonb_typeof("billing_migration_settings"."reminder_offsets_days") = 'array'),
	CONSTRAINT "billing_migration_settings_allowlist_array" CHECK (jsonb_typeof("billing_migration_settings"."creem_allowlist_user_ids") = 'array')
);
--> statement-breakpoint
CREATE TABLE "billing_migrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" varchar NOT NULL,
	"state" "billing_migration_state" DEFAULT 'checkout_created' NOT NULL,
	"tier" "billing_migration_tier" NOT NULL,
	"legacy_price" boolean NOT NULL,
	"stripe_action" "billing_migration_stripe_action" NOT NULL,
	"stripe_subscription_id" varchar NOT NULL,
	"plan_cycle" varchar(16) NOT NULL,
	"stripe_period_end_at_start" timestamp with time zone,
	"trial_days" integer NOT NULL,
	"bonus_days" integer DEFAULT 0 NOT NULL,
	"request_id" varchar(120) NOT NULL,
	"creem_product_id" varchar NOT NULL,
	"creem_checkout_id" varchar,
	"creem_checkout_url" text,
	"creem_customer_id" varchar,
	"creem_subscription_id" varchar,
	"stripe_cancel_set_at" timestamp with time zone,
	"first_charge_at" timestamp with time zone,
	"last_error" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_migrations_request_id_unique" UNIQUE("request_id"),
	CONSTRAINT "billing_migrations_creem_checkout_id_unique" UNIQUE("creem_checkout_id"),
	CONSTRAINT "billing_migrations_creem_subscription_id_unique" UNIQUE("creem_subscription_id"),
	CONSTRAINT "billing_migrations_trial_days_range" CHECK ("billing_migrations"."trial_days" BETWEEN 0 AND 400),
	CONSTRAINT "billing_migrations_bonus_days_nonnegative" CHECK ("billing_migrations"."bonus_days" >= 0)
);
--> statement-breakpoint
ALTER TABLE "billing_subscription_items" ALTER COLUMN "stripe_product_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_subscription_items" ALTER COLUMN "stripe_price_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_subscriptions" ALTER COLUMN "stripe_customer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_subscription_items" ADD COLUMN "creem_product_id" varchar;--> statement-breakpoint
ALTER TABLE "billing_subscriptions" ADD COLUMN "provider" "billing_provider" DEFAULT 'stripe' NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_subscriptions" ADD COLUMN "creem_customer_id" varchar;--> statement-breakpoint
ALTER TABLE "billing_subscriptions" ADD COLUMN "latest_creem_event_created" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_webhook_events" ADD COLUMN "provider" "billing_provider" DEFAULT 'stripe' NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_migrations" ADD CONSTRAINT "billing_migrations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "billing_migrations_user_idx" ON "billing_migrations" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "billing_migrations_state_idx" ON "billing_migrations" USING btree ("state");--> statement-breakpoint
CREATE INDEX "billing_migrations_stripe_subscription_idx" ON "billing_migrations" USING btree ("stripe_subscription_id");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_migrations_one_open_per_user" ON "billing_migrations" USING btree ("user_id") WHERE "billing_migrations"."state" IN ('checkout_created', 'checkout_completed', 'creem_active', 'stripe_cancel_scheduled');--> statement-breakpoint
CREATE INDEX "billing_subscriptions_creem_customer_idx" ON "billing_subscriptions" USING btree ("creem_customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_subscriptions_provider_id_unique" ON "billing_subscriptions" USING btree ("provider","id");--> statement-breakpoint
ALTER TABLE "billing_subscriptions" ADD CONSTRAINT "billing_subscriptions_provider_customer" CHECK (("billing_subscriptions"."provider" = 'stripe' AND "billing_subscriptions"."stripe_customer_id" IS NOT NULL) OR ("billing_subscriptions"."provider" = 'creem' AND "billing_subscriptions"."creem_customer_id" IS NOT NULL));