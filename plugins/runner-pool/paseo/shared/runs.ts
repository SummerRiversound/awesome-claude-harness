import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'
import { kind, type Kind, type LoggedRun } from './status'
import { kindOf } from './view'

export const runsRange = z.enum(['1h', '6h', '24h', '7d'])
export type RunsRange = z.infer<typeof runsRange>
const HOUR = 3_600_000
export const RUNS_RANGE: Record<RunsRange, { ms: number; bucket: number }> = {
  '1h': { ms: HOUR, bucket: 2 * 60_000 }, // 30 buckets
  '6h': { ms: 6 * HOUR, bucket: 10 * 60_000 }, // 36
  '24h': { ms: 24 * HOUR, bucket: 30 * 60_000 }, // 48
  '7d': { ms: 7 * 24 * HOUR, bucket: 4 * HOUR }, // 42
}

export const result = z.enum(['ok', 'failed', 'stopped'])
export type Result = z.infer<typeof result>

/** One finished run from the log, in epoch ms and seconds. `host` is 'local' (this Mac) or the node's ssh host. */
export const run = z.object({
  id: z.string(), kind, project: z.string(), host: z.string(),
  queued: z.number(), start: z.number(), end: z.number(), wait: z.number(), ran: z.number(),
  code: z.number(), result, note: z.string().nullable(), cmd: z.string(),
})
export type Run = z.infer<typeof run>

const total = z.object({ count: z.number(), ran: z.number(), wait: z.number(), failed: z.number() })
export const summary = z.object({
  overall: total.extend({ onNode: z.number(), waitP50: z.number().nullable(), waitP90: z.number().nullable() }),
  /** Buckets by queue time, oldest first; t is the bucket's start; `hosts` counts runs per host ('local' or a node). */
  buckets: z.array(z.object({
    t: z.number(), hosts: z.record(z.string(), z.number()), ok: z.number(), failed: z.number(), stopped: z.number(),
    waitP50: z.number().nullable(), waitP90: z.number().nullable(),
  })),
  kinds: z.array(total.extend({ kind })),
  projects: z.array(total.extend({ project: z.string() })),
  topWaits: z.array(z.string()),
})
export type Summary = z.infer<typeof summary>

/** `nodes`: the configured nodes in config order, which fixes their colours. */
export const runsView = z.object({ now: z.number(), from: z.number(), range: runsRange, runs: z.array(run), summary, nodes: z.array(z.string()), error: z.string().nullable() })
export type RunsView = z.infer<typeof runsView>

export const runsRpc = defineRpc({ name: 'runs.read', input: z.object({ range: runsRange }), output: runsView })

const target = z.object({ pid: z.number().int().positive(), since: z.string(), cmd: z.string() })
export type Target = z.infer<typeof target>
/** What a cancel or stop did; the client words it. */
export const outcome = z.object({
  outcome: z.enum(['cancelled', 'stopped', 'notWaiting', 'notRunning', 'ended', 'notWrapper', 'otherUser', 'failed']),
  pid: z.number(),
})
export type Outcome = z.infer<typeof outcome>
export const cancelRpc = defineRpc({ name: 'runs.cancel', input: target, output: outcome })
export const stopRpc = defineRpc({ name: 'runs.stop', input: target, output: outcome })

export const resultOf = (code: number): Result => (code === 0 ? 'ok' : code >= 128 ? 'stopped' : 'failed')

/** Logged runs queued at or after `from`, newest first. */
export function toRuns(logged: LoggedRun[], from: number): Run[] {
  const out: Run[] = []
  logged.forEach((r, i) => {
    const queued = Date.parse(r.start)
    if (Number.isNaN(queued) || queued < from) return
    const start = queued + r.waited * 1000
    out.push({
      id: `${queued}-${i}`, kind: kindOf(r.cmd), project: r.cwd, host: r.host,
      queued, start, end: start + r.ran * 1000, wait: r.waited, ran: r.ran, code: r.code, result: resultOf(r.code), note: r.note, cmd: r.cmd,
    })
  })
  return out.sort((a, b) => b.queued - a.queued)
}

