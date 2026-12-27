CREATE TABLE "promo_code" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"event_id" text NOT NULL,
	"code" text NOT NULL,
	"discount_bp" integer,
	"discount_cents" bigint,
	"max_tickets" integer,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"turned_off_at" timestamp with time zone,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promo_code_event_id_code_unique" UNIQUE("event_id","code"),
	CONSTRAINT "promo_code_org_id_event_id_id_unique" UNIQUE("org_id","event_id","id"),
	CONSTRAINT "promo_code_discount_bp" CHECK ("promo_code"."discount_bp" between 1 and 10000),
	CONSTRAINT "promo_code_discount_cents" CHECK ("promo_code"."discount_cents" > 0),
	CONSTRAINT "promo_code_one_discount" CHECK (num_nonnulls("promo_code"."discount_bp", "promo_code"."discount_cents") <= 1),
	CONSTRAINT "promo_code_max_tickets" CHECK ("promo_code"."max_tickets" > 0),
	CONSTRAINT "promo_code_ends_after_start" CHECK ("promo_code"."ends_at" > "promo_code"."starts_at"),
	CONSTRAINT "promo_code_code" CHECK ("promo_code"."code" ~ '^[A-Z0-9_-]{2,40}$')
);
--> statement-breakpoint
CREATE TABLE "promo_code_ticket_type" (
	"org_id" text NOT NULL,
	"event_id" text NOT NULL,
	"promo_code_id" text NOT NULL,
	"ticket_type_id" text NOT NULL,
	CONSTRAINT "promo_code_ticket_type_promo_code_id_ticket_type_id_pk" PRIMARY KEY("promo_code_id","ticket_type_id")
);
--> statement-breakpoint
ALTER TABLE "registration" ADD COLUMN "promo_code_id" text;--> statement-breakpoint
ALTER TABLE "promo_code" ADD CONSTRAINT "promo_code_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_code" ADD CONSTRAINT "promo_code_org_id_event_id_event_org_id_id_fk" FOREIGN KEY ("org_id","event_id") REFERENCES "public"."event"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_code_ticket_type" ADD CONSTRAINT "promo_code_ticket_type_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_code_ticket_type" ADD CONSTRAINT "promo_code_ticket_type_org_id_event_id_promo_code_id_fk" FOREIGN KEY ("org_id","event_id","promo_code_id") REFERENCES "public"."promo_code"("org_id","event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_code_ticket_type" ADD CONSTRAINT "promo_code_ticket_type_org_id_event_id_ticket_type_id_fk" FOREIGN KEY ("org_id","event_id","ticket_type_id") REFERENCES "public"."ticket_type"("org_id","event_id","id") ON DELETE no action ON UPDATE no action DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_org_id_event_id_promo_code_id_fk" FOREIGN KEY ("org_id","event_id","promo_code_id") REFERENCES "public"."promo_code"("org_id","event_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "registration_promo_code_id_idx" ON "registration" USING btree ("promo_code_id") WHERE "registration"."promo_code_id" is not null;