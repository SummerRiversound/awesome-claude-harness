import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { estimator, shapeOf, tidy, withEta } from '../shared/eta'
import { parseRuns, type LoggedRun, type Span, type StatusView } from '../shared/status'

const NOW = Date.parse('2026-12-02T12:00:00')
const logged = (cwd: string, cmd: string, ran: number, code = 0): LoggedRun =>
  ({ start: '2026-12-02T11:00:00', host: 'local', tokens: 3, waited: 0, ran, code, cmd, cwd, note: null })
const live = (state: Span['state'], cmd: string, o: Partial<Span> = {}): Span => ({
  queued: NOW - 60_000, start: state === 'waiting' ? NOW : NOW - 60_000, end: NOW, kind: 'test', state, where: 'local',
  tokens: 3, code: null, cmd, cwd: '/work/proj', note: null, pid: 1, since: '11:59:00', ...o,
})
const view = (spans: Span[], o: Partial<StatusView> = {}): StatusView => ({
  now: NOW, mac: { cores: 10, tokens: 9, used: 6, load: null, memFree: null, lane: 2 }, nodes: [], spans,
  hour: { runs: 0, onNode: 0, fellBack: 0, medianWait: null }, error: null, ...o,
})

test('a command is compared without its output redirections and scratch paths', () => {
  assert.equal(tidy('npm test > /private/tmp/a/b/test.log 2>&1 | tail -5'), 'npm test')
  assert.equal(tidy('bash /tmp/x/related.sh wt a.ts'), 'bash <tmp> wt a.ts')
})

test('a guess comes from the same command, then the same kind in the project, then the kind anywhere', () => {
  const guess = estimator([
    logged('proj', 'npm test > /tmp/1.log', 100), logged('proj', 'npm test > /tmp/2.log', 120),
    logged('proj', 'vitest run a.test.ts', 10), logged('proj', 'vitest run b.test.ts', 20), logged('proj', 'vitest run c.test.ts', 30),
    logged('other', 'npx tsc', 40), logged('other', 'npx tsc -b', 50), logged('other', 'npx tsc -p x', 60),
    logged('proj', 'npm test', 1, 143), // stopped: not a measure of how long it takes
  ])
  assert.deepEqual(guess('npm test > /tmp/3.log', '/work/proj'), { p50: 100, p90: 120, basis: 'cmd', n: 2 })
  assert.equal(guess('vitest run d.test.ts', '/work/proj')?.basis, 'project')
  assert.deepEqual(guess('npm run type-check', '/work/new'), { p50: 50, p90: 60, basis: 'kind', n: 3 })
  assert.equal(guess('make all', '/work/new'), null)
})

test('a run is timed against runs of its own size on its own machine', () => {
  const one = (ran: number, host = 'local') => ({ ...logged('p', 'npx vitest run a.test.ts', ran), host })
  const guess = estimator([one(10), one(12), one(14), one(80, 'wsl'), one(90, 'wsl'), one(100, 'wsl'),
    logged('p', 'npx vitest related --run src/x.tsx', 300), logged('p', 'npx vitest related --run src/y.tsx', 320),
    logged('p', 'npx vitest related --run src/z.tsx', 340)])
  assert.equal(guess('npx vitest related --run src/w.tsx', '/x/q')?.p50, 320) // not the one-file runs
  assert.equal(guess('npx vitest run b.test.ts', '/x/q', 'wsl')?.p50, 90) // the node's own runs
  assert.equal(guess('npx vitest related --run src/w.tsx', '/x/q', 'wsl')?.p50, 320) // none there: any machine
  assert.equal(shapeOf('npm test'), 'test:suite')
  assert.equal(shapeOf('uv run pytest -q tests/unit/test_a.py tests/unit/test_b.py'), 'test:few')
  assert.equal(shapeOf('pytest -k login'), 'test:filtered')
})

