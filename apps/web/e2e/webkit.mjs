// Runs specs in WebKit, Safari's engine: node e2e/webkit.mjs [playwright test arguments]
// Playwright's WebKit needs Ubuntu's libraries, so only the browser runs in its Docker image (CI's
// e2e job uses the same one). The app and the specs run here, as for Chromium.
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { connect } from 'node:net'
import { fileURLToPath } from 'node:url'

const { version } = createRequire(import.meta.url)('@playwright/test/package.json')
const root = fileURLToPath(new URL('../../..', import.meta.url))
const port = Number(process.env.E2E_PORT ?? 3000) + 3
const name = `venuta-webkit-${port}`

const docker = spawnSync(
  'docker',
  // biome-ignore format: one option per line reads best
  [
    'run', '--rm', '--detach', '--init', '--ipc=host', '--network=host', `--name=${name}`,
    `--volume=${root}node_modules:/venuta/node_modules:ro`,
    `mcr.microsoft.com/playwright:v${version}-noble`,
    'node', `/venuta/node_modules/.pnpm/@playwright+test@${version}/node_modules/@playwright/test/cli.js`,
    'run-server', '--host=127.0.0.1', `--port=${port}`,
  ],
  { stdio: ['ignore', 'ignore', 'inherit'] },
)
if (docker.status !== 0) process.exit(1)
const stop = () => spawnSync('docker', ['rm', '--force', name], { stdio: 'ignore' })
process.on('exit', stop)
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1))

const isUp = () =>
  new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1')
    socket.once('connect', () => resolve(true)).once('error', () => resolve(false))
    socket.once('connect', () => socket.destroy())
  })
const giveUpAt = Date.now() + 30_000
while (!(await isUp())) {
  if (Date.now() > giveUpAt) {
    console.error(`WebKit didn't start: docker logs ${name}`)
    process.exit(1)
  }
  await new Promise((resolve) => setTimeout(resolve, 200))
}

const run = spawn('playwright', ['test', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, E2E_WEBKIT_SERVER: `ws://127.0.0.1:${port}/` },
})
run.on('exit', (code) => process.exit(code ?? 1))
