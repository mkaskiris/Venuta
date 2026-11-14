import { defineConfig } from 'drizzle-kit'

// Migrations use the DIRECT (unpooled) connection string.
// Defaults to the local docker-compose database.
const url = process.env.DATABASE_URL ?? 'postgres://venuta:venuta@localhost:5432/venuta'

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url },
  strict: true,
})
