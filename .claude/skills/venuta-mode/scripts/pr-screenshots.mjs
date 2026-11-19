#!/usr/bin/env node
// Records a Playwright spec and publishes a GIF and screenshots per test for a PR body.
// Usage: node .claude/skills/venuta-mode/scripts/pr-screenshots.mjs <spec> <slug> [--dry-run]
// <spec>: Playwright spec path from the repo root; it saves JPEG screenshots into process.env.SHOTS.
// Publishes to <slug>/ on the orphan branch `pr-assets` via a temporary worktree and a plain
// push. Leaves the current branch alone. --dry-run records and prints the block, publishes nothing.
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
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const args = process.argv.slice(2)
const dry = args.includes('--dry-run')
const [spec, slug] = args.filter((a) => !a.startsWith('--'))
if (!spec || !slug) {
  console.error('usage: pr-screenshots.mjs <spec> <slug> [--dry-run]')
  process.exit(2)
}
if (!/^[a-z0-9][a-z0-9._-]*$/.test(slug)) {
  console.error('slug: lowercase letters, digits, ".", "_" and "-" only')
  process.exit(2)
}

const run = (cmd, a, opts = {}) =>
  execFileSync(cmd, a, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    shell: process.platform === 'win32' && cmd === 'pnpm',
    ...opts,
  })
const git = (a, opts) => run('git', a, opts).trim()

const root = git(['rev-parse', '--show-toplevel'])
const specPath = resolve(root, spec)
if (!existsSync(specPath)) {
  console.error(`spec not found: ${spec}`)
  process.exit(2)
}
const appDir = resolve(root, 'apps/web')
const work = mkdtempSync(join(tmpdir(), 'pr-shots-'))
const shots = join(work, 'shots')
const results = join(work, 'results')
mkdirSync(shots)

// Temporary Playwright config next to the app's own, so it resolves the app's dependencies.
const cfgPath = join(appDir, `.pr-shots.${process.pid}.config.mjs`)
writeFileSync(
  cfgPath,
  `import { defineConfig, devices } from '@playwright/test'
export default defineConfig({
  testDir: ${JSON.stringify(dirname(specPath))},
  testMatch: ${JSON.stringify(basename(specPath))},
  outputDir: ${JSON.stringify(results)},
  reporter: [['list'], ['json', { outputFile: ${JSON.stringify(join(work, 'report.json'))} }]],
  workers: 1,
  use: { baseURL: 'http://localhost:3000', viewport: { width: 1280, height: 800 }, video: { mode: 'on', size: { width: 1280, height: 800 } } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } }],
  webServer: { command: 'pnpm dev', url: 'http://localhost:3000', reuseExistingServer: true, timeout: 120_000 },
})
`,
)

try {
  // Relative to cwd: on Windows the shell would split an absolute path at a space.
  const t = spawnSync('pnpm', ['exec', 'playwright', 'test', '-c', basename(cfgPath)], {
    cwd: appDir,
    // Playwright's report goes to stderr: stdout carries only the Markdown for the PR body.
    stdio: ['inherit', process.stderr, 'inherit'],
    shell: process.platform === 'win32',
    env: { ...process.env, SHOTS: shots },
  })
  if (t.status !== 0) {
    console.error('spec failed; nothing published')
    process.exitCode = 1
  }
} finally {
  rmSync(cfgPath, { force: true })
}
// After the finally: process.exit inside the try would skip the cleanup.
if (process.exitCode) process.exit()

const out = join(work, 'out')
mkdirSync(out)

// Each test, in spec order, with its video. The slug matches the screenshot prefix
// from apps/web/e2e/shots.ts, so a test's GIF and screenshots share a name.
const slugOf = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
const tests = []
const collect = (suite) => {
  for (const s of suite.specs ?? []) {
    const video = s.tests
      .flatMap((t) => t.results.at(-1)?.attachments ?? [])
      .find((a) => a.name === 'video')?.path
    tests.push({ slug: slugOf(s.title), video })
  }
  for (const child of suite.suites ?? []) collect(child)
}
for (const suite of JSON.parse(readFileSync(join(work, 'report.json'), 'utf8')).suites)
  collect(suite)

