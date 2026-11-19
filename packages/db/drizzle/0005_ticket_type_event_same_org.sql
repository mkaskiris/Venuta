ALTER TABLE "event" ADD CONSTRAINT "event_org_id_id_unique" UNIQUE("org_id","id");--> statement-breakpoint
ALTER TABLE "ticket_type" DROP CONSTRAINT "ticket_type_event_id_event_id_fk";
--> statement-breakpoint
ALTER TABLE "ticket_type" ADD CONSTRAINT "ticket_type_org_id_event_id_event_org_id_id_fk" FOREIGN KEY ("org_id","event_id") REFERENCES "public"."event"("org_id","id") ON DELETE cascade ON UPDATE no action;
