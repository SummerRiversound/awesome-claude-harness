import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  classify, clock, type Ctx, explainOf, isMacLeftover, listProcs, type Lock, LOCK_FILE, macLeftovers, macRuns, nodeRoots, parseAgentIds,
  parseLock, parseNode, parsePs, type Raw, reapable, shortName, toProcs, vet, view,
} from '../server/processes'
import { agentSlots, concernOf, procList, stateOf } from '../shared/processes'

// Captured on the two machines (`ps -Aww -o pid=,ppid=,uid=,pcpu=,rss=,time=,etime=,lstart=,command=` on macOS, the
// NODE_READ script on Linux) during a run on the node, trimmed to the rows that matter, with paths made anonymous.
const fx = (f: string) => readFileSync(join(import.meta.dirname, 'fixtures', f), 'utf8')
const MAC = parsePs(fx('mac-ps.txt'))
const IDS = new Map<number, string>(fx('mac-ids.txt').trim().split('\n').map(l => l.split(' ')).map(([p, id]) => [Number(p), id] as [number, string]))
const LOCKS: Lock[] = fx('locks.txt').trim().split('\n').map(l => parseLock(l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1))!)
const NODE = parseNode(fx('node-read.txt'), 'wsl')
const ME = 501
const SELF = 49360 // a Paseo plugin host
const A = 'd7fff39a-84bb-4a17-abac-333127cdd615'
const B = 'ca4fc7f0-7fff-4176-a7dc-74b94c13734b'
const AGENTS = new Map([[A, { title: 'Fix the search page', provider: 'claude' }], [B, { title: 'Length limits', provider: 'claude' }]])
const title = (pid: number, table = MAC) => {
  for (let p = table.find(x => x.pid === pid); p; p = table.find(x => x.pid === p!.ppid)) if (IDS.has(p.pid)) return AGENTS.get(IDS.get(p.pid)!)!.title
  return null
}
const ctx = (roots: Ctx['roots'], over: Partial<Ctx> = {}): Ctx => ({ uid: ME, linux: false, selfPid: SELF, inherited: null, roots, agents: AGENTS, ...over })
const macRoots = (table = MAC, cwd = new Map<number, string>()) => new Map([...macRuns(table, LOCKS, p => title(p, table)), ...macLeftovers(table, ME, cwd, LOCKS)])
const row = (pid: number, table = MAC) => table.find(p => p.pid === pid)!
const groupOf = (c: ReturnType<typeof classify>, pid: number) => c.groups.find(g => g.id === c.groupOf.get(pid))!

test('ps rows parse on both machines, the command keeping its spaces', () => {
  assert.equal(MAC.length, 28)
  const launchd = row(1)
  assert.equal(launchd.elapsed, 20789 * 86400 + 5 * 3600 + 39 * 60 + 44)
  assert.equal(launchd.cpuSec, 174 * 60 + 17.22)
  assert.equal(launchd.started, 'Thu Jan 1 09:00:11 1970')
  assert.match(row(3640).args, /^\/Applications\/Paseo\.app\/Contents\/Frameworks\/Paseo Helper \(Renderer\)\.app/)
  assert.equal(row(84500).args, 'Paseo Daemon')
  assert.equal(NODE.table.length, 49)
  assert.equal(row(1, NODE.table).cpuSec, 48)
})

test('clock reads macOS minutes:seconds, Linux hours:minutes:seconds and elapsed days', () => {
  assert.equal(clock('174:17.22'), 10457.22)
  assert.equal(clock('00:00:47'), 47)
  assert.equal(clock('06-04:05:13'), 6 * 86400 + 4 * 3600 + 5 * 60 + 13)
  assert.equal(clock('12:38'), 758)
  assert.equal(clock('-'), null)
})

