import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'

const logged = z.object({
  start: z.string(), host: z.string(), tokens: z.number(), waited: z.number(), ran: z.number(), code: z.number(),
  cmd: z.string(), cwd: z.string(), note: z.string().nullable(),
})

export const kind = z.enum(['check', 'test', 'lint', 'git', 'other'])

/** A guess in seconds, likely to long: a running run's time left, a waiting run's time to start. `over` when a
 * running run is past its long guess; `basis` is what the guess rests on (null: no run of its kind yet). */
export const eta = z.object({
  lo: z.number(), hi: z.number(), over: z.boolean(), basis: z.enum(['cmd', 'project', 'kind']).nullable(), n: z.number(),
  /** A running run's usual time (the median of its basis), so one past it can say how far past. */
  usual: z.number().optional(),
})

/** How far a running run is: from its output (`pytest`: its last percentage; `files`: vitest's finished test files
 * of `total`), else its time so far against its usual time (`time`). `pct` is 0..1. */
export const progress = z.object({
  done: z.number().nullable(), total: z.number().nullable(), pct: z.number(), basis: z.enum(['pytest', 'files', 'time']),
})

/** What runner-pool's vitest reporter keeps for a run: test files done, of total, failed; `updated` in epoch ms. */
export const fileCount = z.object({ done: z.number(), total: z.number(), failed: z.number(), updated: z.number() })

/** One run on the timeline, in epoch ms: queued, then started, then ended (now while it runs or waits). */
export const span = z.object({
  queued: z.number(), start: z.number(), end: z.number(), kind,
  state: z.enum(['done', 'running', 'waiting']),
  where: z.string(), // 'local' or the node's host; a waiting run has not been placed yet
  tokens: z.number().nullable(), code: z.number().nullable(), cmd: z.string(), cwd: z.string().nullable(), note: z.string().nullable(),
  /** The wrapper's pid and its lock's `since`, for a running or waiting run (what a cancel or stop names). */
  pid: z.number().nullable(), since: z.string().nullable(),
  /** A waiting run that may also take a free node slot. */
  node: z.boolean().optional(),
  eta: eta.nullable().optional(),
  /** The file a running run's output goes to, when its command redirects it. */
  log: z.string().nullable().optional(),
  /** Where a running vitest run's reporter keeps its file count: a path on this machine, or `<host>:<path>` on a node. */
  progressFile: z.string().nullable().optional(),
  /** A node run's file count as runner-pool read it in its node read, `updated` moved to this machine's clock. */
  progressNow: fileCount.nullable().optional(),
  progress: progress.nullable().optional(),
})

export const statusView = z.object({
  now: z.number(),
  /** `lane`: tokens only small runs may take. */
  mac: z.object({ cores: z.number(), tokens: z.number(), used: z.number(), load: z.number().nullable(), memFree: z.number().nullable(), lane: z.number().optional() }).nullable(),
  /** The configured nodes, in config order; empty when none. */
  nodes: z.array(z.object({ host: z.string(), slots: z.number(), down: z.boolean(), load: z.number().nullable(), cores: z.number().nullable() })),
  /** Running and waiting runs, and runs that ended in the last fifteen minutes. */
  spans: z.array(span),
  hour: z.object({ runs: z.number(), onNode: z.number(), fellBack: z.number(), medianWait: z.number().nullable() }),
  /** Why there is no status: runner-pool not found (`searched`: where it was looked for), or its --status failed
   * (`detail`: the raw message, shown small under the translated one). */
  error: z.object({ code: z.enum(['notInstalled', 'statusFailed']), detail: z.string().nullable(), searched: z.array(z.string()) }).nullable(),
})
export type StatusView = z.infer<typeof statusView>
export type LoggedRun = z.infer<typeof logged>
export type Kind = z.infer<typeof kind>
export type Span = z.infer<typeof span>
export type Eta = z.infer<typeof eta>
export type Progress = z.infer<typeof progress>
export type FileCount = z.infer<typeof fileCount>
export type NodeState = StatusView['nodes'][number]

export const statusRpc = defineRpc({ name: 'status.read', input: z.object({}), output: statusView })

/** Runs started in the last hour: how many, how many ran on a node, how many big checks stayed here
 * because of the nodes (its note says why), and the median wait of the runs that waited at all. */
export function hourSummary(runs: LoggedRun[], now: number): StatusView['hour'] {
  const since = now - 3_600_000
  const recent = runs.filter(r => Date.parse(r.start) >= since)
  const waits = recent.map(r => r.waited).filter(w => w >= 1).sort((a, b) => a - b)
  const mid = waits.length === 0 ? null : waits.length % 2 ? waits[(waits.length - 1) / 2] : (waits[waits.length / 2 - 1] + waits[waits.length / 2]) / 2
  return {
    runs: recent.length,
    onNode: recent.filter(r => r.host !== 'local').length,
    fellBack: recent.filter(r => r.host === 'local' && r.note !== null).length,
    medianWait: mid,
  }
}

/** Parses runs.jsonl text, skipping a torn or foreign line instead of failing the whole view. */
export function parseRuns(text: string): LoggedRun[] {
  const out: LoggedRun[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const r = logged.safeParse(JSON.parse(line))
      if (r.success) out.push(r.data)
    } catch {
      // a line cut by a concurrent trim
    }
  }
  return out
}
