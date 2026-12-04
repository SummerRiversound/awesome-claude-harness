import { execFile } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileCount, type FileCount, type Progress, type Span } from '../shared/status'

const TAIL = 64 * 1024
const MAX = 200 * 1024 * 1024
const COUNT_TTL = 10 * 60_000
const FRESH = 60_000

export const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')

/** The last 64 KB (or `bytes`) of a run's output without colour codes, and the share of the file that is (1 when it
 * is all of it); null when the file is missing or over 200 MB. */
export function readTail(path: string, bytes = TAIL): { text: string; share: number } | null {
  let fd: number | null = null
  try {
    const size = statSync(path).size
    if (size > MAX) return null
    const len = Math.min(size, bytes)
    const buf = Buffer.alloc(len)
    fd = openSync(path, 'r')
    readSync(fd, buf, 0, len, size - len)
    return { text: stripAnsi(buf.toString('utf8')), share: size ? len / size : 1 }
  } catch {
    return null
  } finally {
    if (fd != null) closeSync(fd)
  }
}

/** pytest's last `[ NN%]`, as 0..1. */
export function pytestPct(text: string): number | null {
  const all = [...text.matchAll(/\[\s*(\d{1,3})%\]/g)]
  return all.length ? Number(all[all.length - 1][1]) / 100 : null
}

const FILE_LINE = /^\s*[✓×❯↓]\s+(\S+\.(?:test|spec)\.[cm]?[jt]sx?)\b/gm

/**
 * Test files vitest's default reporter has finished, or null when its output lists no passed or skipped file (the
 * agent reporter, the one vitest picks inside an agent session, lists only failed files; the dot reporter none).
 * `ended`: the run's total from its closing `Test Files … (N)` line. `share` < 1 scales a count from a tail that
 * starts inside the run.
 */
export function vitestFiles(text: string, share = 1): { done: number; ended: number | null } | null {
  const runAt = text.lastIndexOf(' RUN  v')
  const run = runAt >= 0 ? text.slice(runAt) : text
  const ended = run.match(/^\s*Test Files\s+.*\((\d+)\)\s*$/m)
  if (ended) return { done: Number(ended[1]), ended: Number(ended[1]) }
  const lines = [...run.matchAll(FILE_LINE)]
  if (!lines.some(m => /^\s*[✓↓]/.test(m[0]))) return null
  const done = new Set(lines.map(m => m[1])).size
  // shortcut: a log longer than the tail is counted by its byte share; read it incrementally if that proves too rough.
  return { done: runAt >= 0 ? done : Math.round(done / share), ended: null }
}

const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/
// Flags that take the next word as their value.
const VALUED = new Set(['-c', '--config', '--reporter', '--project', '--pool', '--root', '-r', '--dir', '--environment',
  '--outputFile', '--maxWorkers', '--minWorkers', '--testTimeout', '-t', '--testNamePattern', '--mode', '--bail'])

/** What a vitest command runs: `all` the project's test files, a number of named files, or null when that is not
 * known from the command (related, changed, shard, a name or folder filter). Null for a command that is not vitest. */
