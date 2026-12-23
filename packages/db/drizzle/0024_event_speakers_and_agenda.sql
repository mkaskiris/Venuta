CREATE TABLE "agenda_session" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"event_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"day" integer NOT NULL,
	"starts_at" time NOT NULL,
	"ends_at" time NOT NULL,
	"room" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agenda_session_org_id_event_id_id_unique" UNIQUE("org_id","event_id","id"),
	CONSTRAINT "agenda_session_day" CHECK ("agenda_session"."day" between 0 and 1000),
	CONSTRAINT "agenda_session_ends_at" CHECK ("agenda_session"."ends_at" <> "agenda_session"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "event_speaker" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"event_id" text NOT NULL,
	"speaker_id" text NOT NULL,
	"name" text NOT NULL,
	"headline" text DEFAULT '' NOT NULL,
	"company" text DEFAULT '' NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"photo_key" text,
	"position" integer NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_speaker_org_id_event_id_id_unique" UNIQUE("org_id","event_id","id"),
	CONSTRAINT "event_speaker_event_id_speaker_id_unique" UNIQUE("event_id","speaker_id")
);
--> statement-breakpoint
CREATE TABLE "session_speaker" (
	"org_id" text NOT NULL,
	"event_id" text NOT NULL,
	"session_id" text NOT NULL,
	"event_speaker_id" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_speaker_session_id_event_speaker_id_pk" PRIMARY KEY("session_id","event_speaker_id")
);
--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "agenda_published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agenda_session" ADD CONSTRAINT "agenda_session_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agenda_session" ADD CONSTRAINT "agenda_session_org_id_event_id_event_org_id_id_fk" FOREIGN KEY ("org_id","event_id") REFERENCES "public"."event"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_speaker" ADD CONSTRAINT "event_speaker_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_speaker" ADD CONSTRAINT "event_speaker_org_id_event_id_event_org_id_id_fk" FOREIGN KEY ("org_id","event_id") REFERENCES "public"."event"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_speaker" ADD CONSTRAINT "session_speaker_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_speaker" ADD CONSTRAINT "session_speaker_org_id_event_id_session_id_fk" FOREIGN KEY ("org_id","event_id","session_id") REFERENCES "public"."agenda_session"("org_id","event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_speaker" ADD CONSTRAINT "session_speaker_org_id_event_id_event_speaker_id_fk" FOREIGN KEY ("org_id","event_id","event_speaker_id") REFERENCES "public"."event_speaker"("org_id","event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_speaker_org_id_speaker_id_idx" ON "event_speaker" USING btree ("org_id","speaker_id");--> statement-breakpoint
CREATE INDEX "session_speaker_event_speaker_id_idx" ON "session_speaker" USING btree ("event_speaker_id");