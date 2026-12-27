#!/usr/bin/env node
// Records a Playwright spec on the base ref and on the working tree, and prints PR evidence:
// a before/after table of the `shot()` stills per test, plus a GIF and a link to the full video
// for tests tagged `@motion`. Files go to the draft release `pr-evidence`; nothing is committed.
// Usage: node .claude/skills/venuta-mode/scripts/pr-evidence.mjs <spec> <slug>
//          [--grep <regex>] [--base <ref>] [--no-before] [--dry-run]
// <spec>: Playwright spec path from the repo root or apps/web/e2e. --grep: only the tests the PR changes.
// --base (default origin/main): the "before" app, run from a temporary worktree on the app port,
// against its own database `<DATABASE_URL's database>_before`, migrated from the base and dropped after.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}
const dry = flag('--dry-run')
const grep = option('--grep')
const baseRef = flag('--no-before') ? undefined : (option('--base') ?? 'origin/main')
const optionValues = new Set([grep, option('--base')])
const [spec, slug] = args.filter((a) => !a.startsWith('--') && !optionValues.has(a))
if (!spec || !slug) {
  console.error(
    'usage: pr-evidence.mjs <spec> <slug> [--grep <regex>] [--base <ref>] [--no-before] [--dry-run]',
  )
  process.exit(2)
}
if (!/^[a-z0-9][a-z0-9._-]*$/.test(slug)) {
  console.error('slug: lowercase letters, digits, ".", "_" and "-" only')
  process.exit(2)
}

const isWin = process.platform === 'win32'
const run = (cmd, a, opts = {}) =>
  execFileSync(cmd, a, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    shell: isWin && (cmd === 'pnpm' || cmd === 'npx'),
    ...opts,
  })
const git = (a, opts) => run('git', a, opts).trim()

const root = git(['rev-parse', '--show-toplevel'])
const specPath = [resolve(root, spec), resolve(root, 'apps/web/e2e', spec)].find(existsSync)
if (!specPath) {
  console.error(`spec not found: ${spec}`)
  process.exit(2)
}
const appDir = resolve(root, 'apps/web')
const withEnv = join(root, 'scripts/with-env.sh')
const hasMotion = readFileSync(specPath, 'utf8').includes('@motion')
const work = mkdtempSync(join(tmpdir(), 'pr-evidence-'))

const slugOf = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/**
 * Runs the spec from this checkout against the app served from `serverDir`.
 * Returns the stills directory and each test in spec order, or undefined when the run broke.
 */
