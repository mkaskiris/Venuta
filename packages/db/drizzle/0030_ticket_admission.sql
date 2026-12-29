CREATE TABLE "session_place" (
	"org_id" text NOT NULL,
	"event_id" text NOT NULL,
	"registration_id" text NOT NULL,
	"session_id" text NOT NULL,
	"checked_in_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_place_registration_id_session_id_pk" PRIMARY KEY("registration_id","session_id")
);
--> statement-breakpoint
CREATE TABLE "ticket_type_day" (
	"org_id" text NOT NULL,
	"event_id" text NOT NULL,
	"ticket_type_id" text NOT NULL,
	"day" integer NOT NULL,
	CONSTRAINT "ticket_type_day_ticket_type_id_day_pk" PRIMARY KEY("ticket_type_id","day"),
	CONSTRAINT "ticket_type_day_day" CHECK ("ticket_type_day"."day" between 0 and 1000)
);
--> statement-breakpoint
CREATE TABLE "ticket_type_session" (
	"org_id" text NOT NULL,
	"event_id" text NOT NULL,
	"ticket_type_id" text NOT NULL,
	"session_id" text NOT NULL,
	CONSTRAINT "ticket_type_session_ticket_type_id_session_id_pk" PRIMARY KEY("ticket_type_id","session_id")
);
--> statement-breakpoint
DROP INDEX "registration_event_id_person_id_active_unique";--> statement-breakpoint
DROP INDEX "registration_event_id_attendee_email_active_unique";--> statement-breakpoint
ALTER TABLE "agenda_session" ADD COLUMN "entry" text DEFAULT 'chosen' NOT NULL;--> statement-breakpoint
ALTER TABLE "agenda_session" ADD COLUMN "places" integer;--> statement-breakpoint
ALTER TABLE "ticket_type" ADD COLUMN "admits" text DEFAULT 'event' NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_type" ADD COLUMN "session_count" integer;--> statement-breakpoint
ALTER TABLE "ticket_type" ADD COLUMN "session_scope" text DEFAULT 'any' NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_type" ADD COLUMN "sales_start_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ticket_type" ADD COLUMN "sales_end_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "session_place" ADD CONSTRAINT "session_place_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_place" ADD CONSTRAINT "session_place_org_id_event_id_registration_id_fk" FOREIGN KEY ("org_id","event_id","registration_id") REFERENCES "public"."registration"("org_id","event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_place" ADD CONSTRAINT "session_place_org_id_event_id_session_id_fk" FOREIGN KEY ("org_id","event_id","session_id") REFERENCES "public"."agenda_session"("org_id","event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_type_day" ADD CONSTRAINT "ticket_type_day_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_type_day" ADD CONSTRAINT "ticket_type_day_org_id_event_id_ticket_type_id_fk" FOREIGN KEY ("org_id","event_id","ticket_type_id") REFERENCES "public"."ticket_type"("org_id","event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_type_session" ADD CONSTRAINT "ticket_type_session_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_type_session" ADD CONSTRAINT "ticket_type_session_org_id_event_id_ticket_type_id_fk" FOREIGN KEY ("org_id","event_id","ticket_type_id") REFERENCES "public"."ticket_type"("org_id","event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_type_session" ADD CONSTRAINT "ticket_type_session_org_id_event_id_session_id_fk" FOREIGN KEY ("org_id","event_id","session_id") REFERENCES "public"."agenda_session"("org_id","event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "session_place_session_id_idx" ON "session_place" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "ticket_type_session_session_id_idx" ON "ticket_type_session" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "registration_event_id_person_id_active_idx" ON "registration" USING btree ("event_id","person_id") WHERE "registration"."status" in ('pending', 'active');--> statement-breakpoint
CREATE INDEX "registration_event_id_attendee_email_active_idx" ON "registration" USING btree ("event_id","attendee_email") WHERE "registration"."status" in ('pending', 'active');--> statement-breakpoint
ALTER TABLE "agenda_session" ADD CONSTRAINT "agenda_session_entry" CHECK ("agenda_session"."entry" in ('chosen', 'open'));--> statement-breakpoint
ALTER TABLE "agenda_session" ADD CONSTRAINT "agenda_session_places" CHECK ("agenda_session"."places" > 0);--> statement-breakpoint
ALTER TABLE "agenda_session" ADD CONSTRAINT "agenda_session_open_without_places" CHECK ("agenda_session"."entry" <> 'open' or "agenda_session"."places" is null);--> statement-breakpoint
ALTER TABLE "ticket_type" ADD CONSTRAINT "ticket_type_admits" CHECK ("ticket_type"."admits" in ('event', 'days', 'sessions'));--> statement-breakpoint
ALTER TABLE "ticket_type" ADD CONSTRAINT "ticket_type_session_count" CHECK (("ticket_type"."admits" = 'sessions') = ("ticket_type"."session_count" is not null)
        and "ticket_type"."session_count" between 1 and 20);--> statement-breakpoint
ALTER TABLE "ticket_type" ADD CONSTRAINT "ticket_type_session_scope" CHECK ("ticket_type"."session_scope" in ('any', 'listed'));--> statement-breakpoint
ALTER TABLE "ticket_type" ADD CONSTRAINT "ticket_type_sales_end_after_start" CHECK ("ticket_type"."sales_end_at" > "ticket_type"."sales_start_at");