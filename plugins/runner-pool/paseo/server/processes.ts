import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { cpus, homedir, totalmem } from 'node:os'
import { basename, join } from 'node:path'
import type { PluginHandlerContext } from '@getpaseo/plugin/server'
import {
  concernOf, type Group, type GroupKind, type Guard, type ListInput, type MachineId, type Proc, type ProcList,
  type ReapOutput, type SignalInput, type SignalOutput, stateOf, type Verdict,
} from '../shared/processes'
import type { Kind } from '../shared/status'
import { kindOf } from '../shared/view'
import { nodeHosts, SSH } from './metrics'

/* ------------------------------------------------------------------ parsing */

export interface Raw {
  pid: number; ppid: number; uid: number
  /** Now, 100 = one core. */
  cpu: number
  rss: number
  cpuSec: number | null
  elapsed: number
  started: string
  args: string
}

// Same columns on macOS and Linux; `args`/`command` is last because it keeps its spaces.
export const PS_COLS = 'pid=,ppid=,uid=,pcpu=,rss=,time=,etime=,lstart='
const ROW = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.*?)\s*$/

/** `[D-][H:]M:S[.cc]` as seconds: macOS prints CPU time as minutes:seconds, Linux as hours:minutes:seconds, both elapsed time with days. */
export function clock(s: string): number | null {
  const m = s.match(/^(?:(\d+)-)?([\d:.]+)$/)
  if (!m) return null
  const parts = m[2].split(':').map(Number)
  if (parts.some(Number.isNaN)) return null
  return Number(m[1] ?? 0) * 86_400 + parts.reduce((a, b) => a * 60 + b, 0)
}

export function parsePs(text: string): Raw[] {
  const out: Raw[] = []
  for (const line of text.split('\n')) {
    const m = ROW.exec(line)
    if (!m) continue
    out.push({
      pid: Number(m[1]), ppid: Number(m[2]), uid: Number(m[3]), cpu: Number(m[4]), rss: Number(m[5]) * 1024,
      cpuSec: clock(m[6]), elapsed: clock(m[7]) ?? 0, started: m[8].replace(/\s+/g, ' '), args: m[9],
    })
  }
  return out
}

// Flags whose next word is their value, not the script (node's preloads and resolution conditions).
const VALUE_FLAG = /^(?:-r|--require|--import|--loader|--experimental-loader|-C|--conditions)$/
const INTERPRETERS = /^(?:node|python[\d.]*|Python|ruby|perl|bun|deno|bash|sh|zsh)$/

/** What a person calls the process: an app bundle's name, else the executable, with the script an interpreter runs. */
export function shortName(args: string): string {
  const app = args.match(/\.app\/Contents\/MacOS\/(.+?)(?= -| \/|$)(.*)$/)
  const [exe = '', ...rest] = app ? [app[1], ...app[2].trim().split(/\s+/)] : args.split(/\s+/)
  const base = app ? exe : exe.replace(/:$/, '').split('/').pop() || exe
  if (INTERPRETERS.test(base) && rest[0] !== '-c') {
    const script = rest.find((a, i) => !a.startsWith('-') && !VALUE_FLAG.test(rest[i - 1] ?? ''))
    if (script) return `${base} ${script.split('/').pop()}`
  }
  return base
}

const AGENT_ID = /(?:^|\s)PASEO_AGENT_ID=([0-9A-Za-z-]+)(?=\s|$)/g

/** `ps -wwE -o pid=,command=` reduced to each process's agent id; the rest of the environment is dropped unread. */
export function parseAgentIds(text: string): Map<number, string> {
  const ids = new Map<number, string>()
  for (const line of text.split('\n')) {
    const pid = /^\s*(\d+)\s/.exec(line)
    if (!pid) continue
    let last: string | null = null
    for (const m of line.matchAll(AGENT_ID)) last = m[1] // the environment follows the arguments
    if (last) ids.set(Number(pid[1]), last)
  }
  return ids
}

/** pid -> CPU ticks and start tick from `cat /proc/[0-9]*\/stat` (the name in parentheses may hold spaces). */
export function procTicks(text: string): Map<number, { ticks: number; start: number }> {
  const out = new Map<number, { ticks: number; start: number }>()
  for (const line of text.split('\n')) {
    const close = line.lastIndexOf(')')
    if (close < 0) continue
    const f = line.slice(close + 2).split(' ')
    out.set(Number(line.slice(0, line.indexOf(' '))), { ticks: Number(f[11]) + Number(f[12]), start: Number(f[19]) })
  }
  return out
}

