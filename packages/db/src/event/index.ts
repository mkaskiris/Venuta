// The event module's public API in packages/db: its tables. Its repositories
// are imported only by the event module in core (docs/adr/0001-layering.md).
export { event, ticketType } from './event.schema.ts'