test('a running run shows its time left, and says when it is past its long guess', () => {
  const runs = [logged('proj', 'npm test', 100), logged('proj', 'npm test', 200)]
  const [a, b] = withEta(view([live('running', 'npm test'), live('running', 'npm test', { start: NOW - 300_000 })]), runs)
  assert.deepEqual(a.eta, { lo: 40, hi: 140, over: false, basis: 'cmd', n: 2, usual: 100 })
  assert.equal(b.eta?.over, true)
})

test('a waiting big run starts when enough tokens outside the small-run lane come free', () => {
  // 9 tokens, 2 kept for small runs: two 3-token runs leave 1 free for a big run until the first ends
  const runs = [logged('proj', 'npm test', 100), logged('proj', 'npm test', 100), logged('proj', 'npm run lint', 300)]
  const spans = withEta(view([
    live('running', 'npm test'), live('running', 'npm run lint', { start: NOW - 10_000 }),
    live('waiting', 'npm test', { queued: NOW - 30_000 }), live('waiting', 'npm test', { queued: NOW - 20_000 }),
  ]), runs)
  assert.equal(spans[2].eta?.lo, 40) // when the first test run ends
  assert.equal(spans[3].eta?.lo, 140) // behind it, once that one ends too
})

test('a run past its long guess is taken to keep its tokens for a while, so the wait behind it is not "now"', () => {
  const runs = [logged('proj', 'npm test', 100), logged('proj', 'npm test', 100)]
  const spans = withEta(view([
    live('running', 'npm test', { tokens: 7, start: NOW - 800_000 }), live('waiting', 'npm test', { queued: NOW - 600_000 }),
  ]), runs)
  assert.deepEqual([spans[1].eta?.lo, spans[1].eta?.hi], [200, 800])
})

test('a waiting check that may go to the node starts now when a slot is free', () => {
  const spans = withEta(view([live('running', 'npm test', { tokens: 7 }), live('waiting', 'npm test', { node: true })],
    { nodes: [{ host: 'wsl', slots: 2, down: false, load: null, cores: 12 }] }), [logged('proj', 'npm test', 100)])
  assert.equal(spans[1].eta?.lo, 0)
})

test('node slots pool across the nodes that answer: a waiting check takes whichever frees first on any of them', () => {
  const runs = [logged('proj', 'npm test', 100), logged('proj', 'npm test', 100)]
  const busy = [live('running', 'npm test', { tokens: 9 }), live('running', 'npm test', { where: 'wsl' })]
  const waits = [live('waiting', 'npm test', { node: true, queued: NOW - 30_000 }), live('waiting', 'npm test', { node: true, queued: NOW - 20_000 })]
  const two = [{ host: 'wsl', slots: 1, down: false, load: null, cores: 12 }, { host: 'desk', slots: 1, down: false, load: null, cores: 8 }]
  // wsl is full until its run ends in 40 s; desk is free now, so the first waits for nothing and the second for wsl
  const pooled = withEta(view([...busy, ...waits], { nodes: two }), runs)
  assert.deepEqual([pooled[2].eta?.lo, pooled[3].eta?.lo], [0, 40])
  // with desk down, both wait behind wsl's one slot
  const one = withEta(view([...busy, ...waits], { nodes: [two[0], { ...two[1], down: true }] }), runs)
  assert.deepEqual([one[2].eta?.lo, one[3].eta?.lo], [40, 40])
})

test('the real run log gives most queued commands a guess', () => {
  const runs = parseRuns(readFileSync(join(import.meta.dirname, 'fixtures', 'runs.jsonl'), 'utf8'))
  const guess = estimator(runs)
  const guessed = runs.filter(r => guess(r.cmd, r.cwd))
  assert.ok(guessed.length / runs.length > 0.9, `${guessed.length} of ${runs.length}`)
})

test('a running run keeps its usual time, so one past it can say how far past', () => {
  const [a] = withEta(view([live('running', 'npm test', { start: NOW - 300_000 })]), [logged('proj', 'npm test', 100), logged('proj', 'npm test', 120)])
  assert.equal(a.eta?.over, true)
  assert.equal(a.eta?.usual, 100)
})