/** The node's read, everything in one ssh: sizes, two /proc stat reads half a second apart, ps, working directories, agent ids. */
export const NODE_READ = `nproc; head -1 /proc/meminfo; id -u; getconf CLK_TCK
echo @@; cat /proc/uptime; cat /proc/[0-9]*/stat 2>/dev/null
sleep 0.5
echo @@; cat /proc/uptime; cat /proc/[0-9]*/stat 2>/dev/null
echo @@; ps -eww -o ${PS_COLS},args=
echo @@; find /proc/[0-9]*/cwd -maxdepth 0 -printf '%h %l\\n' 2>/dev/null
echo @@; grep -ao 'PASEO_AGENT_ID=[0-9A-Za-z-]*' /proc/[0-9]*/environ 2>/dev/null
exit 0`

export interface Snap { machine: MachineId; host: string; uid: number; cores: number | null; memTotal: number | null; table: Raw[]; ids: Map<number, string>; cwd: Map<number, string> }

/** Linux ps %CPU is the lifetime average, so the CPU now comes from the two tick reads. */
export function parseNode(text: string, host: string): Snap {
  const [head, stat1, stat2, ps, cwds, envs] = text.split('@@\n')
  const [nproc, mem, uid, hz] = head.trim().split('\n')
  const up = (s: string) => Number(s.split(/\s+/)[0])
  const [a, b] = [procTicks(stat1), procTicks(stat2)]
  const dt = up(stat2) - up(stat1)
  const table = parsePs(ps).map(p => {
    const x = a.get(p.pid), y = b.get(p.pid)
    const now = x && y && x.start === y.start && dt > 0 ? ((y.ticks - x.ticks) / Number(hz) / dt) * 100 : p.cpu
    return { ...p, cpu: Math.round(Math.max(0, now) * 10) / 10 }
  })
  const cwd = new Map<number, string>()
  for (const l of (cwds ?? '').split('\n')) {
    const m = l.match(/^\/proc\/(\d+) (\/.*)$/)
    if (m) cwd.set(Number(m[1]), m[2])
  }
  const ids = new Map<number, string>()
  for (const l of (envs ?? '').split('\n')) {
    const m = l.match(/^\/proc\/(\d+)\/environ:PASEO_AGENT_ID=(\S+)$/)
    if (m) ids.set(Number(m[1]), m[2])
  }
  return {
    machine: host, host, uid: Number(uid), cores: Number(nproc) || null,
    memTotal: Number(mem?.match(/(\d+) kB/)?.[1] ?? 0) * 1024 || null, table, ids, cwd,
  }
}

/* ------------------------------------------------------------------ runner-pool runs */

/** A runner-pool lock file: the wrapper's pid, where it ran and what. The file keeps its last holder after the run ends. */
export interface Lock { file: string; pid: number; cwd: string; cmd: string }

/** Local token locks `tok<i>.lock` and node slot locks `remote-<host>-<i>.lock`. */
export const LOCK_FILE = /^(?:tok\d+|remote-.+-\d+)\.lock$/

export function parseLock(file: string, text: string): Lock | null {
  try {
    const j = JSON.parse(text)
    return typeof j.pid === 'number' ? { file, pid: j.pid, cwd: String(j.cwd ?? ''), cmd: String(j.cmd ?? '') } : null
  } catch {
    return null
  }
}

function readLocks(): Lock[] {
  const dir = process.env.RUNNER_POOL_DIR ?? join(homedir(), '.cache', 'runner-pool')
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter(f => LOCK_FILE.test(f))
    .map(f => { try { return parseLock(f, readFileSync(join(dir, f), 'utf8')) } catch { return null } })
    .filter((l): l is Lock => l != null)
}

/** A lock is live while its pid is a running runner-pool wrapper (a reused pid runs something else). */
export const liveWrapper = (l: Lock, table: Raw[]) => table.some(p => p.pid === l.pid && p.args.includes('runner-pool'))

export interface Root { id: string; kind: 'run' | 'leftover'; label: string; runKind: Kind; detail: string | null }

const project = (cwd: string) => basename(cwd) || cwd

