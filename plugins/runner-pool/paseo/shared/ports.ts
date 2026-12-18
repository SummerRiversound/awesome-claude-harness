import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'
import { group, guard, machineId } from './processes'

/** Who can reach a port: any interface, one interface's address, or this machine only. */
export const scope = z.enum(['public', 'lan', 'local'])

export const portRow = z.object({
  /** proto:port:pid, stable across reads. */
  key: z.string(),
  port: z.number(),
  proto: z.enum(['tcp', 'udp']),
  scope,
  /** Every address the process listens on for this port (IPv4 and IPv6 collapse into one row). */
  addrs: z.array(z.string()),
  /** Null when the socket's process cannot be read (another user's, or the system's). */
  pid: z.number().nullable(),
  name: z.string().nullable(),
  args: z.string().nullable(),
  /** ps start time, which a stop must still match. */
  started: z.string().nullable(),
  elapsed: z.number().nullable(),
  /** The owner group from the Processes tab's grouping. */
  group: z.string().nullable(),
  guard: guard.nullable(),
  /** The container that publishes this port. */
  container: z.object({ id: z.string(), name: z.string(), project: z.string().nullable() }).nullable(),
  /** An ssh remote forward: this Mac's port carried to a node ('to'), or a node's listener carrying the Mac's ('from'). */
  forward: z.object({ dir: z.enum(['to', 'from']), host: z.string(), container: z.string().nullable() }).nullable(),
})

export const portList = z.object({
  machine: machineId,
  host: z.string(),
  online: z.boolean(),
  error: z.string().nullable(),
  /** The read ran out of time: worth another try, unlike a missing tool. */
  timedOut: z.boolean().optional(),
  rows: z.array(portRow),
  groups: z.array(group),
  /** Sockets whose process this account cannot see (Linux: another user's; macOS lists only your own). */
  unattributed: z.number(),
  /** A tool the read needs and did not find (`ss`). */
  missing: z.string().nullable(),
  notes: z.array(z.string()),
  nodes: z.array(z.string()),
})

export type Scope = z.infer<typeof scope>
export type PortRow = z.infer<typeof portRow>
export type PortList = z.infer<typeof portList>

export const portListRpc = defineRpc({ name: 'ports.list', input: z.object({ machine: machineId }), output: portList })

const RANK: Record<Scope, number> = { public: 2, lan: 1, local: 0 }
export const wider = (a: Scope, b: Scope): Scope => (RANK[a] >= RANK[b] ? a : b)

/** From the bind address: every interface (`*`, `0.0.0.0`, `::`), loopback, or one interface's address. */
export function scopeOf(addr: string): Scope {
  const a = addr.replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  if (a === '*' || a === '0.0.0.0' || a === '::') return 'public'
  if (a.startsWith('127.') || a === '::1' || a === 'localhost' || a.startsWith('::ffff:127.')) return 'local'
  return 'lan'
}

/** Ports a browser on this machine can open: http on TCP, reachable through localhost. */
export const urlOf = (r: Pick<PortRow, 'proto' | 'port' | 'addrs'>) =>
  r.proto === 'tcp' && r.addrs.some(a => scopeOf(a) !== 'lan') ? `http://localhost:${r.port}` : null
