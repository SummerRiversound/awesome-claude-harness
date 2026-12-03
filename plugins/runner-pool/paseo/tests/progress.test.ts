import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  countTestFiles, expand, includeGlobs, progressOf, pytestPct, readTail, stripAnsi, vitestFiles, vitestScope, withProgress,
} from '../server/progress'
import type { Span } from '../shared/status'

// Real output captured on this machine (paths and file names made generic): `pytest -q`, the same with --color=yes,
// vitest 4 with --reporter=default on three passing files and on a demo with a passed, a skipped and a failed file,
// the agent reporter vitest picks inside an agent session (failed files only), and the dot reporter.
const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8')
/** The log as it stood just before the line holding `marker`: a run still going. */
const upTo = (text: string, marker: string) => text.slice(0, text.lastIndexOf('\n', text.indexOf(marker)) + 1)

test('pytest: the last percentage is how far the run is', () => {
  const log = fixture('pytest-q.log')
  assert.equal(pytestPct(log), 1)
  assert.equal(pytestPct(upTo(log, 'test_budget.py')), 0.73)
  assert.equal(pytestPct(upTo(log, 'test_models.py')), null)
  assert.equal(pytestPct(stripAnsi(upTo(fixture('pytest-q-color.log'), 'test_budget.py'))), 0.73)
})

test('vitest: finished files are counted from the default reporter, and the summary line ends the run', () => {
  const log = fixture('vitest-default.log')
  assert.deepEqual(vitestFiles(log), { done: 3, ended: 3 })
  assert.deepEqual(vitestFiles(upTo(log, 'Test Files')), { done: 3, ended: null })
  assert.deepEqual(vitestFiles(upTo(log, 'parse.test.ts')), { done: 1, ended: null })
  // passed, skipped and failed files all count; a passed test inside a failed file is not a file
  assert.deepEqual(vitestFiles(upTo(fixture('vitest-default-fail.log'), 'Failed Tests')), { done: 3, ended: null })
})

test('vitest: reporters that list no passed file give no file count', () => {
  assert.equal(vitestFiles(upTo(fixture('vitest-agent-fail.log'), 'Failed Tests')), null)
  assert.equal(vitestFiles(upTo(fixture('vitest-dot.log'), 'Test Files')), null)
  assert.equal(vitestFiles(upTo(fixture('vitest-default.log'), '✓')), null)
})

test('vitest: an appended log counts only its last run, and a tail inside a long log is scaled by its share', () => {
  const log = fixture('vitest-default.log')
  assert.deepEqual(vitestFiles(log + upTo(log, 'parse.test.ts')), { done: 1, ended: null })
  const middle = upTo(log, 'Test Files').slice(log.indexOf(' ✓'))
  assert.deepEqual(vitestFiles(middle, 0.25), { done: 12, ended: null })
})

test('vitest: a whole run counts the project, named files count themselves, a filter or related run has no total', () => {
  for (const cmd of ['npm test', 'npm run test > /tmp/x/t.log 2>&1', 'npx vitest run', 'npx vitest --reporter=default',
    'npx vitest run --reporter dot', 'pnpm test &> out.log', 'node_modules/.bin/vitest run -t name'])
    assert.equal(vitestScope(cmd), 'all', cmd)
  assert.equal(vitestScope('npx vitest run src/a.test.ts src/b.spec.tsx > f 2>&1'), 2)
  assert.equal(vitestScope('cd web && npm test -- src/a.test.ts > f; echo done'), 1)
  for (const cmd of ['npx vitest related src/a.ts', 'npx vitest run src/utils', 'npx vitest run --changed', 'npx vitest run --shard=1/3', 'uv run pytest -q'])
    assert.equal(vitestScope(cmd), null, cmd)
})

test('config: plain include globs are read and their braces expanded; a computed list is not', () => {
  const config = `export default defineConfig({
  test: {
    setupFiles: ['./src/setup.ts'],
    coverage: { include: ['src/**'] },
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
})`
  assert.deepEqual(includeGlobs(config), ['src/**/*.{test,spec}.{ts,tsx}'])
  assert.deepEqual(expand('src/**/*.{test,spec}.{ts,tsx}'), ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/**/*.spec.ts', 'src/**/*.spec.tsx'])
  assert.equal(includeGlobs(`test: { include: [...configDefaults.include, 'x/**'] }`), null)
  assert.equal(includeGlobs(`test: { environment: 'node' }`), null)
})

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'rp-progress-'))
  for (const [f, body] of Object.entries(files)) {
    mkdirSync(join(dir, f, '..'), { recursive: true })
    writeFileSync(join(dir, f), body)
  }
  execFileSync('git', ['init', '-q'], { cwd: dir })
  execFileSync('git', ['add', '-A'], { cwd: dir })
  return dir
}