/** The agent a process works for: the id in its own environment, else its nearest ancestor's. */
export function agentOf(pid: number, table: Raw[], ids: Map<number, string>, inherited: string | null): string | null {
  const parent = new Map(table.map(p => [p.pid, p.ppid]))
  const seen = new Set<number>()
  for (let cur: number | undefined = pid; cur != null && cur > 1 && !seen.has(cur); cur = parent.get(cur)) {
    seen.add(cur)
    const id = ids.get(cur)
    if (id && id !== inherited) return id
  }
  return null
}

/** Mac: each live wrapper roots its run; the run's agent is the wrapper's. */
export function macRuns(table: Raw[], locks: Lock[], agentName: (pid: number) => string | null): Map<number, Root> {
  const roots = new Map<number, Root>()
  for (const l of locks) {
    if (roots.has(l.pid) || !liveWrapper(l, table)) continue
    roots.set(l.pid, { id: `run:${l.pid}`, kind: 'run', label: project(l.cwd), runKind: kindOf(l.cmd), detail: agentName(l.pid) })
  }
  return roots
}

// The tools runner-pool's --reap looks for, matched on the program and its script only.
const RUNNER_POOL_PROC = /vitest|tinypool|jest-worker|playwright|pytest|pyright|\btsc\b|rustc|cargo|semgrep|trivy/

/**
 * runner-pool --reap's orphan: own, parent gone (ppid 1), a heavy tool, over 30 minutes old, not a watcher.
 * Here it must also have run in the directory of a run whose wrapper has exited, so it is that run's leftover.
 */
export function isMacLeftover(p: Raw, uid: number): boolean {
  const words = p.args.split(/\s+/)
  return p.ppid === 1 && p.uid === uid && p.elapsed > 1800 && RUNNER_POOL_PROC.test(words.slice(0, 2).join(' '))
    && !p.args.includes('runner-pool') && !words.some(w => w === 'watch' || w === '--watch' || w === '--watchAll')
}

export function macLeftovers(table: Raw[], uid: number, cwd: Map<number, string>, locks: Lock[]): Map<number, Root> {
  const ended = locks.filter(l => l.cwd && !liveWrapper(l, table))
  const roots = new Map<number, Root>()
  for (const p of table) {
    if (!isMacLeftover(p, uid)) continue
    const dir = cwd.get(p.pid)
    const l = dir ? ended.find(x => dir === x.cwd || dir.startsWith(`${x.cwd}/`)) : undefined
    if (l) roots.set(p.pid, { id: `left:${project(l.cwd)}`, kind: 'leftover', label: project(l.cwd), runKind: kindOf(l.cmd), detail: null })
  }
  return roots
}

const SLOT = /\/\.cache\/runner-pool-remote\/([^/]+)\/slot(\d+)(?:\/|$)/

/**
 * Node: a remote run is the tree whose working directory is a slot directory. It is live while the Mac's
 * remote-<host>-<slot>.lock is held by a running wrapper for that project; otherwise the tree is left over once orphaned.
 */
export function nodeRoots(node: Snap, locks: Lock[], macTable: Raw[], agentName: (pid: number) => string | null): Map<number, Root> {
  const byPid = new Map(node.table.map(p => [p.pid, p]))
  const roots = new Map<number, Root>()
  for (const p of node.table) {
    const m = node.cwd.get(p.pid)?.match(SLOT)
    if (!m || node.cwd.get(p.ppid)?.match(SLOT)?.[0] === m[0]) continue // only the top of each slot tree
    const [, repo, slot] = m
    const l = locks.find(x => x.file === `remote-${node.host}-${slot}.lock` && x.cwd.split('/').includes(repo))
    if (l && liveWrapper(l, macTable)) {
      roots.set(p.pid, { id: `run:slot${slot}`, kind: 'run', label: repo, runKind: kindOf(l.cmd), detail: agentName(l.pid) })
      continue
    }
    const parent = byPid.get(p.ppid)
    const orphaned = p.ppid <= 1 || /^(?:\/\S*\/)?(?:systemd|init)\b/.test(parent?.args ?? '')
    if (orphaned) roots.set(p.pid, { id: `left:${repo}/slot${slot}`, kind: 'leftover', label: repo, runKind: kindOf(l?.cmd ?? p.args), detail: null })
  }
  return roots
}

/* ------------------------------------------------------------------ grouping */

const SYSTEM = ['/System/', '/usr/libexec/', '/usr/sbin/', '/sbin/', '/Library/Apple/', '/Library/PrivilegedHelperTools/']
const PASEO_APP = '/Applications/Paseo.app/'
const ORDER: Record<GroupKind, number> = { agent: 0, run: 0, leftover: 0, paseo: 1, os: 2, other: 3 }

