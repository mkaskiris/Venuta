ALTER TABLE "registration" ALTER COLUMN "person_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "named_tickets" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "registration" ADD COLUMN "attendee_name" text;--> statement-breakpoint
ALTER TABLE "registration" ADD COLUMN "attendee_email" text;--> statement-breakpoint
UPDATE "registration" AS r
SET "attendee_name" = coalesce(profile.name, person.name),
    "attendee_email" = lower(person.email)
FROM person LEFT JOIN profile ON profile.person_id = person.id
WHERE r.person_id = person.id;--> statement-breakpoint
CREATE UNIQUE INDEX "registration_event_id_attendee_email_active_unique" ON "registration" USING btree ("event_id","attendee_email") WHERE "registration"."status" in ('pending', 'active');--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_attendee_details" CHECK (("registration"."attendee_name" is null) = ("registration"."attendee_email" is null));--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_claimed_is_named" CHECK ("registration"."person_id" is null or "registration"."attendee_email" is not null);