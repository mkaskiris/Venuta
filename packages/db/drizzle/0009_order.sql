-- No backfill: on a database that already holds Registrations this fails; recreate it (VEN-56).
CREATE TABLE "order" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"event_id" text NOT NULL,
	"person_id" text NOT NULL,
	"total_cents" integer NOT NULL,
	"currency" varchar(3) NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_org_id_event_id_id_unique" UNIQUE("org_id","event_id","id"),
	CONSTRAINT "order_total_cents" CHECK ("order"."total_cents" >= 0),
	CONSTRAINT "order_status" CHECK ("order"."status" in ('pending', 'completed', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "registration" DROP CONSTRAINT "registration_status";--> statement-breakpoint
DROP INDEX "registration_event_id_person_id_active_unique";--> statement-breakpoint
ALTER TABLE "registration" ADD COLUMN "order_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "registration" ADD COLUMN "price_cents" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "registration" ADD COLUMN "vat_rate_bp" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "registration" ADD COLUMN "vat_amount_cents" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_org_id_event_id_event_org_id_id_fk" FOREIGN KEY ("org_id","event_id") REFERENCES "public"."event"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_person_id_idx" ON "order" USING btree ("person_id");--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_org_id_event_id_order_id_fk" FOREIGN KEY ("org_id","event_id","order_id") REFERENCES "public"."order"("org_id","event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "registration_order_id_idx" ON "registration" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "registration_event_id_person_id_active_unique" ON "registration" USING btree ("event_id","person_id") WHERE "registration"."status" in ('pending', 'active');--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_price_cents" CHECK ("registration"."price_cents" >= 0);--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_vat_rate_bp" CHECK ("registration"."vat_rate_bp" between 0 and 10000);--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_vat_amount_cents" CHECK ("registration"."vat_amount_cents" >= 0);--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_status" CHECK ("registration"."status" in ('pending', 'active', 'cancelled'));