test('short names: app bundles, interpreters with their script, plain executables', () => {
  assert.equal(shortName(row(3640).args), 'Paseo Helper (Renderer)')
  assert.equal(shortName(row(49360).args), 'Paseo Helper')
  assert.equal(shortName(row(46223).args), 'Python runner-pool')
  assert.equal(shortName(row(31169).args), 'Google Chrome')
  assert.equal(shortName(row(41271).args), 'ssh')
  assert.equal(shortName(row(116768, NODE.table).args), 'node vitest')
  assert.equal(shortName(row(46192).args), 'bash')
  assert.equal(shortName('/bin/node --require /x/suppress-warnings.cjs --conditions node /x/vitest/dist/workers/forks.js'), 'node forks.js')
})

test('the agent id is the only thing kept from an environment, the last occurrence winning', () => {
  // An environment line shaped like `ps -wwE` prints (a real one would carry secrets, so this one is built).
  const ids = parseAgentIds(`  3079 /Users/me/.local/bin/claude --say PASEO_AGENT_ID=quoted HOME=/Users/me SECRET=x PASEO_AGENT_ID=${A} TERM=xterm\n  272 /usr/libexec/fskit_agent\n`)
  assert.deepEqual([...ids], [[3079, A]])
})

test('node read: sizes, CPU now from the two tick reads, working directories', () => {
  assert.equal(NODE.cores, 12)
  assert.equal(NODE.memTotal, 24609988 * 1024)
  assert.equal(NODE.uid, 1000)
  const vitest = row(116768, NODE.table)
  assert.ok(vitest.cpu > 50, `vitest at ${vitest.cpu}%`)
  assert.equal(NODE.cwd.get(116717), '/home/me/.cache/runner-pool-remote/web-app/slot0')
  assert.equal(NODE.cwd.get(1), undefined) // root's processes are not readable
})

test('Mac: runs, agents, Paseo, the OS and the rest each get their processes', () => {
  const c = classify(MAC, IDS, ctx(macRoots()))
  const remote = groupOf(c, 47769)
  assert.deepEqual([remote.id, remote.kind, remote.label, remote.runKind, remote.detail], ['run:46223', 'run', 'web-app', 'test', 'Fix the search page'])
  assert.equal(c.groupOf.get(46223), 'run:46223') // the wrapper is part of its run
  assert.equal(c.groupOf.get(48265), 'run:65358')
  assert.equal(groupOf(c, 48265).label, '14822-length-limits')
  for (const pid of [84214, 84345, 31169, 46192]) assert.equal(c.groupOf.get(pid), `agent:${A}`, String(pid))
  assert.equal(groupOf(c, 84214).label, 'Fix the search page')
  assert.equal(c.groupOf.get(3079), 'agent:fb87de88-41ad-4557-88de-4e1ccecd6266')
  assert.equal(groupOf(c, 3079).label, '') // not in the agent list: the client shows its short id
  for (const pid of [84099, 84497, 84500, SELF, 3640]) assert.equal(c.groupOf.get(pid), 'paseo', String(pid))
  for (const pid of [1, 270, 272, 341]) assert.equal(c.groupOf.get(pid), 'os', String(pid))
  assert.equal(c.groupOf.get(41271), 'other')
  const run = groupOf(c, 48265)
  assert.equal(run.count, 6)
  assert.equal(run.top[0].pid, 48265)
  assert.ok(Math.abs(run.cores - (0 + 0 + 0 + 18.3 + 2.7 + 78) / 100) < 1e-9)
  assert.deepEqual(c.groups.slice(-3).map(g => g.kind), ['paseo', 'os', 'other'])
})

test('an id this plugin inherited proves nothing about a process', () => {
  const c = classify(MAC, IDS, ctx(new Map(), { inherited: A }))
  assert.equal(c.groupOf.get(84214), 'paseo') // under the daemon, with no other evidence
})

