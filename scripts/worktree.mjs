#!/usr/bin/env node
// Gives a checkout its own database on the shared Docker Postgres.
// Usage: node scripts/worktree.mjs <setup|drop|reset>
//   setup  In a linked worktree: installs, writes .env.local with its own database and app port,
//          starts Docker and migrates. Safe to run again; it keeps an existing .env.local.
//   drop   In a linked worktree: drops its database. `setup` brings it back, empty.
//   reset  In any checkout: recreates only its own database.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

const localHosts = new Set(['localhost', '127.0.0.1', '[::1]'])

/** A database name for the worktree folder, short enough to leave room for `_before` (pr-evidence.mjs). */
export function databaseName(folder) {
  return `venuta_${folder.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`.slice(0, 55)
}

/** The main checkout's .env.local with the worktree's own database and app address. */
export function worktreeEnv(mainEnv, database, port) {
  const url = new URL(parseEnv(mainEnv).DATABASE_URL)
  url.pathname = `/${database}`
  const own = {
    DATABASE_URL: url.href,
    E2E_PORT: port,
    BETTER_AUTH_URL: `http://localhost:${port}`,
  }
  const kept = mainEnv.split(/\r?\n/).filter((line) => !(line.split('=')[0].trim() in own))
  const added = Object.entries(own).map(([name, value]) => `${name}=${value}`)
  return `${[...kept, ...added].join('\n').trim()}\n`
}

/** The database `url` names, refused unless it is on this machine: it is about to be dropped. */
export function localDatabase(url) {
  const { hostname, pathname } = new URL(url)
  if (!localHosts.has(hostname)) throw new Error(`${hostname} is not a local database server`)
  const name = decodeURIComponent(pathname.slice(1))
  if (!/^\w+$/.test(name) || name === 'postgres') throw new Error(`won't touch database "${name}"`)
  return name
}

async function main(action) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
  const root = git('rev-parse', '--show-toplevel')
  const mainRoot = dirname(git('rev-parse', '--path-format=absolute', '--git-common-dir'))
  const envFile = join(root, '.env.local')
  const run = (command, args, env) =>
    execFileSync(command, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } })

  if (!['setup', 'drop', 'reset'].includes(action)) {
    throw new Error('usage: node scripts/worktree.mjs <setup|drop|reset>')
  }
  if (action !== 'reset' && root === mainRoot) {
    throw new Error(`${action} is for a linked worktree, not the main checkout`)
  }

  if (action === 'setup') {
    run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'])
    if (!existsSync(envFile)) {
      const mainEnv = readFileSync(join(mainRoot, '.env.local'), 'utf8')
      const env = worktreeEnv(mainEnv, databaseName(basename(root)), await freePort())
      writeFileSync(envFile, env, { mode: 0o600 })
    }
  }

  const url = parseEnv(readFileSync(envFile, 'utf8')).DATABASE_URL
  const database = localDatabase(url)
  // A .env.local copied by hand still names the main checkout's database.
  if (
    action !== 'reset' &&
    url === parseEnv(readFileSync(join(mainRoot, '.env.local'), 'utf8')).DATABASE_URL
  ) {
    throw new Error(`${envFile} uses the main checkout's database; delete the file and run setup`)
  }

  run('docker', ['compose', 'up', '-d', '--wait'])
  await onServer(root, url, async (client) => {
    if (action !== 'setup') await client.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`)
    if (action === 'drop') return
    const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database])
    if (!found.rowCount) await client.query(`CREATE DATABASE "${database}"`)
  })
  if (action !== 'drop') run('pnpm', ['db:migrate'], { DATABASE_URL: url })
  console.log(`${action}: ${database}`)
}

/** Runs `work` connected to the server's `postgres` database, since a connection can't drop its own. */
async function onServer(root, url, work) {
  const pg = createRequire(join(root, 'packages/db/package.json'))('pg')
  const admin = new URL(url)
  admin.pathname = '/postgres'
  const client = new pg.Client({ connectionString: admin.href })
  await client.connect()
  try {
    await work(client)
  } finally {
    await client.end()
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2]).catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
