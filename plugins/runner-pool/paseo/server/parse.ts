import type { Memory } from '../shared/metrics'

/** Busy and total ticks per CPU line of /proc/stat (`cpu` first, then `cpu0`…); iowait counts as idle. */
export function procStat(text: string): { busy: number; total: number }[] {
  return text.split('\n').filter(l => /^cpu\d*\s/.test(l)).map(l => {
    const [user, nice, system, idle, iowait, irq, softirq, steal] = l.trim().split(/\s+/).slice(1).map(Number)
    const busy = user + nice + system + irq + softirq + (steal || 0)
    return { busy, total: busy + idle + (iowait || 0) }
  })
}

/** Share busy between two tick readings, 0..1; null when no time passed. */
export function busyShare(a: { busy: number; total: number }, b: { busy: number; total: number }): number | null {
  const dt = b.total - a.total
  return dt > 0 ? Math.max(0, Math.min(1, (b.busy - a.busy) / dt)) : null
}

/** macOS memory from `vm_stat` and `sysctl -n vm.swapusage kern.memorystatus_vm_pressure_level`. */
export function macMemory(vmStat: string, sysctl: string, total: number): Memory {
  const page = Number(vmStat.match(/page size of (\d+) bytes/)?.[1] ?? 16384)
  const pages = (name: string) => Number(vmStat.match(new RegExp(`${name}:\\s+(\\d+)`))?.[1] ?? 0) * page
  const app = Math.max(0, pages('Anonymous pages') - pages('Pages purgeable'))
  const wired = pages('Pages wired down')
  const compressed = pages('Pages occupied by compressor')
  const cached = pages('File-backed pages')
  const mb = (k: string) => Number(sysctl.match(new RegExp(`${k} = ([\\d.]+)M`))?.[1] ?? 0) * 1024 * 1024
  const level = Number(sysctl.trim().split('\n')[1])
  return {
    total, used: app + wired + compressed, app, wired, compressed, cached,
    swapUsed: mb('used'), swapTotal: mb('total'),
    pressure: level === 4 ? 'critical' : level === 2 ? 'warning' : level === 1 ? 'normal' : null,
  }
}

/** Linux memory from /proc/meminfo: used is total minus available, cached excludes shared memory. */
export function linuxMemory(meminfo: string): Memory {
  const kb = (k: string) => Number(meminfo.match(new RegExp(`^${k}:\\s+(\\d+) kB`, 'm'))?.[1] ?? 0) * 1024
  const total = kb('MemTotal')
  return {
    total, used: total - kb('MemAvailable'), app: null, wired: null, compressed: null,
    cached: Math.max(0, kb('Cached') - kb('Shmem')),
    swapUsed: kb('SwapTotal') - kb('SwapFree'), swapTotal: kb('SwapTotal'), pressure: null,
  }
}

/** The last line of `df -kP <mount>`. */
export function dfLine(text: string): { mount: string; used: number; total: number } | null {
  const w = text.trim().split('\n').pop()?.trim().split(/\s+/)
  if (!w || w.length < 6 || !/^\d+$/.test(w[1])) return null
  return { mount: w[5], used: Number(w[2]) * 1024, total: Number(w[2]) * 1024 + Number(w[3]) * 1024 }
}

/** `pmset -g therm`: the CPU speed limit as a level, or null when nothing was recorded. */
export function macThermal(text: string): string | null {
  const limit = Number(text.match(/CPU_Speed_Limit\s*=\s*(\d+)/)?.[1] ?? NaN)
  if (Number.isNaN(limit)) return null
  return limit >= 100 ? 'nominal' : limit >= 80 ? 'fair' : limit >= 50 ? 'serious' : 'critical'
}
