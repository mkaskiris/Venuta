import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { test } from 'node:test'

const SCRIPT = join(import.meta.dirname, 'pr-evidence.mjs')

// Stands in for the Playwright run: a motion test that takes the "large" step twice.
const RECORDER = `#!/bin/sh
cd "$SHOTS"
echo first > t-01-large.jpg
echo only > t-02-stamp.jpg
echo second > t-03-large.jpg
echo video > ../v.webm
cat > ../report.json <<JSON
{"suites":[{"specs":[{"title":"t","ok":true,"tags":["motion"],"tests":[{"results":[
  {"attachments":[{"name":"video","path":"$(dirname "$SHOTS")/v.webm"}]}]}]}]}]}
JSON
`
// Like the real one, runs the command without a shell, with the package's .bin on PATH.
const NPX = `#!/bin/sh
shift 3
PATH="$(dirname "$0")/node_modules/.bin:$PATH" exec "$@"
`
const FFMPEG = `#!/bin/sh
for file; do :; done
echo gif > "$file"
`

function dryRun(t, fakes) {
  const root = mkdtempSync(join(tmpdir(), 'pr-evidence-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const files = {
    'apps/web/e2e/a.spec.ts': '',
    'scripts/with-env.sh': RECORDER,
    'node_modules/.bin/ffmpeg': '',
    'node_modules/ffmpeg-static/index.js': `module.exports = ${JSON.stringify(join(root, 'ffmpeg'))}`,
    npx: NPX,
    ffmpeg: FFMPEG,
    ...fakes,
  }
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text, { mode: 0o755 })
  }
  // A Git hook exports GIT_DIR, which would point these commands at the real repo.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))
  execFileSync('git', ['init', '-q'], { cwd: root, env })
  const run = spawnSync(
    process.execPath,
    [SCRIPT, 'apps/web/e2e/a.spec.ts', 'slug', '--no-before', '--dry-run'],
    {
      cwd: root,
      encoding: 'utf8',
      env: { ...env, TMPDIR: root, PATH: `${root}${delimiter}${env.PATH}` },
    },
  )
  assert.equal(run.status, 0, run.stderr)
  return run
}

const skip = process.platform === 'win32' && 'the fakes are shell scripts'

test('a motion test gets its GIF, and a repeated step keeps every still in order', {
  skip,
}, (t) => {
  const { stdout } = dryRun(t)
  const gif = stdout.match(/!\[t\]\((.+\.gif)\)/)?.[1]
  assert.ok(gif && existsSync(gif), stdout)
  const rows = [...stdout.matchAll(/^\| (.+?) \| !\[.*?\]\((.+?)\) \|$/gm)]
  assert.deepEqual(
    rows.map(([, step, file]) => [step, readFileSync(file, 'utf8').trim()]),
    [
      ['large 1', 'first'],
      ['stamp', 'only'],
      ['large 2', 'second'],
    ],
  )
})

const broken = {
  "can't be found": { npx: '#!/bin/sh\nexit 1\n' },
  'prints no path': { npx: '#!/bin/sh\n' },
  fails: { ffmpeg: '#!/bin/sh\nexit 1\n' },
}
for (const [name, fakes] of Object.entries(broken)) {
  test(`a converter that ${name} is reported, and the stills and video stay`, { skip }, (t) => {
    const { stdout, stderr } = dryRun(t, fakes)
    assert.match(stderr, /without its GIF/)
    assert.doesNotMatch(stdout, /\.gif/)
    assert.match(stdout, /\[Full video\]\(.+\.webm\)/)
    assert.equal(stdout.match(/--after\.jpg/g)?.length, 3)
  })
}
