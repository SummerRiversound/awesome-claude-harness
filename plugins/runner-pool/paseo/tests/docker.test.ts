import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { failure } from '../server/fail'
import {
  containerLogs, controlArgs, controlContainer, docker, DOCKER_DIRS, engineApp, lookup, parseRead, prune, PRUNE, READ, readDocker,
  removeImage, sh, vetContainer,
} from '../server/docker'
import {
  dockerView, parseContainers, parseImages, parsePorts, parseSize, parseStats, parseStatus, parseUsage, reclaimedOf,
} from '../shared/docker'

// Captured on the Linux node with Docker running (two throwaway containers up, one of them in a compose project, and
// untagged images present) and on this Mac with Docker Desktop installed but stopped. Names and paths are made generic.
const fx = (f: string) => readFileSync(join(import.meta.dirname, 'fixtures', f), 'utf8')
const PS = parseContainers(fx('node-docker-ps.txt'))
const byName = (n: string) => PS.find(c => c.name === n)!
const nodeRead = () => ['/usr/bin/docker\n', fx('node-docker-version.txt'), fx('node-docker-ps.txt'), fx('node-docker-stats.txt'),
  fx('node-docker-df.txt'), fx('node-docker-images.txt'), fx('node-docker-dangling.txt')].join('@@\n')

test('containers parse with their compose project, published ports and state', () => {
  assert.equal(PS.length, 14)
  const web = byName('demo-web-1')
  assert.equal(web.project, 'demo')
  assert.equal(web.service, 'web')
  assert.deepEqual(web.ports, [{ host: 18090, port: 80, proto: 'tcp', local: true }, { host: 18091, port: 80, proto: 'tcp', local: false }])
  assert.equal(web.state, 'running')
  assert.equal(web.up, 8)
  assert.equal(byName('shop-db').project, 'shop')
  assert.equal(byName('priceless_davinci').project, 'testcontainers')
  assert.equal(byName('lonely-cache').project, null)
  assert.deepEqual(byName('lonely-cache').ports, []) // exposed, not published
  const ch = byName('analytics-ch')
  assert.deepEqual([ch.exitCode, ch.ago, ch.up], [255, 23 * 3600, null])
  assert.deepEqual(ch.ports.map(p => p.host), [18123])
})

test('status words, sizes and port ranges', () => {
  assert.deepEqual(parseStatus('Up About an hour (healthy)'), { up: 3600, ago: null, exitCode: null, health: 'healthy' })
  assert.deepEqual(parseStatus('Exited (0) 3 months ago'), { up: null, ago: 3 * 2_592_000, exitCode: 0, health: null })
  assert.deepEqual(parseStatus('Created'), { up: null, ago: null, exitCode: null, health: null })
  assert.equal(parseSize('4.57MiB'), Math.round(4.57 * 2 ** 20))
  assert.equal(parseSize('3.109GB (28%)'), 3.109e9)
  assert.equal(parseSize('0B'), 0)
  assert.deepEqual(parsePorts('0.0.0.0:8000-8001->80-81/tcp').map(p => [p.host, p.port]), [[8000, 80], [8001, 81]])
})

test('stats, disk usage and images', () => {
  const st = parseStats(fx('node-docker-stats.txt'))
  assert.deepEqual(st.get('7ba5f17b6bdb'), { cpu: 2.88, mem: Math.round(4.57 * 2 ** 20), memLimit: Math.round(23.47 * 2 ** 30) })
  const u = parseUsage(fx('node-docker-df.txt'))
  assert.deepEqual(u.map(x => x.kind), ['images', 'containers', 'volumes', 'cache'])
  assert.deepEqual(u.find(x => x.kind === 'containers'), { kind: 'containers', size: 1.075e9, reclaimable: 1.075e9, total: 14, active: 2 })
  const im = parseImages(fx('node-docker-images.txt'), fx('node-docker-dangling.txt'))
  assert.equal(im.filter(x => x.dangling).length, 3)
  assert.ok(im.filter(x => !x.dangling).every(x => x.repo !== '<none>'))
  assert.equal(im.find(x => x.id === '584a299c0d18')!.size, 598e6)
})

test('the read: missing, stopped and running engines are states', () => {
  assert.equal(parseRead('MISSING\n').engine, 'missing')
  const mac = parseRead(`/usr/local/bin/docker\n@@\n${fx('mac-docker-version.txt')}\n@@\n`)
  assert.deepEqual([mac.engine, mac.version, mac.bin, mac.containers.length], ['stopped', null, '/usr/local/bin/docker', 0])
  const node = parseRead(nodeRead())
  assert.deepEqual([node.engine, node.version, node.bin], ['running', '29.1.3', '/usr/bin/docker'])
  assert.equal(node.containers.find(c => c.name === 'demo-web-1')!.mem, Math.round(12.1 * 2 ** 20))
  assert.equal(node.containers.find(c => c.name === 'shop-db')!.cpu, null)
  dockerView.parse({ machine: 'wsl', host: 'wsl', online: true, error: null, app: null, nodes: ['wsl'], ...node })
  assert.equal(reclaimedOf(fx('node-docker-prune.txt')), 0)
  assert.equal(reclaimedOf('Total reclaimed space: 1.075GB'), 1.075e9)
})

