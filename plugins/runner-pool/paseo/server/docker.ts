import { execFile } from 'node:child_process'
import { failure } from './fail'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  type ActOutput, type Action, type Container, type ControlInput, type DockerView, parseContainers, parseImages, parseStats, parseUsage,
  reclaimedOf,
} from '../shared/docker'
import type { MachineId } from '../shared/processes'
import { nodeHosts, SSH } from './metrics'
import { hostOf } from './processes'

/**
 * Where docker lives when the daemon's PATH lacks it (an app-launched daemon often has only /usr/bin:/bin): Homebrew,
 * the usual /usr/local link, Docker Desktop's bundle, OrbStack, Rancher Desktop, then Linux packages.
 */
export const DOCKER_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/Applications/Docker.app/Contents/Resources/bin', '"$HOME/.orbstack/bin"', '"$HOME/.rd/bin"', '/usr/bin', '/snap/bin']

/** A POSIX shell line that sets $D to the first docker on PATH, else in `dirs`; empty when there is none. */
export const lookup = (dirs = DOCKER_DIRS) =>
  `D=; IFS=:; for d in $PATH ${dirs.join(' ')}; do if [ -x "$d/docker" ]; then D="$d/docker"; break; fi; done; unset IFS`

/** The read, the same script on this Mac and over ssh: where docker is, the engine's version, then the lists. */
export const READ = `${lookup()}
[ -n "$D" ] || { echo MISSING; exit 0; }
echo "$D"; echo @@
V=$("$D" version --format json 2>/dev/null); echo "$V"; echo @@
case "$V" in *'"Server":{'*) ;; *) exit 0;; esac
"$D" ps -a --format json; echo @@
[ -z "$("$D" ps -q)" ] || "$D" stats --no-stream --format json; echo @@
"$D" system df --format json; echo @@
"$D" images --format json; echo @@
"$D" images --filter dangling=true --format json`

const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

/** Runs a POSIX script here, or on a node from the node file (the remote login shell may not be sh). */
export async function sh(machine: MachineId, script: string, timeout = 20_000): Promise<string> {
  const [cmd, args] = machine === 'mac' ? ['/bin/sh', ['-c', script]] : ['ssh', [...SSH, hostOf(machine), `sh -c ${shq(script)}`]]
  return new Promise((resolve, reject) =>
    execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (err, out, errOut) => {
      if (!err) return resolve(out)
      // The last line that says something: a read cut short ends on a section mark ('@@'), which says nothing.
      const line = (errOut || out || '').split('\n').map(l => l.trim()).filter(l => l && l !== '@@').pop()
      reject(Object.assign(new Error(line?.slice(0, 200) || err.message), { killed: err.killed }))
    }))
}

/** Words that may follow "$D" in a command: fixed verbs, flags and validated hex ids only. */
const SAFE = /^[a-z][a-z-]*$|^--?[a-z][a-z-]*$|^[a-z]+=[a-z]+$|^[0-9a-f]{12,64}$|^\d+$/
export function docker(args: string[]): string {
  if (!args.every(a => SAFE.test(a))) throw new Error('refused: unsafe docker argument')
  return `${lookup()}\n[ -n "$D" ] || { echo 'docker not found'; exit 127; }\n"$D" ${args.join(' ')} 2>&1`
}

/** Never `-a` (which would remove every unused image) and never `system prune`; volumes are not touched. */
export const PRUNE: Record<'containers' | 'images', string[]> = { containers: ['container', 'prune', '-f'], images: ['image', 'prune', '-f'] }
export const controlArgs = (action: Action, id: string) => [action === 'remove' ? 'rm' : action, id]

const APPS = ['Docker', 'OrbStack', 'Rancher Desktop']
/** The engine app a start opens on macOS: the first of Docker, OrbStack and Rancher Desktop installed. */
export function engineApp(exists = existsSync, home = homedir()): string | null {
  return APPS.find(a => exists(`/Applications/${a}.app`) || exists(join(home, 'Applications', `${a}.app`))) ?? null
}

/** The read's sections, as READ prints them. */
export function parseRead(text: string): Pick<DockerView, 'engine' | 'version' | 'bin' | 'containers' | 'images' | 'usage'> {
  const none = { containers: [], images: [], usage: [] }
  if (text.trim() === 'MISSING') return { engine: 'missing', version: null, bin: null, ...none }
  const [bin, ver = '', ps = '', stats = '', df = '', images = '', dangling = ''] = text.split('@@\n')
  let version: string | null = null
  try { version = JSON.parse(ver).Server?.Version ?? null } catch { /* engine down: no server part */ }
  if (!version) return { engine: 'stopped', version: null, bin: bin.trim(), ...none }
  const st = parseStats(stats)
  const containers = parseContainers(ps).map(c => ({ ...c, ...(st.get(c.id) ?? {}) }))
  return { engine: 'running', version, bin: bin.trim(), containers, images: parseImages(images, dangling), usage: parseUsage(df) }
}

