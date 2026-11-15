// The identity module's public API in packages/db: its tables. Its repositories
// are imported only by the identity module in core (docs/adr/0001-layering.md).
export { account, authSession, person, rateLimit, verification } from './auth.schema.ts'
export { profile } from './profile.schema.ts'
