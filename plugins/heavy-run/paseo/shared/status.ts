import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'

const logged = z.object({
  start: z.string(), host: z.string(), tokens: z.number(), waited: z.number(), ran: z.number(), code: z.number(),
  cmd: z.string(), cwd: z.string(), note: z.string().nullable(),
})

export const kind = z.enum(['check', 'test', 'lint', 'git', 'other'])

/** One run on the timeline, in epoch ms: queued, then started, then ended (now while it runs or waits). */
export const span = z.object({
  queued: z.number(), start: z.number(), end: z.number(), kind,
  state: z.enum(['done', 'running', 'waiting']),
  where: z.string(), // 'local' or the node's host; a waiting run has not been placed yet
  tokens: z.number().nullable(), code: z.number().nullable(), cmd: z.string(), cwd: z.string().nullable(), note: z.string().nullable(),
})

export const statusView = z.object({
  now: z.number(),
  mac: z.object({ cores: z.number(), tokens: z.number(), used: z.number(), load: z.number().nullable(), memFree: z.number().nullable() }).nullable(),
  remote: z.object({ host: z.string(), slots: z.number(), down: z.boolean(), load: z.number().nullable(), cores: z.number().nullable() }).nullable(),
  /** Load over cores, one sample per poll, the last ten minutes. */
  history: z.array(z.object({ t: z.number(), mac: z.number().nullable(), node: z.number().nullable() })),
  /** Running and waiting runs, and runs that ended in the last fifteen minutes. */
  spans: z.array(span),
  hour: z.object({ runs: z.number(), onNode: z.number(), fellBack: z.number(), medianWait: z.number().nullable() }),
  error: z.string().nullable(),
})
export type StatusView = z.infer<typeof statusView>
export type LoggedRun = z.infer<typeof logged>
export type Kind = z.infer<typeof kind>
export type Span = z.infer<typeof span>

export const statusRpc = defineRpc({ name: 'status.read', input: z.object({}), output: statusView })

/** Runs started in the last hour: how many, how many ran on the node, how many big checks stayed here
 * because of the node (its note says why), and the median wait of the runs that waited at all. */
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
