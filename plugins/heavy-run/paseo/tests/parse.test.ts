import assert from 'node:assert/strict'
import { test } from 'node:test'
import { downsample, type Sample } from '../shared/metrics'
import { busyShare, dfLine, linuxMemory, macMemory, macThermal, procStat } from '../server/parse'

// Real output captured on the two machines this was built on.
const VM_STAT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                    17703.
Pages wired down:                             361312.
Pages purgeable:                                3505.
File-backed pages:                            323511.
Anonymous pages:                              829856.
Pages occupied by compressor:                 510601.`
const SYSCTL = 'total = 12288.00M  used = 10757.25M  free = 1530.75M  (encrypted)\n1\n'
const MEMINFO = `MemTotal:       24609988 kB
MemAvailable:   23712444 kB
Cached:          4360704 kB
SwapTotal:       8388608 kB
SwapFree:        8388608 kB
Shmem:              3648 kB`
const STAT_A = 'cpu  1797099 6456 541080 11981571 155893 0 117808 0 0 0\ncpu0 45472 45 124701 984924 3440 0 89566 0 0 0\n'
const STAT_B = 'cpu  1797199 6456 541080 11981871 155893 0 117808 0 0 0\ncpu0 45572 45 124701 984924 3440 0 89566 0 0 0\n'

test('macOS memory splits app, wired, compressed and reads swap and pressure', () => {
  const m = macMemory(VM_STAT, SYSCTL, 32 * 2 ** 30)
  assert.equal(m.app, (829856 - 3505) * 16384)
  assert.equal(m.used, m.app! + 361312 * 16384 + 510601 * 16384)
  assert.equal(Math.round(m.swapUsed / 2 ** 20), 10757)
  assert.equal(m.pressure, 'normal')
})

test('Linux memory is total minus available, cached without shared memory', () => {
  const m = linuxMemory(MEMINFO)
  assert.equal(m.used, (24609988 - 23712444) * 1024)
  assert.equal(m.cached, (4360704 - 3648) * 1024)
  assert.equal(m.swapUsed, 0)
  assert.equal(m.app, null)
})

test('CPU share comes from tick deltas, per line', () => {
  const [a, b] = [procStat(STAT_A), procStat(STAT_B)]
  assert.equal(a.length, 2)
  assert.equal(busyShare(a[0], b[0]), 0.25)
  assert.equal(busyShare(a[1], b[1]), 1)
  assert.equal(busyShare(a[0], a[0]), null)
})

test('df and thermal lines', () => {
  assert.deepEqual(dfLine('Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk3s5   971298980 504889236 428287504    55%    /System/Volumes/Data'),
    { mount: '/System/Volumes/Data', used: 504889236 * 1024, total: (504889236 + 428287504) * 1024 })
  assert.equal(macThermal('Note: No thermal warning level has been recorded'), null)
  assert.equal(macThermal('CPU_Scheduler_Limit = 100\nCPU_Speed_Limit = 70'), 'serious')
})

test('a long range is averaged into at most the given number of points', () => {
  const now = 3_600_000
  const h: Sample[] = Array.from({ length: 720 }, (_, i) => ({ t: (i + 1) * 5000, cpu: i % 2, cores: null, load: null, memory: null }))
  const d = downsample(h, now, 3_600_000, 90)
  assert.ok(d.length <= 91 && d.length >= 89)
  assert.ok(d.every(s => s.cpu === 0.5))
  assert.equal(downsample(h, now, 180_000).length, 36)
})
