import type { PluginServerContext } from '@getpaseo/plugin/server'
import { startSampler } from './server/metrics'
import { loadStatus } from './server/status'
import { metricsRpc } from './shared/metrics'
import { statusRpc } from './shared/status'

export default function contribute(server: PluginServerContext) {
  const sampler = startSampler()
  server.handle(statusRpc, loadStatus)
  server.handle(metricsRpc, sampler.read)
  return () => sampler.stop()
}
