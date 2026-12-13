ALTER TABLE "event" ADD COLUMN "category" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_type" ADD COLUMN "description" text DEFAULT '' NOT NULL;