export interface Ctx {
  uid: number
  linux: boolean
  /** This plugin's own pid on the Mac: it and its ancestors are Paseo. */
  selfPid: number | null
  inherited: string | null
  roots: Map<number, Root>
  agents: Map<string, { title: string; provider: string }>
}

export interface Classified { groupOf: Map<number, string>; guards: Map<number, Guard | null>; groups: Group[]; daemon: number | null }

/** The Paseo daemon: the nearest ancestor of this plugin called that, else its parent. */
export function daemonOf(table: Raw[], self: number | null): number | null {
  if (self == null) return null
  const byPid = new Map(table.map(p => [p.pid, p]))
  for (let p = byPid.get(self); p && p.pid > 1; p = byPid.get(p.ppid)) if (/^Paseo Daemon\b/.test(shortName(p.args))) return p.pid
  return byPid.get(self)?.ppid ?? null
}

/**
 * Who each process works for, nearest evidence first: a runner-pool run or its leftovers (closest root up the chain),
 * then an agent (the id in its environment or an ancestor's), then Paseo (this plugin's chain, the daemon's tree,
 * the app), then the OS (another user's, or a system binary or kernel thread), else other.
 */
export function classify(table: Raw[], ids: Map<number, string>, ctx: Ctx): Classified {
  const byPid = new Map(table.map(p => [p.pid, p]))
  const chain = (pid: number) => {
    const out: Raw[] = []
    for (let p = byPid.get(pid); p && !out.includes(p); p = byPid.get(p.ppid)) {
      out.push(p)
      if (p.pid <= 1) break
    }
    return out
  }
  const daemon = ctx.linux ? null : daemonOf(table, ctx.selfPid)
  const selfChain = new Set(ctx.selfPid == null ? [] : chain(ctx.selfPid).map(p => p.pid).filter(p => p > 1))
  const metas = new Map<string, Omit<Group, 'cores' | 'rss' | 'count' | 'top' | 'targets'>>()
  const members = new Map<string, Raw[]>()
  const groupOf = new Map<number, string>()
  const guards = new Map<number, Guard | null>()

  for (const p of table) {
    const up = chain(p.pid)
    const root = up.map(x => ctx.roots.get(x.pid)).find(Boolean)
    const agent = root ? null : up.map(x => ids.get(x.pid)).find(x => x && x !== ctx.inherited)
    let id: string
    if (root) {
      id = root.id
      metas.set(id, { id, kind: root.kind, label: root.label, detail: root.detail, runKind: root.runKind })
    } else if (agent) {
      id = `agent:${agent}`
      const a = ctx.agents.get(agent)
      metas.set(id, { id, kind: 'agent', label: a?.title ?? '', detail: a?.provider ?? null, runKind: null })
    } else if (!ctx.linux && (up.some(x => selfChain.has(x.pid) || x.pid === daemon) || p.args.startsWith(PASEO_APP))) {
      id = 'paseo'
      metas.set(id, { id, kind: 'paseo', label: 'Paseo', detail: null, runKind: null })
    } else if (p.uid !== ctx.uid || (ctx.linux ? p.pid <= 2 || p.ppid === 2 : SYSTEM.some(s => p.args.startsWith(s)))) {
      id = 'os'
      metas.set(id, { id, kind: 'os', label: ctx.linux ? 'Linux' : 'macOS', detail: null, runKind: null })
    } else {
      id = 'other'
      metas.set(id, { id, kind: 'other', label: '', detail: null, runKind: null })
    }
    groupOf.set(p.pid, id)
    if (!members.has(id)) members.set(id, [])
    members.get(id)!.push(p)
    guards.set(p.pid,
      p.pid <= 1 || (ctx.linux && (p.pid === 2 || p.ppid === 2)) ? 'init'
        : p.uid !== ctx.uid ? 'user'
          : id === 'paseo' || selfChain.has(p.pid) ? 'paseo'
            // the connection this dashboard reads the node through
            : (ctx.linux ? /^sshd\b/.test(p.args) : /^ssh: .*runner-pool-/.test(p.args)) ? 'link' : null)
  }

  const groups = [...metas.values()].map(m => {
    const ps = members.get(m.id)!
    return {
      ...m,
      cores: ps.reduce((n, p) => n + p.cpu, 0) / 100,
      rss: ps.reduce((n, p) => n + p.rss, 0),
      count: ps.length,
      top: [...ps].sort((a, b) => b.cpu - a.cpu || b.rss - a.rss).slice(0, 3).map(p => ({ pid: p.pid, name: shortName(p.args), cpu: p.cpu, rss: p.rss })),
      targets: m.kind === 'leftover' ? ps.map(p => ({ pid: p.pid, started: p.started })) : [],
    }
  }).sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || b.cores - a.cores || b.rss - a.rss)
  return { groupOf, guards, groups, daemon }
}

