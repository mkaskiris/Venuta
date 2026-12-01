-- No backfill: on a database that already holds Events this fails; recreate it (VEN-58).
ALTER TABLE "event" ADD COLUMN "currency" varchar(3) NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_type" ADD COLUMN "vat_rate_bp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_type" ADD COLUMN "version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_type" ADD CONSTRAINT "ticket_type_price_cents" CHECK ("ticket_type"."price_cents" >= 0);--> statement-breakpoint
ALTER TABLE "ticket_type" ADD CONSTRAINT "ticket_type_vat_rate_bp" CHECK ("ticket_type"."vat_rate_bp" between 0 and 10000);