CREATE TABLE "registration_answer" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"event_id" text NOT NULL,
	"registration_id" text NOT NULL,
	"question_id" text NOT NULL,
	"choice_id" text,
	"text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "registration_answer_registration_question_choice_unique" UNIQUE NULLS NOT DISTINCT("registration_id","question_id","choice_id"),
	CONSTRAINT "registration_answer_choice_or_text" CHECK (num_nonnulls("registration_answer"."choice_id", "registration_answer"."text") = 1 and "registration_answer"."text" is distinct from '')
);
--> statement-breakpoint
CREATE TABLE "registration_question" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"event_id" text NOT NULL,
	"label" text NOT NULL,
	"type" text NOT NULL,
	"preset" text,
	"required_since" timestamp with time zone,
	"position" integer NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "registration_question_org_id_event_id_id_unique" UNIQUE("org_id","event_id","id"),
	CONSTRAINT "registration_question_event_id_preset_unique" UNIQUE("event_id","preset"),
	CONSTRAINT "registration_question_type" CHECK ("registration_question"."type" in ('short_text', 'pick_one', 'pick_several')),
	CONSTRAINT "registration_question_preset" CHECK ("registration_question"."preset" in ('company', 'job_title', 'dietary', 'accessibility'))
);
--> statement-breakpoint
CREATE TABLE "registration_question_choice" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"event_id" text NOT NULL,
	"question_id" text NOT NULL,
	"label" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "registration_question_choice_org_event_question_id_unique" UNIQUE("org_id","event_id","question_id","id")
);
--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "details_close_days_before" integer;--> statement-breakpoint
ALTER TABLE "registration" ADD CONSTRAINT "registration_org_id_event_id_id_unique" UNIQUE("org_id","event_id","id");--> statement-breakpoint
ALTER TABLE "registration_answer" ADD CONSTRAINT "registration_answer_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registration_answer" ADD CONSTRAINT "registration_answer_org_id_event_id_registration_id_fk" FOREIGN KEY ("org_id","event_id","registration_id") REFERENCES "public"."registration"("org_id","event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registration_answer" ADD CONSTRAINT "registration_answer_org_id_event_id_question_id_fk" FOREIGN KEY ("org_id","event_id","question_id") REFERENCES "public"."registration_question"("org_id","event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registration_answer" ADD CONSTRAINT "registration_answer_org_id_event_id_question_id_choice_id_fk" FOREIGN KEY ("org_id","event_id","question_id","choice_id") REFERENCES "public"."registration_question_choice"("org_id","event_id","question_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registration_question" ADD CONSTRAINT "registration_question_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registration_question" ADD CONSTRAINT "registration_question_org_id_event_id_event_org_id_id_fk" FOREIGN KEY ("org_id","event_id") REFERENCES "public"."event"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registration_question_choice" ADD CONSTRAINT "registration_question_choice_org_id_organization_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registration_question_choice" ADD CONSTRAINT "registration_question_choice_org_id_event_id_question_id_fk" FOREIGN KEY ("org_id","event_id","question_id") REFERENCES "public"."registration_question"("org_id","event_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "registration_answer_question_id_choice_id_idx" ON "registration_answer" USING btree ("question_id","choice_id");--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_details_close_days_before" CHECK ("event"."details_close_days_before" between 1 and 90);