function record(label, serverDir, reuseExistingServer, databaseUrl) {
  const dir = join(work, label)
  const shots = join(dir, 'shots')
  mkdirSync(shots, { recursive: true })
  const report = join(dir, 'report.json')
  // Next to the app's own config, which it imports for the app's URL and the variables it sets.
  // Only mise loads .env.local (E2E_PORT), so this script can't work out the URL itself.
  const cfgPath = join(appDir, `.pr-shots.${process.pid}.config.mjs`)
  writeFileSync(
    cfgPath,
    `import { defineConfig, devices } from '@playwright/test'
import app from './playwright.config.ts'
${
  // The spec's own database writes (e2e/arrange.ts) go where the app reads, and the web server
  // inherits it; mise would replace one passed in env with this checkout's.
  databaseUrl ? `process.env.DATABASE_URL = ${JSON.stringify(databaseUrl)}\n` : ''
}const viewport = { width: 1280, height: 800 }
export default defineConfig({
  testDir: ${JSON.stringify(dirname(specPath))},
  testMatch: ${JSON.stringify(basename(specPath))},
  outputDir: ${JSON.stringify(join(dir, 'results'))},
  reporter: [['list'], ['json', { outputFile: ${JSON.stringify(report)} }]],
  workers: 1,
  timeout: 120_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: app.use.baseURL,
    viewport,
${
  // Paces clicks and typing so the recording can be followed; stills need neither.
  hasMotion
    ? `    video: { mode: 'on', size: viewport },\n    launchOptions: { slowMo: 300 },\n`
    : ''
}  },
  webServer: [
    {
      command: 'pnpm dev',
      cwd: ${JSON.stringify(serverDir)},
      url: app.use.baseURL,
      reuseExistingServer: ${reuseExistingServer},
      timeout: 180_000,
    },
    // Whatever the app's own config runs beside the app, which it lists first.
    ...[app.webServer].flat().slice(1),
  ],
})
`,
  )
  try {
    const pwArgs = [withEnv, 'pnpm', 'exec', 'playwright', 'test', '-c', basename(cfgPath)]
    if (grep) pwArgs.push('--grep', grep)
    const t = spawnSync('sh', pwArgs, {
      cwd: appDir,
      // Playwright's report goes to stderr: stdout carries only the Markdown for the PR body.
      stdio: ['inherit', process.stderr, 'inherit'],
      // A base from before VEN-69 doesn't set this itself.
      env: { ...process.env, SHOTS: shots, CLOUDFLARE_INCLUDE_PROCESS_ENV: 'true' },
    })
    if (t.status !== 0) console.error(`${label}: the spec failed`)
  } finally {
    rmSync(cfgPath, { force: true })
  }
  if (!existsSync(report)) return undefined
  const tests = []
  const collect = (suite) => {
    for (const s of suite.specs ?? []) {
      const result = s.tests.at(0)?.results.at(-1)
      if (!result) continue
      tests.push({
        title: s.title,
        slug: slugOf(s.title),
        // The JSON report drops the tag's @.
        motion: (s.tags ?? []).some((t) => t.replace(/^@/, '') === 'motion'),
        passed: s.ok,
        video: result.attachments.find((a) => a.name === 'video')?.path,
      })
    }
    for (const child of suite.suites ?? []) collect(child)
  }
  for (const suite of JSON.parse(readFileSync(report, 'utf8')).suites) collect(suite)
  return { shots, tests }
}

const after = record('after', appDir, true)
if (!after?.tests.length || after.tests.some((t) => !t.passed)) {
  console.error('the spec fails on the working tree; nothing published')
  process.exit(1)
}

const stillsOf = (dir, test) =>
  readdirSync(dir)
    .filter((f) => f.startsWith(`${test.slug}-`) && f.endsWith('.jpg'))
    .sort()
// More than a reviewer will look at.
const maxStills = 12
const counts = after.tests.map((t) => ({ title: t.title, stills: stillsOf(after.shots, t).length }))
if (counts.reduce((sum, c) => sum + c.stills, 0) > maxStills) {
  console.error(
    `more than ${maxStills} screenshots; nothing published. Pick fewer tests with --grep:`,
  )
  for (const { title, stills } of counts) console.error(`  ${stills}  ${title}`)
  process.exit(1)
}

