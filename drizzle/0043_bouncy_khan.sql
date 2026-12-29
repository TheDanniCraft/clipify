ALTER TYPE "public"."entitlement" ADD VALUE 'free_gift' BEFORE 'runner_access';--> statement-breakpoint
CREATE TABLE "gift_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar NOT NULL,
	"kind" varchar NOT NULL,
	"sender_id" varchar,
	"sender_name" varchar,
	"message" varchar,
	"months" integer NOT NULL,
	"max_uses" integer DEFAULT 1 NOT NULL,
	"uses" integer DEFAULT 0 NOT NULL,
	"requires_card" boolean DEFAULT false NOT NULL,
	"theme" varchar DEFAULT 'classic' NOT NULL,
	"grant_id" uuid,
	"paid_at" timestamp with time zone,
	"creem_checkout_id" varchar,
	"creem_order_id" varchar,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gift_links_code_unique" UNIQUE("code"),
	CONSTRAINT "gift_links_creem_checkout_id_unique" UNIQUE("creem_checkout_id"),
	CONSTRAINT "gift_links_months_range" CHECK ("gift_links"."months" BETWEEN 1 AND 12),
	CONSTRAINT "gift_links_uses_valid" CHECK ("gift_links"."uses" >= 0 AND "gift_links"."max_uses" >= 0)
);
--> statement-breakpoint
CREATE TABLE "gift_openings" (
	"gift_id" uuid NOT NULL,
	"user_id" varchar NOT NULL,
	"grant_id" uuid,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	CONSTRAINT "gift_openings_gift_id_user_id_pk" PRIMARY KEY("gift_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "entitlement_grants" ADD COLUMN "gift" jsonb;--> statement-breakpoint
ALTER TABLE "gift_links" ADD CONSTRAINT "gift_links_sender_id_users_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_links" ADD CONSTRAINT "gift_links_grant_id_entitlement_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."entitlement_grants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_openings" ADD CONSTRAINT "gift_openings_gift_id_gift_links_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."gift_links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_openings" ADD CONSTRAINT "gift_openings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_openings" ADD CONSTRAINT "gift_openings_grant_id_entitlement_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."entitlement_grants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gift_links_grant_sender_unique" ON "gift_links" USING btree ("grant_id","sender_id");--> statement-breakpoint
CREATE INDEX "gift_links_sender_idx" ON "gift_links" USING btree ("sender_id","created_at");--> statement-breakpoint
CREATE INDEX "gift_links_order_idx" ON "gift_links" USING btree ("creem_order_id");--> statement-breakpoint
CREATE INDEX "gift_openings_user_idx" ON "gift_openings" USING btree ("user_id","started_at");