test('guards: init, other users, Paseo and the node link are never signalled', () => {
  const c = classify(MAC, IDS, ctx(macRoots()))
  assert.equal(c.guards.get(1), 'init')
  assert.equal(c.guards.get(270), 'user')
  for (const pid of [84099, 84497, 84500, SELF, 3640]) assert.equal(c.guards.get(pid), 'paseo', String(pid))
  assert.equal(c.guards.get(41271), 'link')
  for (const pid of [84214, 48265, 46223, 272]) assert.equal(c.guards.get(pid), null, String(pid))
  const n = classify(NODE.table, NODE.ids, ctx(nodeRoots(NODE, LOCKS, MAC, () => null), { uid: 1000, linux: true, selfPid: null }))
  assert.equal(n.guards.get(1), 'init')
  assert.equal(n.guards.get(6), 'init') // a kernel-side child of pid 2
  assert.equal(n.guards.get(88), 'user') // root's journald
  assert.equal(n.guards.get(107562), 'link')
  assert.equal(n.guards.get(116768), null)
})

test('signal vetting re-checks identity, guards and TERM before KILL', () => {
  const p = row(48265)
  const want = { started: p.started, args: p.args, signal: 'TERM' as const }
  assert.equal(vet(undefined, want, null, false), 'gone')
  assert.equal(vet(p, { ...want, started: 'Wed Dec 2 14:39:53 2026' }, null, false), 'changed')
  assert.equal(vet(p, { ...want, args: 'node other.js' }, null, false), 'changed')
  for (const g of ['init', 'user', 'paseo', 'link'] as const) assert.equal(vet(p, want, g, true), 'protected')
  assert.equal(vet(p, { ...want, signal: 'KILL' }, null, false), 'needs-term')
  assert.equal(vet(p, want, null, false), null)
  assert.equal(vet(p, { ...want, signal: 'KILL' }, null, true), null)
})

test('node: a slot tree is a live run while the Mac wrapper holds its lock', () => {
  const roots = nodeRoots(NODE, LOCKS, MAC, p => title(p))
  const c = classify(NODE.table, NODE.ids, ctx(roots, { uid: 1000, linux: true, selfPid: null }))
  for (const pid of [116717, 116767, 116768, 116778]) assert.equal(c.groupOf.get(pid), 'run:slot0', String(pid))
  const g = groupOf(c, 116768)
  assert.deepEqual([g.kind, g.label, g.runKind, g.detail, g.count], ['run', 'web-app', 'test', 'Fix the search page', 4])
  assert.equal(c.groupOf.get(88), 'os')
  assert.equal(c.groupOf.get(116592), 'other')
  // the same slot on another node is that node's lock, not this one's
  assert.equal(nodeRoots({ ...NODE, host: 'desk' }, LOCKS, MAC, () => null).size, 0)
})

test('node: once the wrapper is gone, an orphaned slot tree is left over and can be reaped', () => {
  const mac = MAC.filter(p => p.pid !== 46223) // the wrapper exited
  // The tree as it is after its ssh session ends: reparented to init.
  const node = { ...NODE, table: NODE.table.map(p => (p.pid === 116717 ? { ...p, ppid: 1 } : p)) }
  const c = classify(node.table, node.ids, ctx(nodeRoots(node, LOCKS, mac, () => null), { uid: 1000, linux: true, selfPid: null }))
  const g = groupOf(c, 116778)
  assert.deepEqual([g.id, g.kind, g.label], ['left:web-app/slot0', 'leftover', 'web-app'])
  assert.equal(g.targets.length, 4)
  assert.ok(g.targets.every(t => reapable(t, node.table, c)))
  assert.equal(reapable({ ...g.targets[0], started: 'Thu Jan 1 09:00:11 1970' }, node.table, c), false)
  assert.equal(reapable({ pid: 116592, started: row(116592, node.table).started }, node.table, c), false) // not a leftover
  // Still under its ssh session: not orphaned yet, so nothing is offered for stopping.
  const live = classify(NODE.table, NODE.ids, ctx(nodeRoots(NODE, LOCKS, mac, () => null), { uid: 1000, linux: true, selfPid: null }))
  assert.equal(live.groups.some(x => x.kind === 'leftover'), false)
})