let before
if (baseRef) {
  // The base app runs from its own worktree; the spec and its helpers come from this
  // checkout, so on the base the test stops where the feature is missing. Inside this checkout,
  // so mise trusts the base's mise.toml and loads this checkout's .env.local there too.
  const wt = join(root, '.claude/tmp', `pr-evidence-base-${process.pid}`)
  if (baseRef.startsWith('origin/')) git(['fetch', 'origin', baseRef.slice('origin/'.length)])
  // The branch's database has the branch's schema, which the base app's writes may not satisfy
  // (a new NOT NULL column), so the base gets a database of its own on the same server.
  const branchDb = new URL(
    run('sh', [withEnv, 'node', '-p', 'process.env.DATABASE_URL'], { cwd: root }).trim(),
  )
  const beforeDb = new URL(branchDb)
  beforeDb.pathname = `${branchDb.pathname}_before`
  const beforeName = decodeURIComponent(beforeDb.pathname.slice(1))
  const pg = createRequire(join(root, 'packages/db/package.json'))('pg')
  const admin = async (sql) => {
    const client = new pg.Client({ connectionString: branchDb.href })
    await client.connect()
    try {
      await client.query(sql)
    } finally {
      await client.end()
    }
  }
  const dropBefore = () => admin(`DROP DATABASE IF EXISTS "${beforeName}" WITH (FORCE)`)
  git(['worktree', 'add', '--detach', wt, baseRef])
  try {
    run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], {
      cwd: wt,
      stdio: ['ignore', process.stderr, 'inherit'],
    })
    // For the base's server: a deeper .env.local wins over this checkout's in mise's shim, but
    // under `mise exec` the shim keeps the inherited one, which the generated config sets.
    writeFileSync(join(wt, '.env.local'), `DATABASE_URL=${beforeDb.href}\n`)
    await dropBefore()
    await admin(`CREATE DATABASE "${beforeName}"`)
    // In-process with the base's own migrator, not `pnpm db:migrate`, which mise may aim elsewhere.
    const baseDb = createRequire(join(wt, 'packages/db/package.json'))
    const { drizzle } = baseDb('drizzle-orm/node-postgres')
    const { migrate } = baseDb('drizzle-orm/node-postgres/migrator')
    const pool = new pg.Pool({ connectionString: beforeDb.href, max: 1 })
    try {
      await migrate(drizzle(pool), { migrationsFolder: join(wt, 'packages/db/drizzle') })
    } finally {
      await pool.end()
    }
    // Not reused: a server already on the port is not the base app.
    before = record('before', join(wt, 'apps/web'), false, beforeDb.href)
  } finally {
    // Not `git worktree remove`: on Windows it gives up on a deep node_modules.
    rmSync(wt, { recursive: true, force: true, maxRetries: 5 })
    git(['worktree', 'prune'])
    await dropBefore()
  }
  if (!before) {
    console.error('the base run did not start; nothing published')
    process.exit(1)
  }
}

const out = join(work, 'out')
mkdirSync(out)
// `<test>-<NN>-<step>.jpg`: before and after are paired by step name, not number.
// A repeated name pairs in order: the nth "large" before with the nth "large" after.
function stepsOf(dir, test) {
  const seen = new Map()
  return stillsOf(dir, test).map((file) => {
    const step = file
      .slice(test.slug.length + 1)
      .replace(/^\d+-/, '')
      .replace(/\.jpg$/, '')
    const nth = (seen.get(step) ?? 0) + 1
    seen.set(step, nth)
    return { file, step, nth }
  })
}

const sections = []
for (const test of after.tests) {
  const afterSteps = stepsOf(after.shots, test)
  const beforeSteps = before ? stepsOf(before.shots, test) : []
  const rows = afterSteps.map(({ file, step, nth }) => {
    const repeated = afterSteps.filter((s) => s.step === step).length > 1
    // "--" keeps the second "large" apart from a step named "large-2".
    const name = `${slug}--${test.slug}--${step}${repeated ? `--${nth}` : ''}`
    const row = { step: repeated ? `${step} ${nth}` : step, after: `${name}--after.jpg` }
    copyFileSync(join(after.shots, file), join(out, row.after))
    const b = beforeSteps.find((s) => s.step === step && s.nth === nth)
    if (b) {
      row.before = `${name}--before.jpg`
      copyFileSync(join(before.shots, b.file), join(out, row.before))
    }
    return row
  })
  let motion
  if (test.motion && test.video && existsSync(test.video)) {
    motion = { gif: `${slug}--${test.slug}.gif`, video: `${slug}--${test.slug}.webm` }
    copyFileSync(test.video, join(out, motion.video))
    // shots.ts records when the first step showed, so the GIF skips setup and hydration.
    const start = join(after.shots, `${test.slug}.start`)
    const skip = existsSync(start) ? Math.max(0, Number(readFileSync(start, 'utf8')) - 0.3) : 0
    if (!gif(test.video, skip, join(out, motion.gif))) motion.gif = undefined
  }
  sections.push({ test, rows, motion })
}