const stills = []
const allStills = readdirSync(shots).filter((f) => f.endsWith('.jpg'))
for (const { slug } of tests) {
  for (const f of allStills.filter((f) => f.startsWith(`${slug}-`)).sort()) {
    copyFileSync(join(shots, f), join(out, f))
    stills.push(f)
  }
}

const gifs = []
const videos = tests.filter((t) => t.video && existsSync(t.video))
if (videos.length) {
  // npx puts the fetched package's node_modules/.bin on PATH; require it from there.
  const locate =
    "const p=require('path'),d=process.env.PATH.split(p.delimiter).find(x=>require('fs').existsSync(p.join(x,'..','ffmpeg-static')));console.log(require(p.join(d,'..','ffmpeg-static')))"
  const ffmpeg = run('npx', ['-y', '-p', 'ffmpeg-static', 'node', '-e', JSON.stringify(locate)], {
    shell: process.platform === 'win32',
  }).trim()
  for (const { slug, video } of videos) {
    const gif = `${slug}.gif`
    const r = spawnSync(
      ffmpeg,
      [
        '-y',
        '-i',
        video,
        '-filter_complex',
        'fps=8,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse',
        join(out, gif),
      ],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    )
    if (r.status === 0) gifs.push(gif)
    else console.error(`ffmpeg failed on ${video}; continuing without its GIF`)
  }
}
const files = [...gifs, ...stills]
if (!files.length) {
  console.error('no screenshots or video produced; nothing to publish')
  process.exit(1)
}

const remoteUrl = git(['remote', 'get-url', 'origin'])
const m = remoteUrl.match(/github\.com[:/]([^/]+)\/(.+?)(?:\.git)?$/)
if (!m) {
  console.error(`origin is not a GitHub remote: ${remoteUrl}`)
  process.exit(1)
}
const [, owner, repo] = m

if (dry) {
  console.error(
    `dry run: would publish ${files.length} file(s) from ${out} to ${slug}/ on pr-assets`,
  )
} else {
  const wt = join(work, 'wt')
  const inWt = (a) => git(['-C', wt, ...a])
  const exists = git(['ls-remote', '--heads', 'origin', 'pr-assets']) !== ''
  try {
    if (exists) {
      // A named ref, not FETCH_HEAD: a background `git fetch` (e.g. the IDE's) can
      // overwrite FETCH_HEAD in between and publish the current branch instead.
      git(['fetch', 'origin', '+pr-assets:refs/remotes/origin/pr-assets'])
      git(['worktree', 'add', '--detach', wt, 'refs/remotes/origin/pr-assets'])
    } else {
      git(['worktree', 'add', '--detach', wt])
      inWt(['switch', '--orphan', 'pr-assets'])
    }
    const dest = join(wt, slug)
    rmSync(dest, { recursive: true, force: true })
    mkdirSync(dest, { recursive: true })
    for (const f of files) copyFileSync(join(out, f), join(dest, f))
    inWt(['add', '--', slug])
    inWt(['commit', '-m', `docs: screenshots for ${slug}`])
    inWt(['push', 'origin', 'HEAD:refs/heads/pr-assets'])
  } finally {
    try {
      git(['worktree', 'remove', '--force', wt])
    } catch {}
  }
}

const base = `https://github.com/${owner}/${repo}/blob/pr-assets/${slug}`
const image = (f) => `![${f.replace(/\.(jpg|gif)$/, '')}](${base}/${f}?raw=true)`
const list = (fs) => fs.map(image).join('\n\n')
const blocks = []
if (gifs.length) blocks.push(`## Video\n\n${list(gifs)}\n`)
// Still frames repeat the GIFs, so they stay folded until a reviewer wants one.
if (stills.length) {
  blocks.push(
    `## Screenshots\n\n<details>\n<summary>${stills.length} screenshots</summary>\n\n${list(stills)}\n\n</details>\n`,
  )
}
console.log(blocks.join('\n'))
if (dry) console.error(`dry run: files kept in ${out}`)
else rmSync(work, { recursive: true, force: true })
