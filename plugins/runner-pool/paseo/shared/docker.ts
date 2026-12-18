import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'
import { machineId } from './processes'

/** Docker's short or full container/image id: hex only, so it can sit in a command line. */
export const dockerId = z.string().regex(/^[0-9a-f]{12,64}$/)
/** Docker's container name rule; only ever compared, never put in a command. */
export const containerName = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,254}$/)

export const engine = z.enum(['running', 'stopped', 'missing'])
export const published = z.object({ host: z.number(), port: z.number(), proto: z.enum(['tcp', 'udp']), local: z.boolean() })
export const container = z.object({
  id: z.string(), name: z.string(), image: z.string(), state: z.string(), status: z.string(),
  /** Compose project, or `testcontainers` for a Testcontainers container; null for one started by hand. */
  project: z.string().nullable(),
  service: z.string().nullable(),
  ports: z.array(published),
  /** Seconds since it started (running) or since it exited, read from Docker's status words. */
  up: z.number().nullable(),
  ago: z.number().nullable(),
  exitCode: z.number().nullable(),
  health: z.string().nullable(),
  /** From `docker stats`: 100 = one core; bytes. Null while stopped. */
  cpu: z.number().nullable(),
  mem: z.number().nullable(),
  memLimit: z.number().nullable(),
})
export const image = z.object({
  id: z.string(), repo: z.string(), tag: z.string(), size: z.number(), since: z.string(), containers: z.number(), dangling: z.boolean(),
})
export const usageKind = z.enum(['images', 'containers', 'volumes', 'cache'])
export const usage = z.object({ kind: usageKind, size: z.number(), reclaimable: z.number(), total: z.number(), active: z.number() })

export const dockerView = z.object({
  machine: machineId,
  host: z.string(),
  online: z.boolean(),
  error: z.string().nullable(),
  /** The read ran out of time: worth another try, unlike a missing tool. */
  timedOut: z.boolean().optional(),
  engine,
  version: z.string().nullable(),
  /** The docker binary used, found on PATH or in a usual place. */
  bin: z.string().nullable(),
  /** macOS: the engine app installed (Docker, OrbStack or Rancher Desktop) that a start would open. */
  app: z.string().nullable(),
  containers: z.array(container),
  images: z.array(image),
  usage: z.array(usage),
  nodes: z.array(z.string()),
})

export const target = z.object({ machine: machineId, id: dockerId, name: containerName })
export const controlInput = target.extend({ action: z.enum(['start', 'stop', 'restart', 'remove']) })
export const actOutput = z.object({
  outcome: z.enum(['done', 'gone', 'changed', 'state', 'failed']),
  /** Bytes freed, where Docker says. */
  reclaimed: z.number().nullable(),
  error: z.string().nullable(),
})
export const logsOutput = z.object({ lines: z.array(z.string()), error: z.string().nullable() })
export const pruneInput = z.object({ machine: machineId, what: z.enum(['containers', 'images']) })

export type Engine = z.infer<typeof engine>
export type Published = z.infer<typeof published>
export type Container = z.infer<typeof container>
export type Image = z.infer<typeof image>
export type Usage = z.infer<typeof usage>
export type UsageKind = z.infer<typeof usageKind>
export type DockerView = z.infer<typeof dockerView>
export type ControlInput = z.infer<typeof controlInput>
export type ActOutput = z.infer<typeof actOutput>
export type Action = ControlInput['action']

export const dockerReadRpc = defineRpc({ name: 'docker.read', input: z.object({ machine: machineId }), output: dockerView })
export const dockerLogsRpc = defineRpc({ name: 'docker.logs', input: target, output: logsOutput })
export const dockerControlRpc = defineRpc({ name: 'docker.control', input: controlInput, output: actOutput })
export const dockerImageRemoveRpc = defineRpc({ name: 'docker.image.remove', input: z.object({ machine: machineId, id: dockerId }), output: actOutput })
export const dockerPruneRpc = defineRpc({ name: 'docker.prune', input: pruneInput, output: actOutput })
export const dockerEngineRpc = defineRpc({ name: 'docker.engine', input: z.object({}), output: actOutput })

/* ------------------------------------------------------------------ parsing Docker's words */

const UNIT: Record<string, number> = {
  B: 1, kB: 1e3, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, KiB: 2 ** 10, MiB: 2 ** 20, GiB: 2 ** 30, TiB: 2 ** 40,
}

/** "4.45MB", "23.47GiB", "3.109GB (28%)": Docker prints decimal units for disk and binary ones for memory. */
export function parseSize(s: string): number {
  const m = s.trim().match(/^([\d.]+)\s*([kKMGT]?i?B)\b/)
  return m ? Math.round(Number(m[1]) * (UNIT[m[2]] ?? 1)) : 0
}

/** "0.0.0.0:18091->80/tcp, 127.0.0.1:18090->80/tcp, [::]:18091->80/tcp, 9000/tcp": the host ports a container publishes. */
export function parsePorts(s: string): Published[] {
  const out = new Map<string, Published>()
  for (const part of s.split(/,\s*/)) {
    const m = part.trim().match(/^(.*):(\d+)(?:-(\d+))?->(\d+)(?:-\d+)?\/(tcp|udp)$/)
    if (!m) continue // exposed only, not published
    const ip = m[1].replace(/^\[|\]$/g, '')
    const local = ip.startsWith('127.') || ip === '::1'
    const [from, to, inner] = [Number(m[2]), Number(m[3] ?? m[2]), Number(m[4])]
    for (let h = from; h <= to && h - from < 64; h++) {
      const key = `${h}/${m[5]}`
      const had = out.get(key)
      out.set(key, { host: h, port: inner + (h - from), proto: m[5] as 'tcp' | 'udp', local: had ? had.local && local : local })
    }
  }
  return [...out.values()].sort((a, b) => a.host - b.host)
}

