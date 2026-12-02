import type { PluginServerContext } from '@getpaseo/plugin/server'
import { startSampler } from './server/metrics'
import { act, readRuns } from './server/runs'
import { loadStatus } from './server/status'
import { metricsRpc } from './shared/metrics'
import { cancelRpc, runsRpc, stopRpc } from './shared/runs'
import { explainProc, listProcs, reapProcs, signalProc } from './server/processes'
import { procExplainRpc, procListRpc, procReapRpc, procSignalRpc } from './shared/processes'
import { statusRpc } from './shared/status'

export default function contribute(server: PluginServerContext) {
  const sampler = startSampler()
  server.handle(statusRpc, loadStatus)
  server.handle(metricsRpc, sampler.read)
  server.handle(runsRpc, readRuns)
  server.handle(cancelRpc, t => act('cancel', t))
  server.handle(stopRpc, t => act('stop', t))
  server.handle(procListRpc, listProcs)
  server.handle(procSignalRpc, signalProc)
  server.handle(procReapRpc, reapProcs)
  server.handle(procExplainRpc, explainProc)
  return () => sampler.stop()
}
