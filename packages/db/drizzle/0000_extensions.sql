-- Extensions required by the app. Available on Neon and in the
-- pgvector/pgvector docker image.
CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;
