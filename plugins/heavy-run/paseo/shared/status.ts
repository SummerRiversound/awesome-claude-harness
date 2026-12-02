import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'

const run = z.object({ tokens: z.number().nullable(), held: z.number().nullable(), cmd: z.string().nullable(), cwd: z.string().nullable(), since: z.string().nullable() })
const logged = z.object({
  start: z.string(), host: z.string(), tokens: z.number(), waited: z.number(), ran: z.number(), code: z.number(),
  cmd: z.string(), cwd: z.string(), note: z.string().nullable(),
})

export const statusView = z.object({
  mac: z.object({ cores: z.number(), tokens: z.number(), used: z.number(), load: z.array(z.number()), memFree: z.number().nullable(), holders: z.array(run), waiting: z.array(run) }).nullable(),
  remote: z.object({ host: z.string(), slots: z.number(), running: z.array(run), down: z.boolean(), load: z.array(z.number()).nullable(), cores: z.number().nullable() }).nullable(),
  recent: z.array(logged),
  hour: z.object({ runs: z.number(), onNode: z.number(), fellBack: z.number(), medianWait: z.number().nullable() }),
  error: z.string().nullable(),
})
export type StatusView = z.infer<typeof statusView>
export type LoggedRun = z.infer<typeof logged>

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
