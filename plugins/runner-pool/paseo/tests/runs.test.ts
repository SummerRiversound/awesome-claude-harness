import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { act, type Sys } from '../server/runs'
import { filterRuns, hostOrder, NO_FILTER, percentile, resultOf, summarize, toRuns } from '../shared/runs'
import { parseRuns } from '../shared/status'

// Cut from a real ~/.cache/runner-pool/runs.jsonl: real times, hosts and exit codes; generic commands and projects.
const logged = parseRuns(readFileSync(new URL('./fixtures/runs.jsonl', import.meta.url).pathname, 'utf8'))
const all = toRuns(logged, 0)
const now = Date.parse('2026-12-02T15:00:00')

test('the log becomes runs, newest first, with machine and result', () => {
  assert.equal(all.length, 214)
  assert.ok(all.every((r, i) => i === 0 || all[i - 1].queued >= r.queued))
  assert.deepEqual([...new Set(all.map(r => r.host))].sort(), ['local', 'wsl'])
  assert.equal(all.filter(r => r.host === 'wsl').length, 5)
  assert.equal(all.filter(r => r.result === 'failed').length, 14)
  const r = all.find(x => x.wait > 0)!
  assert.equal(r.start - r.queued, r.wait * 1000)
  assert.equal(r.end - r.start, r.ran * 1000)
  assert.equal(new Set(all.map(x => x.id)).size, all.length)
})

test('hosts take colours in a fixed order: this Mac, the configured nodes, then hosts only the log still names', () => {
  assert.deepEqual(hostOrder(['desk', 'wsl'], all), ['local', 'desk', 'wsl'])
  assert.deepEqual(hostOrder([], all), ['local', 'wsl'])
})

test('a range keeps runs queued since its start', () => {
  const from = Date.parse('2026-12-02T14:00:00')
  assert.equal(toRuns(logged, from).length, 49)
})

test('exit codes over 128 are runs stopped by a signal', () => {
  assert.deepEqual([resultOf(0), resultOf(1), resultOf(124), resultOf(130), resultOf(143)], ['ok', 'failed', 'failed', 'stopped', 'stopped'])
})

test('percentiles take the nearest rank and are null without values', () => {
  const ten = [10, 1, 9, 2, 8, 3, 7, 4, 6, 5]
  assert.deepEqual([percentile(ten, 0.5), percentile(ten, 0.9), percentile(ten, 1), percentile([4], 0.9)], [5, 9, 10, 4])
  assert.equal(percentile([], 0.5), null)
  const s = summarize(all, '7d', now).overall
  assert.deepEqual([s.waitP50, s.waitP90], [228.6, 1464.5])
})

test('buckets cover the range on round times and count every run once', () => {
  for (const [range, n, size] of [['1h', 30, 120_000], ['6h', 36, 600_000], ['24h', 48, 1_800_000], ['7d', 42, 14_400_000]] as const) {
    const runs = toRuns(logged, now - { '1h': 3.6e6, '6h': 2.16e7, '24h': 8.64e7, '7d': 6.048e8 }[range])
    const s = summarize(runs, range, now)
    assert.equal(s.buckets.length, n, range)
    assert.ok(s.buckets.every((b, i) => b.t % size === 0 && (i === 0 || b.t - s.buckets[i - 1].t === size)), range)
    assert.ok(s.buckets[n - 1].t <= now && now < s.buckets[n - 1].t + size, range)
    const counted = s.buckets.reduce((a, b) => a + Object.values(b.hosts).reduce((n, v) => n + v, 0), 0)
    assert.equal(counted, s.buckets.reduce((a, b) => a + b.ok + b.failed + b.stopped, 0), range)
    assert.ok(counted <= runs.length && counted >= runs.length - 1, range) // a run in the partial first bucket may fall outside
  }
  const day = summarize(all, '24h', now)
  assert.equal(day.buckets.reduce((a, b) => a + (b.hosts.wsl ?? 0), 0), 5)
  assert.equal(day.overall.onNode, 5)
  const waited = day.buckets.find(b => b.waitP90 != null)!
  assert.ok(waited.waitP90! >= waited.waitP50!)
  assert.ok(day.buckets.some(b => Object.keys(b.hosts).length === 0 && b.waitP50 === null))
})

test('totals per kind and project add up and sort by run time; top waits are the longest', () => {
  const s = summarize(all, '7d', now)
  assert.equal(s.kinds.reduce((a, k) => a + k.count, 0), 214)
  assert.equal(s.projects.reduce((a, p) => a + p.failed, 0), 14)
  assert.ok(s.projects.every((p, i) => i === 0 || s.projects[i - 1].ran >= p.ran))
  const top = s.topWaits.map(id => all.find(r => r.id === id)!.wait)
  assert.equal(top.length, 10)
  assert.equal(top[0], 1799.7)
  assert.ok(top.every((w, i) => i === 0 || top[i - 1] >= w))
})