/** Nearest-rank percentile (0..1) of unsorted values; null when there are none. */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))]
}

/** `machine`: hosts, 'local' for this Mac. */
export interface Filter { machine: string[]; kind: Kind[]; result: Result[]; project: string | null; q: string }
export const NO_FILTER: Filter = { machine: [], kind: [], result: [], project: null, q: '' }

/** Runs that pass every filter; an empty list in a filter means any. Search looks in the command, project and note. */
export function filterRuns(runs: Run[], f: Filter): Run[] {
  const q = f.q.trim().toLowerCase()
  return runs.filter(r =>
    (!f.machine.length || f.machine.includes(r.host)) && (!f.kind.length || f.kind.includes(r.kind)) &&
    (!f.result.length || f.result.includes(r.result)) && (f.project == null || r.project === f.project) &&
    (!q || `${r.cmd}\n${r.project}\n${r.note ?? ''}`.toLowerCase().includes(q)))
}

function totals<K extends string>(runs: Run[], key: (r: Run) => K) {
  const by = new Map<K, { count: number; ran: number; wait: number; failed: number }>()
  for (const r of runs) {
    const e = by.get(key(r)) ?? { count: 0, ran: 0, wait: 0, failed: 0 }
    e.count++; e.ran += r.ran; e.wait += r.wait; e.failed += r.result === 'ok' ? 0 : 1
    by.set(key(r), e)
  }
  return [...by].sort((a, b) => b[1].ran - a[1].ran)
}

/** Buckets over the range (ending at the bucket that holds `now`), totals per kind and project, the ten longest waits. */
export function summarize(runs: Run[], range: RunsRange, now: number): Summary {
  const { ms, bucket } = RUNS_RANGE[range]
  const end = Math.floor(now / bucket) * bucket + bucket
  const n = Math.round(ms / bucket)
  const first = end - n * bucket
  const buckets = Array.from({ length: n }, (_, i) => ({ t: first + i * bucket, runs: [] as Run[] }))
  for (const r of runs) {
    const i = Math.floor((r.queued - first) / bucket)
    if (i >= 0 && i < n) buckets[i].runs.push(r)
  }
  const waits = runs.map(r => r.wait)
  return {
    overall: {
      count: runs.length, ran: runs.reduce((s, r) => s + r.ran, 0), wait: waits.reduce((s, w) => s + w, 0),
      failed: runs.filter(r => r.result !== 'ok').length, onNode: runs.filter(r => r.host !== 'local').length,
      waitP50: percentile(waits, 0.5), waitP90: percentile(waits, 0.9),
    },
    buckets: buckets.map(({ t, runs: b }) => ({
      t, hosts: b.reduce<Record<string, number>>((m, r) => ({ ...m, [r.host]: (m[r.host] ?? 0) + 1 }), {}),
      ok: b.filter(r => r.result === 'ok').length, failed: b.filter(r => r.result === 'failed').length,
      stopped: b.filter(r => r.result === 'stopped').length,
      waitP50: percentile(b.map(r => r.wait), 0.5), waitP90: percentile(b.map(r => r.wait), 0.9),
    })),
    kinds: totals(runs, r => r.kind).map(([k, v]) => ({ kind: k, ...v })),
    projects: totals(runs, r => r.project).map(([p, v]) => ({ project: p, ...v })),
    topWaits: [...runs].sort((a, b) => b.wait - a.wait).slice(0, 10).filter(r => r.wait >= 1).map(r => r.id),
  }
}

/** Every host in the order its colour is given: this Mac, the configured nodes, then hosts only the log still names. */
export function hostOrder(nodes: string[], runs: Pick<Run, 'host'>[]): string[] {
  const out = ['local', ...nodes.filter(h => h !== 'local')]
  for (const r of runs) if (!out.includes(r.host)) out.push(r.host)
  return out
}