export function toProcs(table: Raw[], c: Classified): Proc[] {
  return table.map(p => ({
    pid: p.pid, ppid: p.ppid, cpu: p.cpu, rss: p.rss, elapsed: p.elapsed, started: p.started,
    avg: p.cpuSec != null && p.elapsed > 0 ? Math.round((p.cpuSec / p.elapsed) * 1000) / 10 : null,
    name: shortName(p.args), args: p.args, group: c.groupOf.get(p.pid) ?? 'other', guard: c.guards.get(p.pid) ?? null,
  }))
}

/** Query (name, command, pid or group), group filter, sort and limit, as the table asks. */
export function view(procs: Proc[], groups: Group[], { sort, query, group, limit }: Omit<ListInput, 'machine'>) {
  const label = new Map(groups.map(g => [g.id, `${g.label} ${g.detail ?? ''}`.toLowerCase()]))
  const q = query.trim().toLowerCase()
  const hits = procs.filter(p => (!group || p.group === group)
    && (!q || p.name.toLowerCase().includes(q) || p.args.toLowerCase().includes(q) || String(p.pid) === q || label.get(p.group)?.includes(q)))
  const val = (p: Proc): number | string =>
    sort.key === 'name' ? p.name.toLowerCase() : sort.key === 'group' ? label.get(p.group) ?? '' : sort.key === 'avg' ? p.avg ?? -1 : p[sort.key]
  hits.sort((a, b) => {
    const [x, y] = [val(a), val(b)]
    const d = typeof x === 'string' ? x.localeCompare(y as string) : x - (y as number)
    return (sort.desc ? -d : d) || b.cpu - a.cpu || a.pid - b.pid
  })
  return { procs: hits.slice(0, limit), matched: hits.length }
}

/* ------------------------------------------------------------------ reading */

function run(cmd: string, args: string[], timeout = 10_000, tolerant = false): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) =>
      // ps exits 1 when a process it was asked about has gone, and still prints the rest
      (err && !(tolerant && stdout) ? reject(err) : resolve(stdout))))
}

const macPs = async () => parsePs(await run('/bin/ps', ['-Aww', '-o', `${PS_COLS},command=`]))
const macIds = async (pids?: number[]) =>
  parseAgentIds(await run('/bin/ps', ['-wwE', '-o', 'pid=,command=', ...(pids ? ['-p', pids.join(',')] : ['-A'])], 10_000, true))

/** A Mac process's working directory, or nothing when lsof cannot say. */
async function macCwd(pid: number): Promise<string | null> {
  const out = await run('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-p', String(pid), '-Fn'], 3_000, true).catch(() => '')
  return out.split('\n').find(l => l.startsWith('n'))?.slice(1) ?? null
}

async function snapMac(withIds: boolean): Promise<Snap> {
  const [table, ids] = await Promise.all([macPs(), withIds ? macIds() : new Map<number, string>()])
  return { machine: 'mac', host: 'this Mac', uid: process.getuid?.() ?? -1, cores: cpus().length, memTotal: totalmem(), table, ids, cwd: new Map() }
}

async function snapNode(host: string): Promise<Snap> {
  return parseNode(await run('ssh', [...SSH, host, NODE_READ], 15_000), host)
}

type Paseo = PluginHandlerContext['paseo']

/** Agent titles and providers from the daemon; an empty map (and a note) when it cannot say. */
async function agentDirectory(paseo: Paseo | null, notes: string[]) {
  const out = new Map<string, { title: string; provider: string }>()
  if (!paseo) return out
  try {
    // shortcut: one page of 200 (background agents included); page on when one daemon runs more agents than that.
    const page = await paseo.agents.list({ includeBackground: true, page: { limit: 200 } } as Parameters<Paseo['agents']['list']>[0])
    for (const e of (page.entries ?? []) as { agent?: Record<string, unknown> }[]) {
      const a = (e.agent ?? e) as Record<string, unknown>
      if (a.id) out.set(String(a.id), { title: String(a.title ?? ''), provider: String(a.provider ?? '').split('/')[0] })
    }
  } catch (e) {
    notes.push(`agents: ${(e as Error).message.slice(0, 120)}`)
  }
  return out
}