test('Mac: an orphaned test worker in an ended run\'s folder is that run\'s leftover', () => {
  // The vitest worker of the run above, as it would look 35 minutes after its wrapper died.
  const orphan: Raw = { ...row(48249), ppid: 1, elapsed: 2100 }
  const ended = MAC.filter(p => p.pid !== 65358 && p.pid !== 48249).concat(orphan)
  const cwd = new Map([[48249, '/Users/me/src/src/web-app/.claude/worktrees/14822-length-limits']])
  assert.equal(isMacLeftover(orphan, ME), true)
  assert.equal(isMacLeftover({ ...orphan, elapsed: 600 }, ME), false)
  assert.equal(isMacLeftover({ ...orphan, ppid: 40792 }, ME), false)
  assert.equal(isMacLeftover({ ...orphan, uid: 0 }, ME), false)
  assert.equal(isMacLeftover({ ...orphan, args: `${orphan.args} --watch` }, ME), false)
  assert.equal(isMacLeftover({ ...row(272), ppid: 1, elapsed: 9999 }, ME), false) // not a heavy tool
  const c = classify(ended, IDS, ctx(macRoots(ended, cwd)))
  assert.equal(c.groupOf.get(48249), 'left:14822-length-limits')
  assert.equal(groupOf(c, 48249).kind, 'leftover')
  // Every run in that folder still has its wrapper (tok8's ended run aside, as captured): nothing is left over.
  const live = MAC.filter(p => p.pid !== 48249).concat(orphan)
  assert.equal(macLeftovers(live, ME, cwd, LOCKS).size, 1)
  assert.equal(macLeftovers(live, ME, cwd, LOCKS.filter(l => l.file !== 'tok8.lock')).size, 0)
  // Elsewhere than any ended run's folder: not this plugin's to stop.
  assert.equal(macLeftovers(ended, ME, new Map([[48249, '/Users/me/elsewhere']]), LOCKS).size, 0)
})

test('state and concern rules', () => {
  assert.equal(stateOf({ cpu: 90, avg: 80, rss: 0, elapsed: 60 }), 'just-started')
  assert.equal(stateOf({ cpu: 90, avg: 10, rss: 0, elapsed: 4000 }), 'recent-burst')
  assert.equal(stateOf({ cpu: 90, avg: 70, rss: 0, elapsed: 4000 }), 'sustained')
  assert.equal(stateOf({ cpu: 1, avg: 1, rss: 2 * 2 ** 30, elapsed: 4000 }), 'memory-heavy')
  assert.equal(stateOf({ cpu: 1, avg: 1, rss: 2 ** 20, elapsed: 4000 }), 'steady')
  assert.equal(concernOf('steady', 'leftover', false), 'act')
  assert.equal(concernOf('sustained', 'agent', true), 'act')
  assert.equal(concernOf('sustained', 'agent', false), 'watch')
  assert.equal(concernOf('steady', 'agent', true), 'none')
})

test('explain: owner, tree position and the burst ceiling', () => {
  const c = classify(MAC, IDS, ctx(macRoots()))
  const chrome = explainOf(row(31169), groupOf(c, 31169), MAC, c)
  assert.deepEqual([chrome.kind, chrome.owner, chrome.leftTree, chrome.parent], ['agent', 'Fix the search page', false, 'node playwright-mcp'])
  const worker = explainOf(row(48265), groupOf(c, 48265), MAC, c)
  assert.deepEqual([worker.kind, worker.owner, worker.runKind, worker.state], ['run', '14822-length-limits', 'other', 'just-started'])
  assert.equal(explainOf(row(40792), groupOf(c, 40792), MAC, c).children, 1)
  // An agent's helper reparented to launchd keeps the agent's id but has left its tree.
  const gone = MAC.map(p => (p.pid === 84800 ? { ...p, ppid: 1, cpu: 70, elapsed: 7200 } : p))
  const c2 = classify(gone, IDS, ctx(new Map() as Ctx['roots']))
  const v = explainOf(row(84800, gone), groupOf(c2, 84800), gone, c2)
  assert.deepEqual([v.kind, v.leftTree, v.state, v.concern], ['agent', true, 'recent-burst', 'act'])
  assert.equal(v.ceiling, row(84800).cpuSec! / 0.7)
})