export async function readDocker({ machine }: { machine: MachineId }): Promise<DockerView> {
  const base = { machine, host: machine, app: machine === 'mac' ? engineApp() : null, nodes: nodeHosts() }
  try {
    return { ...base, online: true, error: null, timedOut: false, ...parseRead(await sh(machine, READ, 30_000)) }
  } catch (e) {
    return { ...base, online: false, ...failure(e), engine: 'missing', version: null, bin: null, containers: [], images: [], usage: [] }
  }
}

/** The running containers' published ports, for the Ports tab; nothing when Docker is missing or stopped. */
export async function runningContainers(machine: MachineId): Promise<Container[]> {
  const out = await sh(machine, docker(['ps', '--format', 'json']), 10_000).catch(() => '')
  return parseContainers(out)
}

/* ------------------------------------------------------------------ actions */

const RUNNING = new Set(['running', 'restarting', 'paused'])

/**
 * Why an action must not run, or null: the container the client saw is gone, its id now carries another name, or its
 * state does not allow the action (start a running one, stop or restart a stopped one, remove a running one).
 */
export function vetContainer(list: Container[], want: { id: string; name: string; action: Action | 'logs' }): 'gone' | 'changed' | 'state' | null {
  const c = list.find(x => x.id.startsWith(want.id) || want.id.startsWith(x.id))
  if (!c) return 'gone'
  if (c.name !== want.name) return 'changed'
  const running = RUNNING.has(c.state)
  if (want.action === 'logs') return null
  if (want.action === 'start' ? running : want.action === 'remove' ? running : !running) return 'state'
  return null
}

const done = (outcome: ActOutput['outcome'], error: string | null = null, reclaimed: number | null = null): ActOutput => ({ outcome, reclaimed, error })
const allContainers = async (machine: MachineId) => parseContainers(await sh(machine, docker(['ps', '-a', '--format', 'json'])))

export async function controlContainer({ machine, id, name, action }: ControlInput): Promise<ActOutput> {
  try {
    const refused = vetContainer(await allContainers(machine), { id, name, action })
    if (refused) return done(refused)
    await sh(machine, docker(controlArgs(action, id)), 60_000)
    return done('done')
  } catch (e) {
    return done('failed', (e as Error).message)
  }
}

/** The last 200 lines with timestamps, stdout and stderr in the order written. */
export async function containerLogs({ machine, id, name }: { machine: MachineId; id: string; name: string }) {
  try {
    const refused = vetContainer(await allContainers(machine), { id, name, action: 'logs' })
    if (refused) return { lines: [], error: refused }
    const out = await sh(machine, docker(['logs', '--tail', '200', '--timestamps', id]))
    return { lines: out.split('\n').filter(Boolean), error: null }
  } catch (e) {
    return { lines: [], error: (e as Error).message }
  }
}

/** Removes an image only while it is still dangling (untagged); a tagged image may be what something runs. */
export async function removeImage({ machine, id }: { machine: MachineId; id: string }): Promise<ActOutput> {
  try {
    const dangling = parseImages('', await sh(machine, docker(['images', '--filter', 'dangling=true', '--format', 'json'])))
    if (!dangling.some(im => im.id === id)) return done('changed')
    await sh(machine, docker(['rmi', id]))
    return done('done', null, dangling.find(im => im.id === id)!.size)
  } catch (e) {
    return done('failed', (e as Error).message)
  }
}

export async function prune({ machine, what }: { machine: MachineId; what: 'containers' | 'images' }): Promise<ActOutput> {
  try {
    return done('done', null, reclaimedOf(await sh(machine, docker(PRUNE[what]), 120_000)))
  } catch (e) {
    return done('failed', (e as Error).message)
  }
}

/** macOS only, only while the engine is down: opens the installed engine app. There is no stop. */
export async function startEngine(): Promise<ActOutput> {
  if (process.platform !== 'darwin') return done('state', 'engine start is macOS only')
  const app = engineApp()
  if (!app) return done('gone')
  // the read stops after the version when the engine is down, so this is quick either way
  if (parseRead(await sh('mac', READ, 30_000).catch(() => 'MISSING')).engine === 'running') return done('state')
  return new Promise(resolve => execFile('open', ['-a', app], { timeout: 10_000 }, err => resolve(err ? done('failed', err.message) : done('done'))))
}