/** The host to ssh to for a machine the client names: only a node in the node file, never a host the client makes up. */
export function hostOf(machine: MachineId): string {
  if (!nodeHosts().includes(machine)) throw new Error(`${machine} is not a configured node`)
  return machine
}

/** Everything the list, explain, signal and reap need, read fresh: the machine, the runs on it, and who owns what. */
export async function survey(machine: MachineId, paseo: Paseo | null, notes: string[] = []) {
  const onNode = machine !== 'mac'
  const locks = readLocks()
  const [snap, mac, agents] = await Promise.all([
    onNode ? snapNode(hostOf(machine)) : snapMac(true),
    onNode ? macPs() : null,
    agentDirectory(paseo, notes),
  ])
  const macTable = mac ?? snap.table
  const wrapperIds = !onNode ? snap.ids
    : await macIds(locks.filter(l => liveWrapper(l, macTable)).map(l => l.pid)).catch(() => new Map<number, string>())
  const agentName = (pid: number) => {
    const id = agentOf(pid, macTable, wrapperIds, process.env.PASEO_AGENT_ID ?? null)
    return id ? (agents.get(id)?.title || null) : null
  }
  let roots: Map<number, Root>
  if (!onNode) {
    for (const p of snap.table) if (isMacLeftover(p, snap.uid)) snap.cwd.set(p.pid, (await macCwd(p.pid)) ?? '')
    roots = new Map([...macRuns(snap.table, locks, agentName), ...macLeftovers(snap.table, snap.uid, snap.cwd, locks)])
  } else {
    roots = nodeRoots(snap, locks, macTable, agentName)
  }
  const c = classify(snap.table, snap.ids, {
    uid: snap.uid, linux: onNode, selfPid: onNode ? null : process.pid,
    inherited: process.env.PASEO_AGENT_ID ?? null, roots, agents,
  })
  return { snap, c, macTable }
}

/* ------------------------------------------------------------------ handlers */

