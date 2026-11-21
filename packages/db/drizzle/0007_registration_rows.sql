ALTER TABLE "registration" DROP CONSTRAINT "registration_event_id_person_id_unique";--> statement-breakpoint
ALTER TABLE "registration" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "registration" ADD COLUMN "cancelled_by" text;--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_cancelled_by_person_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."person"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "registration_event_id_person_id_active_unique" ON "registration" USING btree ("event_id","person_id") WHERE "registration"."status" = 'active';--> statement-breakpoint
CREATE INDEX "registration_event_id_created_at_idx" ON "registration" USING btree ("event_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
-- Until now only attendees cancelled, each their own Registration.
UPDATE "registration" SET "cancelled_at" = "updated_at", "cancelled_by" = "person_id" WHERE "status" = 'cancelled';--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_cancelled_at" CHECK (("registration"."status" = 'cancelled') = ("registration"."cancelled_at" is not null));