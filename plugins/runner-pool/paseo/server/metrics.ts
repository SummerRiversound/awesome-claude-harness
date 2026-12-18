import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { cpus, homedir, loadavg, totalmem, uptime } from 'node:os'
import { join } from 'node:path'
import { downsample, EVERY_MS, type Machine, type MetricsView, RANGE_MS, type Range, type Sample } from '../shared/metrics'
import { busyShare, dfLine, linuxMemory, macMemory, macThermal, procStat } from './parse'

const EVERY = EVERY_MS
const KEEP = 720 // one hour at EVERY
const SLOW_EVERY = 30_000 // disk and thermal change slowly
const IDLE_EVERY = 30_000
const WATCHED_FOR = 60_000

/** Whether a tick samples: every tick while someone read the charts in the last minute, else every 30 s. */
export const due = (now: number, readAt: number, sampledAt: number) => now - readAt < WATCHED_FOR || now - sampledAt >= IDLE_EVERY

function run(cmd: string, args: string[], timeout = 5_000): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout))))
}

/** The nodes in runner-pool's node file, in its order: the first word of each line, `#` comments and blank lines skipped. */
export function parseNodes(text: string): string[] {
  const hosts: string[] = []
  for (const line of text.split('\n')) {
    const host = line.replace(/#.*/, '').trim().split(/\s+/)[0]
    // a host starting with '-' would reach ssh as an option
    if (host && !host.startsWith('-') && !hosts.includes(host)) hosts.push(host)
  }
  return hosts
}

/** The nodes runner-pool sends checks to (`RUNNER_POOL_NODES`, else ~/.config/runner-pool/nodes), read fresh on each call. */
export function nodeHosts(): string[] {
  try {
    return parseNodes(readFileSync(process.env.RUNNER_POOL_NODES ?? join(homedir(), '.config', 'runner-pool', 'nodes'), 'utf8'))
  } catch {
    return []
  }
}

/** One entry per host in config order, keeping the entries (and their history) of hosts that stay. */
export function reconcile<T>(have: Map<string, T>, hosts: string[], make: (host: string) => T): Map<string, T> {
  return new Map(hosts.map(h => [h, have.get(h) ?? make(h)]))
}

// One kept-open connection per node: a fresh ssh costs ~2.7 s, a reused one ~0.05 s. The socket lives in
// ~/.ssh because macOS's per-user temp dir makes the path longer than a Unix socket allows.
export const SSH = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=4', '-o', 'ControlMaster=auto', '-o', 'ControlPersist=600',
  '-o', `ControlPath=${join(homedir(), '.ssh', 'runner-pool-%C')}`]

type Ticks = { busy: number; total: number }[]

function macTicks(): Ticks {
  const per = cpus().map(c => {
    const { user, nice, sys, idle, irq } = c.times
    return { busy: user + nice + sys + irq, total: user + nice + sys + irq + idle }
  })
  const all = per.reduce((a, b) => ({ busy: a.busy + b.busy, total: a.total + b.total }), { busy: 0, total: 0 })
  return [all, ...per]
}

function shares(prev: Ticks | null, cur: Ticks): { cpu: number | null; cores: number[] | null } {
  if (!prev || prev.length !== cur.length) return { cpu: null, cores: null }
  const all = busyShare(prev[0], cur[0])
  return { cpu: all, cores: cur.slice(1).map((c, i) => busyShare(prev[i + 1], c) ?? 0) }
}

class Probe {
  history: Sample[] = []
  prev: Ticks | null = null
  machine: Omit<Machine, 'history'>
  slowAt = 0
  /** A read still running: the next tick skips this machine instead of piling up. */
  busy = false
  constructor(id: Machine['id'], host: string) {
    this.machine = { id, host, online: false, model: null, coreCount: null, uptime: null, disk: null, thermal: null }
  }
  push(s: Sample) {
    this.history.push(s)
    if (this.history.length > KEEP) this.history.splice(0, this.history.length - KEEP)
  }
}

