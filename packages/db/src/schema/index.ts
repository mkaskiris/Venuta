// Drizzle schema: every module's tables, re-exported from each module's index
// (docs/adr/0001-layering.md). Every tenant-owned table has an `org_id` column.

export * from '../event/index.ts'
export * from '../identity/index.ts'
export * from '../organization/index.ts'
