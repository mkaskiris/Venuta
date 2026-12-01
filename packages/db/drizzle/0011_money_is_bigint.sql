ALTER TABLE "order" ALTER COLUMN "total_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "registration" ALTER COLUMN "price_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "registration" ALTER COLUMN "vat_amount_cents" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "ticket_type" ALTER COLUMN "price_cents" SET DATA TYPE bigint;