export async function listProcs(input: ListInput, { paseo }: PluginHandlerContext): Promise<ProcList> {
  const notes: string[] = []
  const empty = { groups: [], procs: [], matched: 0, total: 0, cores: null, memTotal: null }
  try {
    const { snap, c } = await survey(input.machine, paseo, notes)
    return { machine: input.machine, host: snap.host, online: true, error: null, cores: snap.cores, memTotal: snap.memTotal,
      groups: c.groups, ...view(toProcs(snap.table, c), c.groups, input), total: snap.table.length, notes, nodes: nodeHosts() }
  } catch (e) {
    return { machine: input.machine, host: input.machine === 'mac' ? 'this Mac' : input.machine, online: false, error: (e as Error).message.slice(0, 200), notes, nodes: nodeHosts(), ...empty }
  }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
/** machine:pid:start of processes sent TERM, so KILL can follow only an ignored TERM. */
const termed = new Map<string, number>()

async function send(machine: MachineId, pid: number, sig: 'TERM' | 'KILL') {
  if (machine === 'mac') process.kill(pid, sig === 'KILL' ? 'SIGKILL' : 'SIGTERM')
  else await run('ssh', [...SSH, hostOf(machine), `kill -s ${sig} ${Math.trunc(pid)}`])
}

async function stillThere(machine: MachineId, pid: number, started: string) {
  const table = machine === 'mac' ? await macPs() : (await snapNode(hostOf(machine))).table
  return table.some(p => p.pid === pid && p.started === started)
}

/**
 * Why a signal must not be sent, or null when it may: the process is gone, its pid now names another process
 * (start time or command differ from what the client saw), it is protected, or it is a KILL before any TERM.
 */
export function vet(p: Raw | undefined, want: { started: string; args: string; signal: 'TERM' | 'KILL' }, guard: Guard | null, termedBefore: boolean): SignalOutput['outcome'] | null {
  if (!p) return 'gone'
  if (p.started !== want.started || p.args !== want.args) return 'changed'
  if (guard) return 'protected'
  if (want.signal === 'KILL' && !termedBefore) return 'needs-term'
  return null
}

/** A leftover may be stopped while it is the same process, still in a leftover group, and not protected. */
export function reapable(t: { pid: number; started: string }, table: Raw[], c: Classified): boolean {
  const p = table.find(x => x.pid === t.pid && x.started === t.started)
  return !!p && c.groups.some(g => g.kind === 'leftover' && g.id === c.groupOf.get(p.pid)) && !c.guards.get(p.pid)
}

/** Re-reads the machine, checks the pid is still the process the client saw and may be stopped, then signals it. */
export async function signalProc({ machine, pid, started, args, signal }: SignalInput): Promise<SignalOutput> {
  const done = (outcome: SignalOutput['outcome'], guard: Guard | null = null, error: string | null = null) => ({ outcome, guard, error })
  try {
    const { snap, c } = await survey(machine, null)
    const key = `${machine}:${pid}:${started}`
    for (const [k, at] of termed) if (Date.now() - at > 3_600_000) termed.delete(k)
    const g = c.guards.get(pid) ?? null
    const refused = vet(snap.table.find(x => x.pid === pid), { started, args, signal }, g, termed.has(key))
    if (refused) return done(refused, refused === 'protected' ? g : null)
    await send(machine, pid, signal)
    if (signal === 'TERM') termed.set(key, Date.now())
    await sleep(600)
    return done((await stillThere(machine, pid, started)) ? 'still-running' : 'exited')
  } catch (e) {
    return done('failed', null, (e as Error).message.slice(0, 200))
  }
}

/** Sends TERM to each listed process that is still the same process and still a leftover of an ended run. */
export async function reapProcs({ machine, targets }: { machine: MachineId; targets: { pid: number; started: string }[] }): Promise<ReapOutput> {
  const { snap, c } = await survey(machine, null)
  const sent: typeof targets = []
  let skipped = 0
  for (const t of targets) {
    if (!reapable(t, snap.table, c)) { skipped++; continue }
    try { await send(machine, t.pid, 'TERM'); sent.push(t) } catch { skipped++ }
  }
  if (sent.length) await sleep(600)
  const table = sent.length ? (machine === 'mac' ? await macPs() : (await snapNode(hostOf(machine))).table) : []
  const still = sent.filter(t => table.some(p => p.pid === t.pid && p.started === t.started)).length
  return { stopped: sent.length - still, still, skipped }
}

export async function explainProc({ machine, pid }: { machine: MachineId; pid: number }, { paseo }: PluginHandlerContext): Promise<Verdict> {
  const { snap, c } = await survey(machine, paseo)
  const p = snap.table.find(x => x.pid === pid)
  const g = c.groups.find(x => x.id === c.groupOf.get(pid))
  if (!p || !g) {
    return { found: false, pid, name: '', args: '', kind: 'other', state: 'steady', concern: 'none', owner: null, detail: null, runKind: null,
      leftTree: false, parent: null, children: 0, cpu: 0, avg: null, rss: 0, elapsed: 0, ceiling: null, guard: null }
  }
  return explainOf(p, g, snap.table, c)
}

/** The verdict from evidence already read: state from CPU now against its lifetime, and where it sits in its owner's tree. */
export function explainOf(p: Raw, g: Group, table: Raw[], c: Classified): Verdict {
  const [proc] = toProcs([p], c)
  const byPid = new Map(table.map(x => [x.pid, x]))
  // An agent's process normally sits under the agent, a child of the daemon; reparented to launchd, it no longer does.
  let inTree = false
  for (let x: Raw | undefined = p, n = 0; x && x.pid > 1 && n < 64; x = byPid.get(x.ppid), n++) if (x.ppid === c.daemon) inTree = true
  const leftTree = g.kind === 'agent' && c.daemon != null && !inTree
  const s = stateOf(proc)
  const parent = byPid.get(p.ppid)
  return {
    found: true, pid: p.pid, name: proc.name, args: p.args, kind: g.kind, state: s, concern: concernOf(s, g.kind, leftTree),
    owner: g.label || null, detail: g.detail, runKind: g.runKind, leftTree,
    parent: parent && parent.pid > 1 ? shortName(parent.args) : null,
    children: table.filter(x => x.ppid === p.pid).length,
    cpu: p.cpu, avg: proc.avg, rss: p.rss, elapsed: p.elapsed,
    ceiling: s === 'recent-burst' && p.cpuSec != null ? p.cpuSec / (p.cpu / 100) : null,
    guard: proc.guard,
  }
}