test('docker is found on PATH first, else in the usual places, including Homebrew and the app bundles', () => {
  for (const d of ['/opt/homebrew/bin', '/usr/local/bin', '/Applications/Docker.app/Contents/Resources/bin', '"$HOME/.orbstack/bin"', '"$HOME/.rd/bin"']) {
    assert.ok(DOCKER_DIRS.includes(d), d)
  }
  const dir = mkdtempSync(join(tmpdir(), 'rp-docker-'))
  try {
    const fake = (sub: string) => {
      mkdirSync(join(dir, sub), { recursive: true })
      writeFileSync(join(dir, sub, 'docker'), '#!/bin/sh\n')
      chmodSync(join(dir, sub, 'docker'), 0o755)
    }
    const find = (path: string, dirs: string[]) =>
      execFileSync('/bin/sh', ['-c', `${lookup(dirs)}; printf %s "$D"`], { env: { PATH: path, HOME: dir } }).toString()
    fake('brew')
    assert.equal(find('/nonexistent', [join(dir, 'none'), join(dir, 'brew')]), join(dir, 'brew', 'docker'))
    fake('path')
    assert.equal(find(`/nonexistent:${join(dir, 'path')}`, [join(dir, 'brew')]), join(dir, 'path', 'docker'))
    assert.equal(find('/nonexistent', [join(dir, 'none')]), '')
    fake('.orbstack/bin')
    assert.equal(find('/nonexistent', ['"$HOME/.orbstack/bin"']), join(dir, '.orbstack', 'bin', 'docker'))
    // the read reports a missing binary as a state
    assert.equal(execFileSync('/bin/sh', ['-c', READ.replace(lookup(), lookup([join(dir, 'none')]))], { env: { PATH: '/nonexistent' } }).toString(), 'MISSING\n')
  } finally {
    rmSync(dir, { recursive: true })
  }
  assert.equal(engineApp(p => p === '/Applications/OrbStack.app', '/home/x'), 'OrbStack')
  assert.equal(engineApp(p => p === '/home/x/Applications/Docker.app', '/home/x'), 'Docker')
  assert.equal(engineApp(() => false, '/home/x'), null)
})

test('an action re-checks the container the client saw: same id, same name, a state that allows it', () => {
  const v = (id: string, name: string, action: Parameters<typeof vetContainer>[1]['action']) => vetContainer(PS, { id, name, action })
  assert.equal(v('51b3c2fcc280', 'demo-web-1', 'stop'), null)
  assert.equal(v('51b3c2fcc280', 'demo-web-1', 'restart'), null)
  assert.equal(v('ffffffffffff', 'demo-web-1', 'stop'), 'gone') // stale id
  assert.equal(v('51b3c2fcc280', 'other-name', 'stop'), 'changed') // the id now names another container
  assert.equal(v('51b3c2fcc280', 'demo-web-1', 'start'), 'state')
  assert.equal(v('51b3c2fcc280', 'demo-web-1', 'remove'), 'state') // never remove a running container
  assert.equal(v('732a5a1a8530', 'analytics-ch', 'stop'), 'state')
  assert.equal(v('732a5a1a8530', 'analytics-ch', 'start'), null)
  assert.equal(v('732a5a1a8530', 'analytics-ch', 'remove'), null)
  assert.equal(v('732a5a1a8530', 'analytics-ch', 'logs'), null)
  assert.equal(v('732a5a1a8530aaaaaaaaaaaaaaaaaaaaaaaa', 'analytics-ch', 'logs'), null) // a full id matches the short one
})

test('commands carry only fixed words and hex ids; prune never takes -a and never touches volumes', () => {
  assert.throws(() => docker(['rm', 'x; rm -rf ~']), /unsafe/)
  assert.throws(() => docker(['logs', '$(id)']), /unsafe/)
  assert.match(docker(controlArgs('remove', '732a5a1a8530')), /"\$D" rm 732a5a1a8530 2>&1$/)
  for (const args of Object.values(PRUNE)) {
    assert.ok(!args.some(a => a === '-a' || a === '--all' || a.startsWith('--all') || a === 'system' || a === 'volume' || a === '--volumes'), args.join(' '))
    assert.ok(args.includes('-f'))
  }
  assert.deepEqual(PRUNE.images, ['image', 'prune', '-f'])
  assert.deepEqual(PRUNE.containers, ['container', 'prune', '-f'])
})

test('every action refuses a machine that is not in the node file, before any ssh', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rp-docker-'))
  const was = process.env.RUNNER_POOL_NODES
  try {
    writeFileSync(join(dir, 'nodes'), 'wsl slots=2\n')
    process.env.RUNNER_POOL_NODES = join(dir, 'nodes')
    const m = 'evil.example'
    const target = { machine: m, id: '51b3c2fcc280', name: 'demo-web-1' }
    for (const out of [await controlContainer({ ...target, action: 'stop' }), await removeImage({ machine: m, id: '584a299c0d18' }), await prune({ machine: m, what: 'images' })]) {
      assert.equal(out.outcome, 'failed')
      assert.match(out.error!, /not a configured node/)
    }
    assert.match((await containerLogs(target)).error!, /not a configured node/)
    const read = await readDocker({ machine: m })
    assert.equal(read.online, false)
    assert.match(read.error!, /not a configured node/)
  } finally {
    if (was == null) delete process.env.RUNNER_POOL_NODES
    else process.env.RUNNER_POOL_NODES = was
    rmSync(dir, { recursive: true })
  }
})

test('a docker read cut off by its time limit is a timeout, never the section mark "@@"', async () => {
  const e = await sh('mac', 'echo /usr/bin/docker; echo @@; sleep 5', 300).then(() => null, (err: unknown) => err)
  assert.ok(e instanceof Error)
  assert.notEqual(e.message, '@@')
  assert.equal(failure(e).timedOut, true)
})

test('a docker read that fails on its own is not a timeout and keeps its last message line', async () => {
  const e = await sh('mac', 'echo @@; echo "permission denied" >&2; exit 3').then(() => null, (err: unknown) => err)
  assert.deepEqual(failure(e), { error: 'permission denied', timedOut: false })
})
