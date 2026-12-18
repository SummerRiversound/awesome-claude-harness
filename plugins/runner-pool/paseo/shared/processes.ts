import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'
import { kind } from './status'

/** 'mac', or a configured node's ssh host (the server refuses any other). */
export const machineId = z.string().min(1).max(255)
export const sortKey = z.enum(['name', 'group', 'cpu', 'avg', 'rss', 'elapsed'])
/** Who a process works for: an agent, a runner-pool run, what a run left behind after its wrapper exited, Paseo, the OS, or nobody known. */
export const groupKind = z.enum(['agent', 'run', 'leftover', 'paseo', 'os', 'other'])
/** Why a process may not be stopped from here. */
export const guard = z.enum(['init', 'user', 'paseo', 'link'])

export const proc = z.object({
  pid: z.number(), ppid: z.number(),
  /** Now, 100 = one core. */
  cpu: z.number(),
  /** Over its whole life, same scale; null when ps gave no CPU time. */
  avg: z.number().nullable(),
  rss: z.number(),
  elapsed: z.number(),
  /** ps `lstart`, kept as text: with the pid it names one process, which a later signal must still match. */
  started: z.string(),
  name: z.string(),
  args: z.string(),
  group: z.string(),
  guard: guard.nullable(),
})

export const group = z.object({
  id: z.string(),
  kind: groupKind,
  label: z.string(),
  /** Agent: its provider; run or leftover: the project, and the agent that started it when known. */
  detail: z.string().nullable(),
  runKind: kind.nullable(),
  cores: z.number(),
  rss: z.number(),
  count: z.number(),
  top: z.array(z.object({ pid: z.number(), name: z.string(), cpu: z.number(), rss: z.number() })),
  /** Leftovers only: the processes a stop would signal, with the start time it must still match. */
  targets: z.array(z.object({ pid: z.number(), started: z.string() })),
})

export const procList = z.object({
  machine: machineId,
  host: z.string(),
  online: z.boolean(),
  error: z.string().nullable(),
  /** The read ran out of time: worth another try, unlike a missing tool. */
  timedOut: z.boolean().optional(),
  cores: z.number().nullable(),
  memTotal: z.number().nullable(),
  groups: z.array(group),
  procs: z.array(proc),
  /** Rows that match the query and group filter, before the limit. */
  matched: z.number(),
  total: z.number(),
  /** Something the list could not do, such as reading agent titles. */
  notes: z.array(z.string()),
  /** The configured nodes, in config order, for the machine picker. */
  nodes: z.array(z.string()),
})

export const listInput = z.object({
  machine: machineId,
  sort: z.object({ key: sortKey, desc: z.boolean() }),
  query: z.string().max(200),
  group: z.string().max(300).nullable(),
  limit: z.number().int().min(1).max(2000),
})

export const signalInput = z.object({
  machine: machineId,
  pid: z.number().int().positive(),
  started: z.string().max(64),
  args: z.string().max(65_536),
  signal: z.enum(['TERM', 'KILL']),
})
export const signalOutput = z.object({
  outcome: z.enum(['exited', 'still-running', 'gone', 'changed', 'protected', 'needs-term', 'failed']),
  guard: guard.nullable(),
  error: z.string().nullable(),
})

export const reapInput = z.object({ machine: machineId, targets: z.array(z.object({ pid: z.number().int().positive(), started: z.string().max(64) })).max(500) })
export const reapOutput = z.object({ stopped: z.number(), still: z.number(), skipped: z.number() })

export const state = z.enum(['just-started', 'recent-burst', 'sustained', 'memory-heavy', 'steady'])
export const concern = z.enum(['none', 'watch', 'act'])
export const verdict = z.object({
  found: z.boolean(),
  pid: z.number(), name: z.string(), args: z.string(),
  kind: groupKind, state, concern,
  /** The group's label (agent title, run kind and project) and its detail. */
  owner: z.string().nullable(), detail: z.string().nullable(), runKind: kind.nullable(),
  /** An agent's process whose chain no longer passes through that agent: closing the agent leaves it running. */
  leftTree: z.boolean(),
  parent: z.string().nullable(),
  children: z.number(),
  cpu: z.number(), avg: z.number().nullable(), rss: z.number(), elapsed: z.number(),
  /** Recent burst: the longest it can have run at today's rate, from the CPU time it has used. */
  ceiling: z.number().nullable(),
  guard: guard.nullable(),
})

export type MachineId = z.infer<typeof machineId>
export type SortKey = z.infer<typeof sortKey>
export type GroupKind = z.infer<typeof groupKind>
export type Guard = z.infer<typeof guard>
export type Proc = z.infer<typeof proc>
export type Group = z.infer<typeof group>
export type ProcList = z.infer<typeof procList>
export type ListInput = z.infer<typeof listInput>
export type SignalInput = z.infer<typeof signalInput>
export type SignalOutput = z.infer<typeof signalOutput>
export type ReapOutput = z.infer<typeof reapOutput>
export type Verdict = z.infer<typeof verdict>
export type State = z.infer<typeof state>
export type Concern = z.infer<typeof concern>

export const procListRpc = defineRpc({ name: 'processes.list', input: listInput, output: procList })
export const procSignalRpc = defineRpc({ name: 'processes.signal', input: signalInput, output: signalOutput })
export const procReapRpc = defineRpc({ name: 'processes.reap', input: reapInput, output: reapOutput })
export const procExplainRpc = defineRpc({ name: 'processes.explain', input: z.object({ machine: machineId, pid: z.number().int().positive() }), output: verdict })

const GB = 2 ** 30

/** How a process is behaving: young and busy, a burst after a quiet life, busy all along, holding memory while idle, or steady. */
export function stateOf(p: { cpu: number; avg: number | null; rss: number; elapsed: number }): State {
  const young = p.elapsed < 180
  if (young && p.cpu > 40) return 'just-started'
  if (p.cpu > 50 && !young) return p.avg != null && p.avg < p.cpu * 0.25 ? 'recent-burst' : 'sustained'
  if (p.rss > GB && p.cpu < 5) return 'memory-heavy'
  return 'steady'
}

/** Leftovers of an ended run are worth stopping; so is a load that has left its agent's tree. Load alone is worth watching. */
export function concernOf(s: State, kind: GroupKind, leftTree: boolean): Concern {
  if (kind === 'leftover') return 'act'
  const load = s === 'recent-burst' || s === 'sustained' || s === 'memory-heavy'
  if (leftTree && load) return 'act'
  return load ? 'watch' : 'none'
}

/**
 * Agents' palette slots: each starts at the slot its id hashes to and moves on past slots taken by the run kinds
 * on screen or an agent before it (by id), so a colour follows its agent and neighbours differ while slots last.
 */
export function agentSlots(groups: Pick<Group, 'id' | 'kind' | 'runKind'>[], slots: number): Map<string, number> {
  // The run kinds hold the palette's first five slots, in this order (client/kit KIND_COLOR).
  const kinds: Record<string, number> = { test: 0, check: 1, lint: 2, git: 3, other: 4 }
  const taken = new Set(groups.filter(g => g.kind === 'run').map(g => kinds[g.runKind ?? 'other']))
  const out = new Map<string, number>()
  for (const g of groups.filter(g => g.kind === 'agent').sort((a, b) => a.id.localeCompare(b.id))) {
    let i = [...g.id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % slots
    for (let n = 0; n < slots && taken.has(i); n++) i = (i + 1) % slots
    taken.add(i)
    out.set(g.id, i)
  }
  return out
}
