-- Renames written by hand: drizzle-kit would drop and recreate the constraints, and session_speaker with its rows.
ALTER TABLE "event_speaker" RENAME TO "event_performer";--> statement-breakpoint
ALTER TABLE "event_performer" RENAME COLUMN "speaker_id" TO "performer_id";--> statement-breakpoint
ALTER TABLE "event_performer" RENAME CONSTRAINT "event_speaker_pkey" TO "event_performer_pkey";--> statement-breakpoint
ALTER TABLE "event_performer" RENAME CONSTRAINT "event_speaker_org_id_event_id_id_unique" TO "event_performer_org_id_event_id_id_unique";--> statement-breakpoint
ALTER TABLE "event_performer" RENAME CONSTRAINT "event_speaker_event_id_speaker_id_unique" TO "event_performer_event_id_performer_id_unique";--> statement-breakpoint
ALTER TABLE "event_performer" RENAME CONSTRAINT "event_speaker_org_id_organization_id_fk" TO "event_performer_org_id_organization_id_fk";--> statement-breakpoint
ALTER TABLE "event_performer" RENAME CONSTRAINT "event_speaker_org_id_event_id_event_org_id_id_fk" TO "event_performer_org_id_event_id_event_org_id_id_fk";--> statement-breakpoint
ALTER INDEX "event_speaker_org_id_speaker_id_idx" RENAME TO "event_performer_org_id_performer_id_idx";--> statement-breakpoint
ALTER TABLE "session_speaker" RENAME TO "session_performer";--> statement-breakpoint
ALTER TABLE "session_performer" RENAME COLUMN "event_speaker_id" TO "event_performer_id";--> statement-breakpoint
ALTER TABLE "session_performer" RENAME CONSTRAINT "session_speaker_session_id_event_speaker_id_pk" TO "session_performer_session_id_event_performer_id_pk";--> statement-breakpoint
ALTER TABLE "session_performer" RENAME CONSTRAINT "session_speaker_org_id_organization_id_fk" TO "session_performer_org_id_organization_id_fk";--> statement-breakpoint
ALTER TABLE "session_performer" RENAME CONSTRAINT "session_speaker_org_id_event_id_session_id_fk" TO "session_performer_org_id_event_id_session_id_fk";--> statement-breakpoint
ALTER TABLE "session_performer" RENAME CONSTRAINT "session_speaker_org_id_event_id_event_speaker_id_fk" TO "session_performer_org_id_event_id_event_performer_id_fk";--> statement-breakpoint
ALTER INDEX "session_speaker_event_speaker_id_idx" RENAME TO "session_performer_event_performer_id_idx";--> statement-breakpoint
ALTER TABLE "event_performer" ADD COLUMN "kind" text DEFAULT 'speaker' NOT NULL;--> statement-breakpoint
ALTER TABLE "event_performer" ADD CONSTRAINT "event_performer_kind" CHECK ("event_performer"."kind" in ('speaker', 'instructor', 'host', 'artist'));
