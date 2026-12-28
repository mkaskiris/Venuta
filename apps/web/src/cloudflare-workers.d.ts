// Minimal types for the parts of the Workers runtime module this app uses
// (no @cloudflare/workers-types in this project yet).
declare module 'cloudflare:workers' {
  export function waitUntil(promise: Promise<unknown>): void

  /** The bindings in wrangler.jsonc. */
  export const env: {
    IMAGES: {
      input(image: ReadableStream): {
        transform(options: { width: number }): {
          output(options: { format: 'image/jpeg'; background: string }): Promise<{
            response(): Response
          }>
        }
      }
    }
  }
}

/** On Workers, a compiled module and not its address. */
declare module '@resvg/resvg-wasm/index_bg.wasm' {
  const module: WebAssembly.Module
  export default module
}