export function vitestScope(cmd: string): 'all' | number | null {
  const step = cmd.split(/&&|\|\||;|\||\n/).map(s => s.replace(/\d?>>?&?\s*\S+/g, ' ')).find(s => /\bvitest\b|\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b/.test(s))
  if (!step) return null
  const w = step.trim().split(/\s+/)
  const at = w.findIndex(x => /(?:^|\/)vitest$/.test(x))
  let args = at >= 0 ? w.slice(at + 1) : w.includes('--') ? w.slice(w.indexOf('--') + 1) : []
  if (args[0] === 'run') args = args.slice(1)
  if (args[0] && /^(?:related|watch|list|bench|dev)$/.test(args[0])) return null
  if (args.some(a => /^--(?:changed|shard|related)\b/.test(a))) return null
  const files: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('-')) { if (VALUED.has(args[i])) i++; continue }
    files.push(args[i].replace(/^['"]|['"]$/g, ''))
  }
  if (!files.length) return 'all'
  return files.every(f => TEST_FILE.test(f)) ? files.length : null
}

/** `{a,b}` groups expanded into every pattern they stand for. */
export function expand(glob: string): string[] {
  const m = glob.match(/\{([^{}]*)\}/)
  return m ? m[1].split(',').flatMap(alt => expand(glob.slice(0, m.index) + alt + glob.slice(m.index! + m[0].length))) : [glob]
}

/** The `test.include` globs of a vitest or vite config text when they are plain strings, else null. */
export function includeGlobs(config: string): string[] | null {
  const test = config.indexOf('test:')
  const m = (test >= 0 ? config.slice(test) : config).replace(/coverage\s*:\s*\{[^}]*\}/g, '').match(/\binclude\s*:\s*\[([^\]]*)\]/)
  if (!m) return null
  const strings = [...m[1].matchAll(/(['"`])([^'"`$]+)\1/g)].map(s => s[2])
  return strings.length && !m[1].replace(/(['"`])([^'"`$]+)\1/g, '').replace(/[\s,]|\/\/.*$/gm, '') ? strings : null
}

/** git pathspecs for the test files vitest would run in `cwd`. */
export function testPathspecs(cwd: string): string[] {
  const config = ['vitest.config', 'vite.config'].flatMap(b => ['ts', 'mts', 'js', 'mjs', 'cts', 'cjs'].map(e => join(cwd, `${b}.${e}`))).find(existsSync)
  let globs: string[] | null = null
  try { globs = config ? includeGlobs(readFileSync(config, 'utf8')) : null } catch { /* unreadable: the default */ }
  return globs ? globs.flatMap(expand).map(g => `:(glob)${g}`) : [':(glob)**/*.test.*', ':(glob)**/*.spec.*', ':(glob,exclude)**/e2e/**']
}

const counts = new Map<string, { at: number; n: Promise<number | null> }>()

/** How many test files a whole vitest run in `cwd` covers, counted once per 10 minutes. */
export function countTestFiles(cwd: string, now = Date.now()): Promise<number | null> {
  const hit = counts.get(cwd)
  if (hit && now - hit.at < COUNT_TTL) return hit.n
  const n = new Promise<number | null>(done =>
    execFile('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...testPathspecs(cwd)],
      { cwd, timeout: 5_000, maxBuffer: 16 * 1024 * 1024 }, (err, out) => done(err ? null : out.split('\0').filter(Boolean).length || null)))
  counts.set(cwd, { at: now, n })
  return n
}

/** The folder a command's test step runs in: `cwd`, moved by a leading `cd <dir> &&`. */
const runDir = (cmd: string, cwd: string) => {
  const cd = cmd.match(/^\s*cd\s+(\S+)\s*&&/)
  return cd ? join(cwd, cd[1].replace(/^['"]|['"]$/g, '')) : cwd
}

/** A running run's file count from runner-pool's vitest reporter: the copy the node read returned, else the file
 * here; null when there is none, or it is over a minute old (the reporter rewrites it every 10 s while vitest runs). */
export function reporterCount(s: Span, now: number): FileCount | null {
  let c = s.progressNow ?? null
  if (!c && s.progressFile?.startsWith('/')) {
    try { c = fileCount.parse(JSON.parse(readFileSync(s.progressFile, 'utf8'))) } catch { /* not written yet, or gone */ }
  }
  return c && c.total > 0 && now - c.updated < FRESH ? c : null
}

/** Progress for one running run: from its vitest reporter or its output when they say how far it is, else its time
 * against its usual time. */
export async function progressOf(s: Span, now: number): Promise<Progress | null> {
  const count = reporterCount(s, now)
  if (count) {
    const done = Math.min(count.done, count.total)
    return { done, total: count.total, pct: done / count.total, basis: 'files' }
  }
  const tail = s.log ? readTail(s.log) : null
  if (tail) {
    const p = pytestPct(tail.text)
    if (p != null) return { done: null, total: null, pct: Math.min(1, p), basis: 'pytest' }
    const scope = vitestScope(s.cmd)
    const files = scope != null ? vitestFiles(tail.text, tail.share) : null
    if (files) {
      const total = files.ended ?? (scope === 'all' ? (s.cwd ? await countTestFiles(runDir(s.cmd, s.cwd), now) : null) : scope)
      if (total) {
        const done = Math.min(files.done, total)
        return { done, total, pct: files.ended != null ? 1 : Math.min(0.99, done / total), basis: 'files' }
      }
    }
  }
  if (!s.eta) return null
  const ran = (now - s.start) / 1000
  // The time left the tooltip shows: the likely guess, or the long one once the likely one has passed.
  const left = s.eta.lo >= 5 ? s.eta.lo : s.eta.hi
  return { done: null, total: null, pct: Math.min(0.99, ran / Math.max(1, ran + left)), basis: 'time' }
}

/** Each running run with its progress; waiting and finished runs are not read. */
export function withProgress(spans: Span[], now: number): Promise<Span[]> {
  return Promise.all(spans.map(async s => (s.state === 'running' ? { ...s, progress: await progressOf(s, now) } : s)))
}
