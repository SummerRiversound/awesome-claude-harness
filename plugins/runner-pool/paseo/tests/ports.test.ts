import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { collapse, forwardsIn, listPorts, parseLsof, parseSs, rowsOf } from '../server/ports'
import { classify, parsePs } from '../server/processes'
import { parseContainers } from '../shared/docker'
import { portList, scopeOf, urlOf } from '../shared/ports'

// Captured on the two machines: `lsof -nP -iTCP -sTCP:LISTEN -FpPtn` and `lsof -nP -iUDP -FpPtn` with `ps` and the
// agent ids at the same moment on macOS, `ss -H -lntup` on the Linux node (with a container publishing ports, with a
// process of ours listening, and while an ssh -R from the Mac was open), `docker ps -a --format json` on the node.
// Addresses, paths and names are made generic.
const fx = (f: string) => readFileSync(join(import.meta.dirname, 'fixtures', f), 'utf8')
const MAC = parsePs(fx('mac-ps-ports.txt'))
const IDS = new Map(fx('mac-ids-ports.txt').trim().split('\n').map(l => l.split(' ')).map(([p, id]) => [Number(p), id] as [number, string]))
const AGENT = IDS.get(11141)!
const macClassified = () => classify(MAC, IDS, {
  uid: 501, linux: false, selfPid: 8405, inherited: null, roots: new Map(), agents: new Map([[AGENT, { title: 'Build the ports tab', provider: 'claude' }]]),
})
const NODE_CONTAINERS = parseContainers(fx('node-docker-ps.txt'))
const none = { groupOf: new Map(), guards: new Map(), groups: [], daemon: null }

test('lsof listeners parse; connected and unbound UDP sockets are not listeners', () => {
  const tcp = parseLsof(fx('mac-lsof-tcp.txt'))
  assert.equal(tcp.length, 16)
  assert.ok(tcp.every(s => s.proto === 'tcp' && s.pid != null && s.port > 0))
  assert.deepEqual(tcp.filter(s => s.pid === 698).map(s => s.addr), ['*', '*']) // rapportd on IPv4 and IPv6
  const udp = parseLsof(fx('mac-lsof-udp.txt'))
  assert.ok(udp.every(s => s.proto === 'udp' && !s.addr.includes('->')))
  assert.ok(!udp.some(s => s.addr === '*' && Number.isNaN(s.port)))
  assert.ok(udp.some(s => s.port === 50966)) // sharingd's bound IPv6 port
})

test('IPv4 and IPv6 binds of one process collapse into one row with the widest scope', () => {
  const rows = collapse(parseLsof(fx('mac-lsof-tcp.txt')))
  const rapportd = rows.filter(r => r.pid === 698)
  assert.equal(rapportd.length, 1)
  assert.deepEqual(rapportd[0].addrs, ['*'])
  assert.equal(rapportd[0].scope, 'public')
  // the daemon listens on loopback and on one interface's address for the same port
  const daemon = rows.find(r => r.pid === 5420 && r.port === 6767)!
  assert.deepEqual(daemon.addrs.sort(), ['100.64.0.10', '127.0.0.1'])
  assert.equal(daemon.scope, 'lan')
  // on the node, docker's proxy binds 0.0.0.0 and [::] without a readable owner: still one row
  const node = collapse(parseSs(fx('node-ss-docker.txt')))
  const p18091 = node.filter(r => r.port === 18091)
  assert.equal(p18091.length, 1)
  assert.deepEqual(p18091[0].addrs, ['0.0.0.0', '[::]'])
})

test('ss lines parse with the owner only where this account may read it', () => {
  const s = parseSs(fx('node-ss-owned.txt'))
  assert.deepEqual(s.find(x => x.port === 18080), { pid: 23038, proto: 'tcp', addr: '0.0.0.0', port: 18080 })
  assert.deepEqual(s.find(x => x.port === 18081), { pid: 23039, proto: 'udp', addr: '*', port: 18081 })
  assert.equal(s.find(x => x.port === 63639)!.pid, null)
  assert.equal(s.find(x => x.port === 63639)!.addr, '100.64.0.20%tailscale0')
})

test('scope comes from the bind address', () => {
  for (const [a, want] of [['*', 'public'], ['0.0.0.0', 'public'], ['[::]', 'public'], ['127.0.0.1', 'local'], ['[::1]', 'local'],
    ['127.0.0.53%lo', 'local'], ['127.0.0.54', 'local'], ['100.64.0.20%tailscale0', 'lan'], ['[fd7a:115c:a1e0::20]%tailscale0', 'lan'], ['10.255.255.254', 'lan']] as const) {
    assert.equal(scopeOf(a), want, a)
  }
  assert.equal(urlOf({ proto: 'tcp', port: 3000, addrs: ['127.0.0.1'] }), 'http://localhost:3000')
  assert.equal(urlOf({ proto: 'tcp', port: 3000, addrs: ['*'] }), 'http://localhost:3000')
  assert.equal(urlOf({ proto: 'tcp', port: 6767, addrs: ['100.64.0.10'] }), null)
  assert.equal(urlOf({ proto: 'udp', port: 5353, addrs: ['*'] }), null)
})

