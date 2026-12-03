import { execFile } from 'node:child_process'
import type { PluginHandlerContext } from '@getpaseo/plugin/server'
import type { Container } from '../shared/docker'
import { type PortList, type PortRow, type Scope, scopeOf, wider } from '../shared/ports'
import type { MachineId } from '../shared/processes'
import { runningContainers, sh } from './docker'
import { nodeHosts } from './metrics'
import { type Classified, type Raw, shortName, survey } from './processes'

export interface Sock { pid: number | null; proto: 'tcp' | 'udp'; addr: string; port: number }

/** `lsof -nP -i… -FpPtn`: a `p<pid>` line, then per socket `P<TCP|UDP>` and `n<addr:port>` (`->peer` when connected). */
export function parseLsof(text: string): Sock[] {
  const out: Sock[] = []
  let pid: number | null = null
  let proto = ''
  for (const l of text.split('\n')) {
    const v = l.slice(1)
    if (l[0] === 'p') pid = Number(v)
    else if (l[0] === 'P') proto = v.toLowerCase()
    else if (l[0] === 'n' && !v.includes('->')) { // a connected UDP socket talks to one peer; it listens for nobody
      const m = v.match(/^(.*):(\d+)$/)
      if (m && pid != null && (proto === 'tcp' || proto === 'udp')) out.push({ pid, proto, addr: m[1], port: Number(m[2]) })
    }
  }
  return out
}

/** `ss -H -lntup`: netid, state, queues, local, peer, then `users:(("name",pid=N,fd=N))` for sockets this account may read. */
export function parseSs(text: string): Sock[] {
  const out: Sock[] = []
  for (const line of text.split('\n')) {
    const [proto, , , , local, , ...rest] = line.trim().split(/\s+/)
    const m = local?.match(/^(.*):(\d+)$/)
    if (!m || (proto !== 'tcp' && proto !== 'udp')) continue
    const pid = rest.join(' ').match(/pid=(\d+)/)
    out.push({ pid: pid ? Number(pid[1]) : null, proto, addr: m[1], port: Number(m[2]) })
  }
  return out
}

export interface Listener { key: string; pid: number | null; proto: 'tcp' | 'udp'; port: number; addrs: string[]; scope: Scope }

/** One row per process and port: its IPv4 and IPv6 binds collapse, the row taking the widest scope. */
export function collapse(socks: Sock[]): Listener[] {
  const out = new Map<string, Listener>()
  for (const s of socks) {
    const key = `${s.proto}:${s.port}:${s.pid ?? '-'}`
    const had = out.get(key)
    if (!had) out.set(key, { key, pid: s.pid, proto: s.proto, port: s.port, addrs: [s.addr], scope: scopeOf(s.addr) })
    else if (!had.addrs.includes(s.addr)) { had.addrs.push(s.addr); had.scope = wider(had.scope, scopeOf(s.addr)) }
  }
  return [...out.values()].sort((a, b) => a.port - b.port || a.proto.localeCompare(b.proto))
}

// ssh options that take a value; the first other bare word is the host.
const SSH_VALUE = /^-[BbcDEeFIiJLlmOoPpQSWw]$/

/** ssh processes on the Mac carrying `-R [bind:]port:host:hostport` (runner-pool forwards Docker ports to a node so), with that node. */
export function forwardsIn(table: Pick<Raw, 'args'>[]): { port: number; host: string }[] {
  const out: { port: number; host: string }[] = []
  for (const p of table) {
    const w = p.args.split(/\s+/)
    if (!/(?:^|\/)ssh$/.test(w[0])) continue
    const ports: number[] = []
    let host: string | null = null
    for (let i = 1; i < w.length && !host; i++) {
      if (w[i] === '-R') {
        const parts = (w[++i] ?? '').split(':')
        const port = Number(parts.length === 4 ? parts[1] : parts[0])
        if (port) ports.push(port)
      } else if (SSH_VALUE.test(w[i])) i++
      else if (!w[i].startsWith('-')) host = w[i]
    }
    if (host) for (const port of ports) out.push({ port, host })
  }
  return out
}