/** "k=v,k=v" as Docker's ps prints labels. */
export function parseLabels(s: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const kv of s.split(',')) {
    const i = kv.indexOf('=')
    if (i > 0) out.set(kv.slice(0, i), kv.slice(i + 1))
  }
  return out
}

const SPAN: Record<string, number> = { second: 1, minute: 60, hour: 3600, day: 86_400, week: 604_800, month: 2_592_000, year: 31_536_000 }

/** Docker's human duration ("Less than a second", "About a minute", "3 hours") in seconds. */
export function humanSeconds(s: string): number | null {
  if (/^less than a second$/i.test(s)) return 0
  const m = s.match(/^(about an?|\d+)\s+(second|minute|hour|day|week|month|year)s?$/i)
  return m ? (/^about/i.test(m[1]) ? 1 : Number(m[1])) * SPAN[m[2].toLowerCase()] : null
}

/** "Up 8 seconds (healthy)", "Exited (255) 23 hours ago", "Created". */
export function parseStatus(s: string): Pick<Container, 'up' | 'ago' | 'exitCode' | 'health'> {
  const up = s.match(/^Up (.+?)(?: \((healthy|unhealthy|health: starting|Paused)\))?$/)
  if (up) return { up: humanSeconds(up[1]), ago: null, exitCode: null, health: up[2] ?? null }
  const ex = s.match(/^Exited \((-?\d+)\) (.+) ago$/)
  if (ex) return { up: null, ago: humanSeconds(ex[2]), exitCode: Number(ex[1]), health: null }
  return { up: null, ago: null, exitCode: null, health: null }
}

const lines = (text: string) => text.split('\n').filter(l => l.trim().startsWith('{'))
const json = (l: string) => { try { return JSON.parse(l) as Record<string, string> } catch { return null } }

/** `docker ps -a --format json`, one object per line. */
export function parseContainers(text: string): Container[] {
  return lines(text).map(json).filter(Boolean).map(j => {
    const labels = parseLabels(j!.Labels ?? '')
    return {
      id: j!.ID, name: String(j!.Names ?? '').split(',')[0], image: j!.Image ?? '', state: j!.State ?? '', status: j!.Status ?? '',
      project: labels.get('com.docker.compose.project') ?? (labels.get('org.testcontainers') === 'true' ? 'testcontainers' : null),
      service: labels.get('com.docker.compose.service') ?? null,
      ports: parsePorts(j!.Ports ?? ''),
      ...parseStatus(j!.Status ?? ''),
      cpu: null, mem: null, memLimit: null,
    }
  })
}

/** `docker stats --no-stream --format json`, by short id. */
export function parseStats(text: string): Map<string, { cpu: number; mem: number; memLimit: number }> {
  const out = new Map<string, { cpu: number; mem: number; memLimit: number }>()
  for (const j of lines(text).map(json)) {
    if (!j) continue
    const [used = '', limit = ''] = String(j.MemUsage ?? '').split('/')
    out.set(String(j.ID).slice(0, 12), { cpu: parseFloat(j.CPUPerc) || 0, mem: parseSize(used), memLimit: parseSize(limit) })
  }
  return out
}

const USAGE: Record<string, UsageKind> = { Images: 'images', Containers: 'containers', 'Local Volumes': 'volumes', 'Build Cache': 'cache' }

/** `docker system df --format json`. */
export function parseUsage(text: string): Usage[] {
  return lines(text).map(json).filter(j => j && USAGE[j.Type]).map(j => ({
    kind: USAGE[j!.Type], size: parseSize(j!.Size), reclaimable: parseSize(j!.Reclaimable), total: Number(j!.TotalCount) || 0, active: Number(j!.Active) || 0,
  }))
}

/**
 * `docker images --format json` and the same with `--filter dangling=true`: recent Docker leaves untagged images out of
 * the plain list, so the dangling ones are read on their own and flagged.
 */
export function parseImages(text: string, dangling: string): Image[] {
  const read = (t: string, d: boolean) => lines(t).map(json).filter(Boolean).map(j => ({
    id: j!.ID, repo: j!.Repository, tag: j!.Tag, size: parseSize(j!.Size), since: j!.CreatedSince ?? '', containers: Number(j!.Containers) || 0,
    dangling: d || j!.Repository === '<none>',
  }))
  const out = new Map<string, Image>()
  for (const im of [...read(text, false), ...read(dangling, true)]) if (!out.has(`${im.id}:${im.repo}:${im.tag}`)) out.set(`${im.id}:${im.repo}:${im.tag}`, im)
  return [...out.values()]
}

/** "Total reclaimed space: 1.075GB" from a prune. */
export const reclaimedOf = (text: string): number | null => {
  const m = text.match(/Total reclaimed space:\s*(\S+)/)
  return m ? parseSize(m[1]) : null
}