test('rows take their owner from the Processes tab grouping', () => {
  const c = macClassified()
  const rows = rowsOf({ machine: 'mac', socks: parseLsof(fx('mac-lsof-tcp.txt')), table: MAC, c, containers: [], forwards: [], macContainers: [] })
  const kind = (pid: number) => c.groups.find(g => g.id === rows.find(r => r.pid === pid)!.group)!.kind
  assert.equal(kind(11141), 'agent')
  assert.equal(rows.find(r => r.pid === 11141)!.group, `agent:${AGENT}`)
  assert.equal(kind(5420), 'paseo')
  assert.equal(kind(698), 'os')
  assert.equal(kind(1543), 'other')
  const daemon = rows.find(r => r.pid === 5420)!
  assert.equal(daemon.name, 'Paseo') // as the Processes tab names it
  assert.equal(daemon.guard, 'paseo')
  assert.equal(daemon.started, 'Thu Dec 3 08:52:37 2026')
})

test('a port a container publishes names the container, even when its process cannot be read', () => {
  const rows = rowsOf({ machine: 'wsl', socks: parseSs(fx('node-ss-docker.txt')), table: [], c: none, containers: NODE_CONTAINERS.filter(x => x.state === 'running'), forwards: [], macContainers: [] })
  const r = rows.find(x => x.port === 18091)!
  assert.equal(r.pid, null)
  assert.deepEqual(r.container, { id: '51b3c2fcc280', name: 'demo-web-1', project: 'demo' })
  assert.equal(r.scope, 'public')
  assert.equal(rows.find(x => x.port === 18090)!.scope, 'local')
  assert.equal(rows.find(x => x.port === 2222)!.container, null)
})

test('the Mac\'s ssh -R forwards flag the node\'s listener and the Mac\'s port', () => {
  const fw = forwardsIn(MAC)
  assert.deepEqual(fw, [{ port: 15432, host: 'wsl' }, { port: 16379, host: 'wsl' }])
  assert.deepEqual(forwardsIn([{ args: 'ssh -o BatchMode=yes -p 2200 -R 127.0.0.1:5432:localhost:5432 -l me other bash -lc x' }]), [{ port: 5432, host: 'other' }])
  assert.deepEqual(forwardsIn([{ args: 'sshd: me@notty' }, { args: '/usr/bin/ssh -R 1:localhost:1' }]), [])
  const macCtr = parseContainers(fx('node-docker-ps.txt')).map(x => (x.name === 'demo-web-1' ? { ...x, ports: [{ host: 15432, port: 5432, proto: 'tcp' as const, local: false }] } : x))
  const node = rowsOf({ machine: 'wsl', socks: parseSs(fx('node-ss-forward.txt')), table: [], c: none, containers: [], forwards: fw, macContainers: macCtr })
  const r = node.filter(x => x.port === 15432)
  assert.equal(r.length, 1) // 127.0.0.1 and [::1]
  assert.deepEqual(r[0].forward, { dir: 'from', host: 'mac', container: 'demo-web-1' })
  assert.equal(r[0].scope, 'local')
  assert.equal(node.find(x => x.port === 2222)!.forward, null)
  // another node does not claim this node's forwards
  assert.ok(rowsOf({ machine: 'other', socks: parseSs(fx('node-ss-forward.txt')), table: [], c: none, containers: [], forwards: fw, macContainers: [] }).every(x => !x.forward))
  const mac = rowsOf({ machine: 'mac', socks: [{ pid: 1543, proto: 'tcp', addr: '127.0.0.1', port: 16379 }], table: MAC, c: macClassified(), containers: [], forwards: fw, macContainers: [] })
  assert.deepEqual(mac[0].forward, { dir: 'to', host: 'wsl', container: null })
})

test('a machine not in the node file is refused before any ssh', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rp-ports-'))
  const was = process.env.RUNNER_POOL_NODES
  try {
    writeFileSync(join(dir, 'nodes'), 'wsl slots=2\n')
    process.env.RUNNER_POOL_NODES = join(dir, 'nodes')
    const out = await listPorts({ machine: 'evil.example' }, { paseo: null } as never)
    assert.equal(out.online, false)
    assert.match(out.error!, /not a configured node/)
    assert.deepEqual(out.nodes, ['wsl'])
    portList.parse(out)
  } finally {
    if (was == null) delete process.env.RUNNER_POOL_NODES
    else process.env.RUNNER_POOL_NODES = was
    rmSync(dir, { recursive: true })
  }
})