// The path of ffmpeg-static's binary, or '' when it can't be found.
function findFfmpeg() {
  // npx puts the fetched package's node_modules/.bin on PATH; require it from there.
  const locate =
    "const p=require('path'),d=process.env.PATH.split(p.delimiter).find(x=>require('fs').existsSync(p.join(x,'..','ffmpeg-static')));console.log(require(p.join(d,'..','ffmpeg-static')))"
  // Quoted only for the shell that runs npx on Windows; without one, Node would get a string.
  const script = isWin ? JSON.stringify(locate) : locate
  try {
    return run('npx', ['-y', '-p', 'ffmpeg-static', 'node', '-e', script]).trim()
  } catch {
    return ''
  }
}

function gif(video, skip, file) {
  gif.ffmpeg ??= findFfmpeg()
  if (!gif.ffmpeg) {
    console.error(`ffmpeg not found for ${video}; continuing without its GIF`)
    return false
  }
  const r = spawnSync(
    gif.ffmpeg,
    [
      '-y',
      '-ss',
      String(skip),
      '-i',
      video,
      '-filter_complex',
      'fps=10,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse',
      file,
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  )
  if (r.status !== 0) console.error(`ffmpeg failed on ${video}; continuing without its GIF`)
  return r.status === 0
}

const files = readdirSync(out)
if (!files.length) {
  console.error('no screenshots or video produced; nothing to publish')
  process.exit(1)
}

let urls
if (dry) {
  urls = new Map(files.map((f) => [f, join(out, f)]))
} else {
  // Drafts: the repo's releases are immutable once published, and a draft never makes a tag.
  // A release holds at most 1000 assets, and deleting one breaks the PRs that show it, so a
  // full release is left as it is and the next one, `pr-evidence-<n>`, takes new uploads.
  const drafts = run('gh', [
    'api',
    'repos/{owner}/{repo}/releases',
    '--paginate',
    '--jq',
    '.[] | select(.draft and (.tag_name | test("^pr-evidence(-[0-9]+)?$"))) | [.tag_name, (.assets | length)] | @tsv',
  ])
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [tag, count] = line.split('\t')
      return { tag, count: Number(count), n: Number(tag.split('-')[2] ?? 1) }
    })
    .sort((a, b) => a.n - b.n)
  const last = drafts.at(-1)
  let release = last?.tag
  if (!last || last.count + files.length > 1000) {
    release = last ? `pr-evidence-${last.n + 1}` : 'pr-evidence'
    run('gh', [
      'release',
      'create',
      release,
      '--draft',
      '--title',
      'PR evidence',
      '--notes',
      'Screenshots and videos for PR bodies. Never published.',
    ])
  }
  run('gh', ['release', 'upload', release, '--clobber', ...files.map((f) => join(out, f))])
  const assets = JSON.parse(run('gh', ['release', 'view', release, '--json', 'assets'])).assets
  urls = new Map(assets.map((a) => [a.name, a.url]))
}

const img = (alt, f) => (f ? `![${alt}](${urls.get(f)})` : '')
const blocks = ['## Evidence\n']
for (const { test, rows, motion } of sections) {
  if (!rows.length && !motion) continue
  // Folded per test, so a PR body with many tests stays short.
  const lines = [`<details>\n<summary>${test.title}</summary>`]
  if (motion) {
    lines.push(`\n${img(test.title, motion.gif)}\n\n[Full video](${urls.get(motion.video)})`)
  }
  if (rows.length) {
    const head = before
      ? `| Step | Before (\`${baseRef}\`) | After |\n| --- | --- | --- |`
      : '| Step | After |\n| --- | --- |'
    const body = rows.map((r) =>
      before
        ? `| ${r.step} | ${img(`before: ${r.step}`, r.before)} | ${img(`after: ${r.step}`, r.after)} |`
        : `| ${r.step} | ${img(`after: ${r.step}`, r.after)} |`,
    )
    lines.push(`\n${head}\n${body.join('\n')}`)
  }
  lines.push('\n</details>')
  blocks.push(`${lines.join('\n')}\n`)
}
console.log(blocks.join('\n'))
// The stills stay for whoever posts them to look at; the recordings are large.
for (const label of ['before', 'after']) rmSync(join(work, label), { recursive: true, force: true })
console.error(`open every image before posting: ${out}`)