test('filters combine, an empty filter means any, and search reads command, project and note', () => {
  assert.equal(filterRuns(all, NO_FILTER).length, 214)
  assert.equal(filterRuns(all, { ...NO_FILTER, machine: ['wsl'] }).length, 5)
  assert.equal(filterRuns(all, { ...NO_FILTER, machine: ['local', 'wsl'] }).length, 214)
  const failedTests = filterRuns(all, { ...NO_FILTER, kind: ['test'], result: ['failed'] })
  assert.ok(failedTests.every(r => r.kind === 'test' && r.result === 'failed'))
  assert.equal(filterRuns(all, { ...NO_FILTER, project: 'project-e' }).length, 17)
  assert.ok(filterRuns(all, { ...NO_FILTER, q: 'PYRIGHT' }).every(r => r.cmd.includes('pyright')))
  const byName = filterRuns(all, { ...NO_FILTER, q: 'project-e' }) // also project-e1: search matches part of a name
  assert.ok(byName.length > 17 && byName.every(r => r.project.startsWith('project-e')))
  // runner-pool's note when a node-eligible check stays here
  const noted = toRuns(parseRuns(JSON.stringify({ start: '2026-12-02T14:00:00', host: 'local', tokens: 3, waited: 0, ran: 5, code: 0, cmd: 'npm run typecheck', cwd: 'a', note: 'remote wsl recently unreachable' })), 0)
  assert.equal(filterRuns(noted, { ...NO_FILTER, q: 'unreachable' }).length, 1)
})

// A real queue lock and a real `ps -o uid=,pgid=,command=` line for its wrapper, with the home path made generic.
const LOCK = { pid: 42303, cwd: '/home/me/src/project-a', cmd: 'npm ci --no-audit --no-fund', tokens: 3, since: '14:27:30' }
const PS = '  501 42303 /opt/homebrew/Cellar/python@3.15/3.15.0/Frameworks/Python.framework/Versions/3.15/Resources/Python.app/Contents/MacOS/Python -I /home/me/.claude/plugins/cache/awesome-claude-harness/runner-pool/1.6.1/scripts/runner-pool -- npm ci --no-audit --no-fund\n'
const target = { pid: LOCK.pid, since: LOCK.since, cmd: LOCK.cmd }

function fake(files: Record<string, object>, ps: string | null = PS, uid = 501) {
  const killed: [number, string][] = []
  const sys: Sys = {
    dir: '/c', uid,
    list: dir => Object.keys(files).filter(p => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes('/')).map(p => p.slice(dir.length + 1)),
    read: p => (p in files ? JSON.stringify(files[p]) : null),
    ps: async () => ps,
    kill: (pid, sig) => { killed.push([pid, sig]) },
  }
  return { sys, killed }
}

test('cancel sends TERM to a waiting wrapper only when everything still matches', async () => {
  const ok = fake({ '/c/queue/q-0001-42303.lock': LOCK })
  assert.deepEqual(await act('cancel', target, ok.sys), { outcome: 'cancelled', pid: 42303 })
  assert.deepEqual(ok.killed, [[42303, 'SIGTERM']])

  const cases: [string, ReturnType<typeof fake>, Parameters<typeof act>[1], string][] = [
    ['it already started', fake({ '/c/tok0.lock': LOCK }), target, 'notWaiting'],
    ['the lock has a new since', fake({ '/c/queue/q-1.lock': { ...LOCK, since: '14:30:00' } }), target, 'notWaiting'],
    ['the lock has a new command', fake({ '/c/queue/q-1.lock': { ...LOCK, cmd: 'npm test' } }), target, 'notWaiting'],
    ['a torn lock', fake({ '/c/queue/q-1.lock': {} }), target, 'notWaiting'],
    ['the process is gone', fake({ '/c/queue/q-1.lock': LOCK }, null), target, 'ended'],
    ['the pid now runs something else', fake({ '/c/queue/q-1.lock': LOCK }, '  501 42303 /usr/bin/vim notes.txt'), target, 'notWrapper'],
    ['a look-alike name', fake({ '/c/queue/q-1.lock': LOCK }, '  501 42303 /usr/bin/less scripts/runner-pool-notes'), target, 'notWrapper'],
    ['another user owns it', fake({ '/c/queue/q-1.lock': LOCK }, PS, 502), target, 'otherUser'],
  ]
  for (const [why, f, t, want] of cases) {
    assert.equal((await act('cancel', t, f.sys)).outcome, want, why)
    assert.deepEqual(f.killed, [], why)
  }
})

test('stop takes down the wrapper’s own process group, but never a caller’s group', async () => {
  const leader = fake({ '/c/tok3.lock': { ...LOCK, tokens: 3 } })
  assert.deepEqual(await act('stop', target, leader.sys), { outcome: 'stopped', pid: 42303 })
  assert.deepEqual(leader.killed, [[-42303, 'SIGTERM']])

  const member = fake({ '/c/remote-wsl-0.lock': { ...LOCK, tokens: 0, host: 'wsl' } }, PS.replace(' 42303 ', ' 40000 '))
  assert.equal((await act('stop', target, member.sys)).outcome, 'stopped')
  assert.deepEqual(member.killed, [[42303, 'SIGTERM']])

  const waiting = fake({ '/c/queue/q-1.lock': LOCK })
  assert.equal((await act('stop', target, waiting.sys)).outcome, 'notRunning')
  const other = fake({ '/c/tok0.lock': LOCK }, PS, 0)
  assert.equal((await act('stop', target, other.sys)).outcome, 'otherUser')
  assert.deepEqual([...waiting.killed, ...other.killed], [])
})

test('a kill that throws is reported, not raised', async () => {
  const f = fake({ '/c/tok0.lock': LOCK })
  f.sys.kill = () => { throw new Error('EPERM') }
  assert.equal((await act('stop', target, f.sys)).outcome, 'failed')
})
