import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StatusView } from '../shared/status'
import { duration, kindOf, packRows, sinceMs, situation, toSpans, type Span } from '../shared/view'

test('a run is coloured by what it does', () => {
  assert.equal(kindOf('npm run type-check > /tmp/tc.log 2>&1'), 'check')
  assert.equal(kindOf('timeout 600 npx vitest related --run src/a.tsx'), 'test')
  assert.equal(kindOf('uv run pytest tests/unit -q'), 'test')
  assert.equal(kindOf('npx prettier --write a.ts && npx eslint a.ts'), 'lint')
  assert.equal(kindOf('git add a && git commit -m "fix lint"'), 'git')
  assert.equal(kindOf('git -C /wt push origin HEAD'), 'git')
  assert.equal(kindOf('npm ci'), 'other')
})

const span = (queued: number, end: number): Span =>
  ({ queued, start: queued, end, kind: 'test', state: 'done', where: 'local', tokens: 1, code: 0, cmd: '', cwd: null, note: null, pid: null, since: null })

test('overlapping runs go to separate rows and a later run reuses a freed row', () => {
  const rows = packRows([span(0, 10), span(5, 8), span(10, 20), span(9, 12)])
  assert.deepEqual(rows.map(r => r.map(s => s.queued)), [[0, 10], [5, 9]])
})

test('a lock time later than now is from yesterday', () => {
  const now = new Date(2026, 11, 2, 0, 5, 0).getTime()
  assert.equal(new Date(sinceMs('00:04:00', now)!).getDate(), 2)
  assert.equal(new Date(sinceMs('23:58:00', now)!).getDate(), 1)
  assert.equal(sinceMs('?', now), null)
})

test('the timeline keeps runs that ended in the window and adds what runs and waits now', () => {
  const now = new Date(2026, 11, 2, 12, 0, 0).getTime()
  const run = (start: string, waited: number, ran: number) =>
    ({ start, host: 'local', tokens: 3, waited, ran, code: 0, cmd: 'npm run type-check', cwd: 'a', note: null })
  const spans = toSpans(
    [run('2026-12-02T11:30:00', 60, 60), run('2026-12-02T11:50:00', 120, 60)],
    { holders: [{ pid: 41, held: 3, cmd: 'npx vitest run', since: '11:58:00' }], waiting: [{ pid: 42, tokens: 1, cmd: 'git push', since: '11:59:00' }], node: [{ cmd: 'npx tsc', since: '11:57:00', host: 'wsl' }] },
    now,
  )
  assert.deepEqual(spans.map(s => [s.state, s.where, s.kind]), [
    ['done', 'local', 'check'], ['running', 'local', 'test'], ['running', 'wsl', 'check'], ['waiting', 'queue', 'git'],
  ])
  assert.equal(spans[0].start - spans[0].queued, 120_000)
  assert.equal(spans[3].end - spans[3].queued, 60_000)
  assert.deepEqual(spans.map(s => [s.pid, s.since]), [[null, null], [41, '11:58:00'], [null, '11:57:00'], [42, '11:59:00']])
})

const view = (over: Partial<StatusView>): StatusView => ({
  now: 1_000_000, mac: { cores: 10, tokens: 9, used: 0, load: 2, memFree: 50 },
  nodes: [{ host: 'wsl', slots: 3, down: false, load: 1, cores: 12 }],
  spans: [], hour: { runs: 0, onNode: 0, fellBack: 0, medianWait: null }, error: null, ...over,
})
const live = (state: Span['state'], where: string, queued = 0): Span =>
  ({ queued, start: queued, end: 1_000_000, kind: 'test', state, where, tokens: 3, code: null, cmd: 'npm test', cwd: null, note: null, pid: 7, since: null })

test('the headline names the most pressing state first', () => {
  assert.equal(situation(view({})).key, 'idle')
  assert.equal(situation(view({ spans: [live('running', 'local')] })).key, 'calm')
  const stuck = situation(view({ spans: [live('waiting', 'queue', 400_000), live('waiting', 'queue', 700_000)] }))
  assert.deepEqual([stuck.key, stuck.tone, stuck.waiting, stuck.free, stuck.oldest], ['nodeIdle', 'warn', 2, 3, 600])
  const full = [live('running', 'wsl'), live('running', 'wsl'), live('running', 'wsl'), live('waiting', 'queue')]
  assert.equal(situation(view({ spans: full })).key, 'busy')
  const down = situation(view({ nodes: [{ host: 'wsl', slots: 3, down: true, load: null, cores: null }] }))
  assert.deepEqual([down.key, down.down], ['nodeDown', 'wsl'])
})

test('with two nodes and one down, free slots count only the one that answers and the headline names the other', () => {
  const nodes = [{ host: 'wsl', slots: 4, down: false, load: 1, cores: 12 }, { host: 'desk', slots: 2, down: true, load: null, cores: null }]
  const s = situation(view({ nodes, spans: [live('running', 'wsl'), live('waiting', 'queue')] }))
  assert.deepEqual([s.key, s.tone, s.free, s.down], ['someDown', 'warn', 3, 'desk'])
  const both = situation(view({ nodes: [nodes[0], { ...nodes[1], down: false }], spans: [live('running', 'wsl'), live('running', 'desk'), live('waiting', 'queue')] }))
  assert.deepEqual([both.key, both.free], ['nodeIdle', 4])
  assert.equal(situation(view({ nodes: nodes.map(n => ({ ...n, down: true })) })).down, 'wsl, desk')
})

test('durations pick the unit a person would say', () => {
  assert.deepEqual(duration(42), ['sec', 42])
  assert.deepEqual(duration(150), ['min', 3])
  assert.deepEqual(duration(5400), ['hour', 1.5])
  assert.deepEqual(duration(366.5 * 3600), ['day', 15.3])
})
