import type { PluginClientContext } from '@getpaseo/plugin/client'
import { StatusScreen, StatusSidebarItem } from './client/status'

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addScreen({ id: 'status', title: 'Runner Pool', Component: StatusScreen }),
    client.addSidebarHeaderItem({ id: 'status', title: 'Runner Pool', Component: StatusSidebarItem }),
    client.addCommandCenterItem({
      id: 'open-status',
      title: 'Open Runner Pool',
      icon: 'Cpu',
      context: 'global',
      onSelect({ openScreen }) {
        openScreen({ screenId: 'status' })
      },
    }),
  ]
  return () => removers.forEach(remove => remove())
}