export interface RowsIn {
  machine: MachineId
  socks: Sock[]
  table: Raw[]
  c: Classified
  /** This machine's running containers. */
  containers: Container[]
  /** The Mac's forwards to nodes. */
  forwards: { port: number; host: string }[]
  /** The Mac's running containers, to name what a node's forward carries. */
  macContainers: Container[]
}

const publisher = (list: Container[], port: number, proto: string) => list.find(c => c.ports.some(p => p.host === port && p.proto === proto))

/** Each listener with its process, owner group, the container that publishes it, and the forward it is part of. */
export function rowsOf({ machine, socks, table, c, containers, forwards, macContainers }: RowsIn): PortRow[] {
  const byPid = new Map(table.map(p => [p.pid, p]))
  return collapse(socks).map(l => {
    const p = l.pid != null ? byPid.get(l.pid) : undefined
    const ctr = publisher(containers, l.port, l.proto)
    const f = l.proto !== 'tcp' ? undefined : machine === 'mac'
      ? forwards.find(x => x.port === l.port)
      : forwards.find(x => x.host === machine && x.port === l.port)
    const carried = f ? publisher(machine === 'mac' ? containers : macContainers, l.port, 'tcp') : undefined
    return {
      key: l.key, port: l.port, proto: l.proto, scope: l.scope, addrs: l.addrs, pid: l.pid,
      name: p ? shortName(p.args) : null, args: p?.args ?? null, started: p?.started ?? null, elapsed: p?.elapsed ?? null,
      group: p ? c.groupOf.get(p.pid) ?? null : null, guard: p ? c.guards.get(p.pid) ?? null : null,
      container: ctr ? { id: ctr.id, name: ctr.name, project: ctr.project } : null,
      forward: f ? { dir: machine === 'mac' ? 'to' : 'from', host: machine === 'mac' ? f.host : 'mac', container: carried?.name ?? null } : null,
    }
  })
}

/* ------------------------------------------------------------------ reading */

function lsof(args: string[]): Promise<string> {
  // lsof exits 1 when nothing matches
  return new Promise((resolve, reject) =>
    execFile('/usr/sbin/lsof', args, { timeout: 10_000, maxBuffer: 16 * 1024 * 1024 }, (err, out) => (err && !out && (err as { code?: unknown }).code !== 1 ? reject(err) : resolve(out))))
}

export const NODE_SS = 'command -v ss >/dev/null 2>&1 || { echo NO_SS; exit 0; }; ss -H -lntup'

async function sockets(machine: MachineId): Promise<{ socks: Sock[]; missing: string | null }> {
  if (machine === 'mac') {
    const [tcp, udp] = await Promise.all([lsof(['-nP', '-iTCP', '-sTCP:LISTEN', '-FpPtn']), lsof(['-nP', '-iUDP', '-FpPtn'])])
    return { socks: [...parseLsof(tcp), ...parseLsof(udp).filter(s => s.port > 0)], missing: null }
  }
  const out = await sh(machine, NODE_SS, 10_000)
  return out.trim() === 'NO_SS' ? { socks: [], missing: 'ss' } : { socks: parseSs(out), missing: null }
}

export async function listPorts({ machine }: { machine: MachineId }, { paseo }: PluginHandlerContext): Promise<PortList> {
  const notes: string[] = []
  try {
    const [{ snap, c, macTable }, { socks, missing }, containers] = await Promise.all([
      survey(machine, paseo, notes), sockets(machine), runningContainers(machine),
    ])
    const forwards = forwardsIn(macTable)
    const macContainers = machine !== 'mac' && forwards.some(f => f.host === machine) ? await runningContainers('mac') : []
    const rows = rowsOf({ machine, socks, table: snap.table, c, containers, forwards, macContainers })
    const used = new Set(rows.map(r => r.group))
    return {
      machine, host: snap.host, online: true, error: null, rows, groups: c.groups.filter(g => used.has(g.id)),
      unattributed: rows.filter(r => r.pid == null && !r.container && !r.forward).length, missing, notes, nodes: nodeHosts(),
    }
  } catch (e) {
    return { machine, host: machine === 'mac' ? 'this Mac' : machine, online: false, error: (e as Error).message.slice(0, 200), rows: [], groups: [], unattributed: 0, missing: null, notes, nodes: nodeHosts() }
  }
}