test('count: the config include decides which files a whole run covers, else *.test.* and *.spec.* outside e2e/', async () => {
  const files = { 'src/a.test.ts': '', 'src/b/c.spec.tsx': '', 'other/d.test.ts': '', 'e2e/flow.spec.ts': '', 'src/a.ts': '' }
  assert.equal(await countTestFiles(repo(files)), 3)
  const configured = repo({ ...files, 'vitest.config.ts': `test: { include: ['src/**/*.{test,spec}.{ts,tsx}'] }` })
  writeFileSync(join(configured, 'src', 'new.test.ts'), '') // untracked: vitest runs it too
  assert.equal(await countTestFiles(configured), 3)
})

const NOW = Date.parse('2026-12-02T12:00:00')
const running = (o: Partial<Span>): Span => ({
  queued: NOW - 60_000, start: NOW - 60_000, end: NOW, kind: 'test', state: 'running', where: 'local', tokens: 3, code: null,
  cmd: 'npm test', cwd: null, note: null, pid: 1, since: '11:59:00', ...o,
})
const eta = { lo: 40, hi: 90, over: false, basis: 'cmd' as const, n: 5 }

test('progress: real output wins, then the time against the usual time, else none', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rp-progress-'))
  const vlog = join(dir, 'v.log')
  writeFileSync(vlog, upTo(fixture('vitest-default.log'), 'merge.test.ts'))
  const files = await progressOf(running({ log: vlog, eta, cmd: `npx vitest run a.test.ts b.test.ts c.test.ts > ${vlog} 2>&1` }), NOW)
  assert.deepEqual(files, { done: 2, total: 3, pct: 2 / 3, basis: 'files' })
  const plog = join(dir, 'p.log')
  writeFileSync(plog, fixture('pytest-q-color.log').slice(0, fixture('pytest-q-color.log').indexOf('test_budget')))
  assert.deepEqual(await progressOf(running({ log: plog, eta, cmd: 'uv run pytest -q' }), NOW), { done: null, total: null, pct: 0.73, basis: 'pytest' })
  // a related run has no total; ran 60 s of a usual 100 s
  assert.deepEqual(await progressOf(running({ log: vlog, eta, cmd: 'npx vitest related src/a.ts' }), NOW), { done: null, total: null, pct: 0.6, basis: 'time' })
  // past its likely time but not its long one: measured against the long one, which the tooltip shows as time left
  assert.equal((await progressOf(running({ eta: { ...eta, lo: 0, hi: 240 } }), NOW))?.pct, 0.2)
  assert.equal((await progressOf(running({ eta: { ...eta, lo: 0, hi: 0, over: true } }), NOW))?.pct, 0.99)
  assert.equal(await progressOf(running({}), NOW), null)
})

test('progress: runner-pool\'s reporter file wins over the log while it is under a minute old', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rp-progress-'))
  const vlog = join(dir, 'v.log')
  writeFileSync(vlog, upTo(fixture('vitest-default.log'), 'merge.test.ts'))
  const file = join(dir, 'progress-1.json')
  const cmd = `npx vitest run a.test.ts b.test.ts c.test.ts > ${vlog} 2>&1`
  writeFileSync(file, JSON.stringify({ done: 7, total: 20, failed: 1, updated: NOW - 5_000 }))
  assert.deepEqual(await progressOf(running({ log: vlog, eta, cmd, progressFile: file }), NOW), { done: 7, total: 20, pct: 0.35, basis: 'files' })
  writeFileSync(file, JSON.stringify({ done: 7, total: 20, failed: 1, updated: NOW - 61_000 })) // vitest stopped writing
  assert.deepEqual(await progressOf(running({ log: vlog, eta, cmd, progressFile: file }), NOW), { done: 2, total: 3, pct: 2 / 3, basis: 'files' })
  writeFileSync(file, '{"done":') // caught mid-write: the log decides
  assert.equal((await progressOf(running({ log: vlog, eta, cmd, progressFile: file }), NOW))?.done, 2)
  // a node run: the copy the node read returned, never a local read of the node's path
  const node = running({ where: 'node', eta, progressFile: `node:${file}`, progressNow: { done: 20, total: 20, failed: 0, updated: NOW - 1_000 } })
  assert.deepEqual(await progressOf(node, NOW), { done: 20, total: 20, pct: 1, basis: 'files' })
  assert.equal((await progressOf({ ...node, progressNow: null }, NOW))?.basis, 'time')
})

test('progress: a log over 200 MB is not read, and waiting or finished runs are not read at all', async () => {
  const big = join(mkdtempSync(join(tmpdir(), 'rp-progress-')), 'big.log')
  writeFileSync(big, '')
  truncateSync(big, 201 * 1024 * 1024) // sparse: no disk used
  assert.equal(readTail(big), null)
  assert.equal(readTail('/nonexistent/x.log'), null)
  const [w, d] = await withProgress([running({ state: 'waiting', log: '/nonexistent' }), running({ state: 'done', log: '/nonexistent' })], NOW)
  assert.equal('progress' in w || 'progress' in d, false)
})