test('the table view filters, sorts and pages, and the list output fits its contract', () => {
  const c = classify(MAC, IDS, ctx(macRoots()))
  const procs = toProcs(MAC, c)
  const all = view(procs, c.groups, { sort: { key: 'rss', desc: true }, query: '', group: null, limit: 5 })
  assert.equal(all.matched, 28)
  assert.equal(all.procs.length, 5)
  assert.equal(all.procs[0].pid, 3640)
  assert.deepEqual(view(procs, c.groups, { sort: { key: 'cpu', desc: true }, query: 'vitest', group: null, limit: 50 }).procs.map(p => p.pid), [48249, 46223, 47769, 48190])
  assert.deepEqual(view(procs, c.groups, { sort: { key: 'name', desc: false }, query: '', group: 'run:46223', limit: 50 }).procs.map(p => p.pid), [46223, 47769])
  assert.equal(view(procs, c.groups, { sort: { key: 'cpu', desc: true }, query: 'search page', group: null, limit: 50 }).matched, 8) // by agent title: its 6 processes and the run it started
  assert.equal(view(procs, c.groups, { sort: { key: 'cpu', desc: true }, query: '84214', group: null, limit: 50 }).procs[0].pid, 84214)
  const out = { machine: 'mac', host: 'this Mac', online: true, error: null, cores: 12, memTotal: 1, groups: c.groups, procs: all.procs, matched: all.matched, total: 28, notes: [], nodes: ['wsl', 'desk'] }
  assert.deepEqual(procList.parse(out), out)
})

test('a lock file names its wrapper; a torn one is skipped', () => {
  const l: Lock = LOCKS.find(x => x.file === 'remote-wsl-0.lock')!
  assert.deepEqual([l.pid, l.cwd], [46223, '/Users/me/src/src/web-app'])
  assert.equal(parseLock('tok1.lock', '{"pid": 12'), null)
  assert.equal(LOCKS.length, 10)
})

test('lock files: local tokens and one slot set per node host; the old single-node names are not read', () => {
  for (const f of ['tok0.lock', 'tok12.lock', 'remote-wsl-0.lock', 'remote-build.lan-3.lock']) assert.ok(LOCK_FILE.test(f), f)
  for (const f of ['remote0.lock', 'remote-down-wsl', 'services.lock', 'slot0.lock']) assert.equal(LOCK_FILE.test(f), false, f)
})

test('the machine list is this Mac plus each node in the node file, and a machine not in it is never read', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'heavy-nodes-'))
  const before = process.env.RUNNER_POOL_NODES
  process.env.RUNNER_POOL_NODES = join(dir, 'nodes')
  try {
    writeFileSync(process.env.RUNNER_POOL_NODES, '# my machines\nwsl slots=4 workers=3\n\ndesk slots=2\n')
    const out = await listProcs({ machine: 'elsewhere', sort: { key: 'cpu', desc: true }, query: '', group: null, limit: 10 }, { paseo: null } as never)
    assert.deepEqual([out.online, out.error, out.nodes], [false, 'elsewhere is not a configured node', ['wsl', 'desk']])
  } finally {
    if (before == null) delete process.env.RUNNER_POOL_NODES
    else process.env.RUNNER_POOL_NODES = before
    rmSync(dir, { recursive: true })
  }
})

test('agents get distinct palette slots that skip the run kinds on screen, and keep them across refreshes', () => {
  const c = classify(MAC, IDS, ctx(macRoots()))
  const slots = agentSlots(c.groups, 8)
  const agents = c.groups.filter(g => g.kind === 'agent').map(g => g.id)
  assert.equal(agents.length, 3)
  assert.equal(new Set(agents.map(a => slots.get(a))).size, 3)
  assert.ok(agents.every(a => slots.get(a) !== 0 && slots.get(a) !== 4)) // test and other runs hold blue and magenta
  assert.deepEqual(agentSlots([...c.groups].reverse(), 8), slots)
})
