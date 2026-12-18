import type { ComponentType } from 'react'
import type { StatusView } from '../shared/status'
import type { Colors, T } from './kit'
import { RunsTab } from './runs'
import { ProcessesTab } from './processes'
import { PortsTab } from './ports'
import { DockerTab } from './docker'

/** What every tab after the overview receives. Each tab fetches its own data, so only the open tab polls. */
export interface TabProps {
  c: Colors; t: T; compact: boolean
  /** The app's language, for times and numbers. */
  locale: string
  /** Why runner-pool cannot be read, from the status the screen polls; null while it can. */
  setup: StatusView['error']
  /** Opens another tab, handing it `arg` (`<machine>|<what to show>`), as a Docker port chip opens its Ports row. */
  go: (tab: string, arg?: string) => void
  /** What the tab that opened this one asked it to show; applied each time it changes. */
  arg?: string
}

/** The screen's tabs after the overview, in order; add a tab here with its icon (Lucide), label key and view. */
export const TABS: { id: string; icon: string; label: string; View: ComponentType<TabProps> }[] = [
  { id: 'runs', icon: 'History', label: 'tab.runs', View: RunsTab },
  { id: 'processes', icon: 'ListTree', label: 'tab.processes', View: ProcessesTab },
  { id: 'ports', icon: 'Network', label: 'tab.ports', View: PortsTab },
  { id: 'docker', icon: 'Container', label: 'tab.docker', View: DockerTab },
]
