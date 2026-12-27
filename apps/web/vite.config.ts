import { cloudflare } from '@cloudflare/vite-plugin'
import { paraglideVitePlugin } from '@inlang/paraglide-js'
import tailwindcss from '@tailwindcss/vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The Cloudflare plugin hands the Worker only .env/.dev.vars files (and bakes them into the
// build for preview) unless told to include process.env, where the app's variables live.
// Don't set CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false: it drops process.env too.
process.env.CLOUDFLARE_INCLUDE_PROCESS_ENV = 'true'

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  // E2E_PORT moves the dev server off 3000, so factory jobs can run side by side.
  server: { port: Number(process.env.E2E_PORT ?? 3000), strictPort: true },
  environments: {
    // Workers leave it undefined in bundled code, and pdfkit throws as it loads without one.
    ssr: { define: { 'import.meta.url': '"file:///worker.js"' } },
  },
  plugins: [
    devtools(),
    paraglideVitePlugin({
      project: './project.inlang',
      outdir: './src/paraglide',
      strategy: ['url', 'baseLocale'],
    }),
    // The default inspector port is probed, then bound, so two worktrees starting together collide.
    cloudflare({ viteEnvironment: { name: 'ssr' }, inspectorPort: 0 }),
    tailwindcss(),
    tanstackStart({
      // Fails the build when browser code reaches server-only packages; browser
      // code imports `@venuta/core/rules` (docs/adr/0001-layering.md).
      importProtection: {
        client: { specifiers: ['@venuta/core', /^@venuta\/(db|adapters)(\/|$)/] },
      },
    }),
    viteReact(),
  ],
})

export default config
