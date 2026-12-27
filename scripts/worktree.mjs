#!/usr/bin/env node
// Gives a checkout its own database on the shared Docker Postgres.
// setup, safe to rerun, and drop are for linked worktrees; reset works in any checkout.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

const localHosts = new Set(['localhost', '127.0.0.1', '[::1]'])

// Short enough for the `_before` pr-evidence.mjs adds; the port is below the ones outgoing connections use.
export function worktreeOwn(root) {
  const hash = createHash('sha256').update(root).digest('hex').slice(0, 8)
  const folder = basename(root)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
  return {
    database: `venuta_${folder.slice(0, 38)}_${hash}`,
    port: 20_000 + (Number.parseInt(hash, 16) % 10_000),
  }
}

export function worktreeEnv(mainEnv, { database, port }) {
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

/** Guards every drop. A query is refused because `pg` lets `?host=` override the address. */
export function localDatabase(url, expected) {
  const { hostname, pathname, search } = new URL(url)
  if (!localHosts.has(hostname) || search) {
    throw new Error('DATABASE_URL must be a plain address of a server on this machine')
  }
  const name = decodeURIComponent(pathname.slice(1))
  if (!/^\w+$/.test(name) || name === 'postgres') throw new Error(`won't touch database "${name}"`)
  if (expected && name !== expected) {
    throw new Error(`.env.local names "${name}", not this worktree's own database "${expected}"`)
  }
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
  const own = root === mainRoot ? null : worktreeOwn(root)
  if (action !== 'reset' && !own) {
    throw new Error(`${action} is for a linked worktree, not the main checkout`)
  }

  if (action === 'setup') {
    run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'])
    // Vitest imports the compiled messages but doesn't compile them.
    const compile = ['paraglide-js', 'compile', '--project', './project.inlang']
    run('pnpm', ['--filter', '@venuta/web', 'exec', ...compile, '--outdir', './src/paraglide'])
    if (!existsSync(envFile)) {
      const mainEnv = readFileSync(join(mainRoot, '.env.local'), 'utf8')
      writeFileSync(envFile, worktreeEnv(mainEnv, own), { mode: 0o600 })
    }
  }

  const url = parseEnv(readFileSync(envFile, 'utf8')).DATABASE_URL
  const database = localDatabase(url, own?.database)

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

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2]).catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
