// Minimal types for the Workers runtime module used in src/start.ts
// (no @cloudflare/workers-types in this project yet).
declare module 'cloudflare:workers' {
  export function waitUntil(promise: Promise<unknown>): void
}
