import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'

/** Memory in bytes. App, wired and compressed are what macOS calls them; Linux reports used and cached only. */
const memory = z.object({
  total: z.number(), used: z.number(), app: z.number().nullable(), wired: z.number().nullable(), compressed: z.number().nullable(),
  cached: z.number(), swapUsed: z.number(), swapTotal: z.number(),
  /** macOS: normal, warning or critical; null where the OS does not report it. */
  pressure: z.enum(['normal', 'warning', 'critical']).nullable(),
})

export const sample = z.object({
  t: z.number(),
  /** Share of all cores busy, 0..1. */
  cpu: z.number().nullable(),
  /** Per core, 0..1. */
  cores: z.array(z.number()).nullable(),
  load: z.array(z.number()).nullable(),
  memory: memory.nullable(),
})

export const machine = z.object({
  /** 'mac', or the node's ssh host. */
  id: z.string(),
  host: z.string(),
  online: z.boolean(),
  model: z.string().nullable(),
  coreCount: z.number().nullable(),
  uptime: z.number().nullable(),
  disk: z.object({ mount: z.string(), used: z.number(), total: z.number() }).nullable(),
  thermal: z.string().nullable(),
  history: z.array(sample),
})

export const range = z.enum(['3m', '15m', '1h'])
export const RANGE_MS: Record<z.infer<typeof range>, number> = { '3m': 180_000, '15m': 900_000, '1h': 3_600_000 }

export const metricsView = z.object({ now: z.number(), machines: z.array(machine) })
export type Sample = z.infer<typeof sample>
export type Memory = z.infer<typeof memory>
export type Machine = z.infer<typeof machine>
export type MetricsView = z.infer<typeof metricsView>
export type Range = z.infer<typeof range>

export const metricsRpc = defineRpc({ name: 'metrics.read', input: z.object({ range }), output: metricsView })

/** At most `points` samples covering `ms`: the average of each bucket, so a long range stays light to draw. */
/** Seconds between readings; the daemon samples at this pace. */
export const EVERY_MS = 5_000
const POINTS = 90

/** Columns a chart of this range holds once its history is full: one per reading, at most POINTS. */
export const columnsOf = (r: Range) => Math.min(POINTS, Math.round(RANGE_MS[r] / EVERY_MS))

export function downsample(history: Sample[], now: number, ms: number, points = POINTS): Sample[] {
  const kept = history.filter(s => s.t > now - ms)
  if (kept.length <= points) return kept
  const size = ms / points
  const buckets = new Map<number, Sample[]>()
  for (const s of kept) {
    const k = Math.min(points - 1, Math.floor((s.t - (now - ms) - 1) / size)) // (start, end] per bucket
    buckets.set(k, [...(buckets.get(k) ?? []), s])
  }
  const avg = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x != null)
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
  }
  return [...buckets.values()].map(group => {
    const last = group[group.length - 1]
    return { ...last, cpu: avg(group.map(g => g.cpu)) }
  })
}