async function sampleMac(p: Probe, now: number) {
  const ticks = macTicks()
  const { cpu, cores } = shares(p.prev, ticks)
  p.prev = ticks
  let memory = null
  try {
    const [vm, sc] = await Promise.all([run('vm_stat', []), run('sysctl', ['-n', 'vm.swapusage', 'kern.memorystatus_vm_pressure_level'])])
    memory = macMemory(vm, sc, totalmem())
  } catch { /* leave memory unknown for this sample */ }
  p.machine.online = true
  p.machine.uptime = uptime()
  if (now - p.slowAt >= SLOW_EVERY) {
    p.slowAt = now
    if (p.machine.model == null) {
      p.machine.model = cpus()[0]?.model ?? null
      p.machine.coreCount = cpus().length
    }
    const mount = existsSync('/System/Volumes/Data') ? '/System/Volumes/Data' : '/'
    p.machine.disk = dfLine(await run('df', ['-kP', mount]).catch(() => ''))
    p.machine.thermal = macThermal(await run('pmset', ['-g', 'therm']).catch(() => ''))
  }
  p.push({ t: now, cpu, cores, load: loadavg(), memory })
}

const NODE_READ = 'cat /proc/stat; echo @@; cat /proc/meminfo; echo @@; cat /proc/loadavg; echo @@; cat /proc/uptime; echo @@; df -kP /'

async function sampleNode(p: Probe, now: number) {
  try {
    if (p.machine.model == null) {
      const info = await run('ssh', [...SSH, p.machine.host, 'grep -m1 "model name" /proc/cpuinfo; nproc'])
      p.machine.model = info.match(/model name\s*:\s*(.+)/)?.[1]?.trim() ?? null
      p.machine.coreCount = Number(info.trim().split('\n').pop()) || null
    }
    const [stat, meminfo, load, up, df] = (await run('ssh', [...SSH, p.machine.host, NODE_READ])).split('@@\n')
    const ticks = procStat(stat)
    const { cpu, cores } = shares(p.prev, ticks)
    p.prev = ticks
    p.machine.online = true
    p.machine.uptime = Number(up.split(/\s+/)[0]) || null
    p.machine.disk = dfLine(df)
    p.push({ t: now, cpu, cores, load: load.split(/\s+/).slice(0, 3).map(Number), memory: linuxMemory(meminfo) })
  } catch {
    p.machine.online = false
    p.prev = null
    p.push({ t: now, cpu: null, cores: null, load: null, memory: null })
  }
}

/**
 * Samples this machine and every configured node every five seconds while someone reads the charts, every 30 s
 * otherwise, and keeps the last 720 samples. Each machine is read on its own, so a slow or unreachable node delays nobody else. The node file is read
 * again on each tick, so an added node shows without a restart.
 */
export function startSampler() {
  const mac = new Probe('mac', 'localhost')
  let nodes = new Map<string, Probe>()
  const sample = (p: Probe, now: number, read: (p: Probe, now: number) => Promise<void>) => {
    if (p.busy) return
    p.busy = true
    void read(p, now).catch(() => {}).finally(() => { p.busy = false })
  }
  let readAt = 0
  let sampledAt = 0
  const tick = () => {
    const now = Date.now()
    if (!due(now, readAt, sampledAt)) return
    sampledAt = now
    nodes = reconcile(nodes, nodeHosts(), host => new Probe(host, host))
    sample(mac, now, sampleMac)
    for (const p of nodes.values()) sample(p, now, sampleNode)
  }
  tick()
  const timer = setInterval(tick, EVERY)
  const read = ({ range }: { range: Range }): MetricsView => {
    const now = Date.now()
    readAt = now
    return {
      now,
      machines: [mac, ...nodes.values()].map(p => ({ ...p.machine, history: downsample(p.history, now, RANGE_MS[range]) })),
    }
  }
  return { read, stop: () => clearInterval(timer) }
}
