// Drizzle schema: every module's tables (docs/adr/0001-layering.md).
// Every tenant-owned table has an `org_id` column, and its foreign keys to other
// tenant-owned tables include it (tenant-foreign-keys.test.ts).

export * from '../event/tables.ts'
export * from '../identity/tables.ts'
export * from '../organization/tables.ts'
