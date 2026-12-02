import type { ComponentType } from 'react'
import type { Colors, T } from './kit'
import { RunsTab } from './runs'
import { ProcessesTab } from './processes'

/** What every tab after the overview receives. Each tab fetches its own data, so only the open tab polls. */
export interface TabProps { c: Colors; t: T; compact: boolean }

/** The screen's tabs after the overview, in order; add a tab here with its icon (Lucide), label key and view. */
export const TABS: { id: string; icon: string; label: string; View: ComponentType<TabProps> }[] = [
  { id: 'runs', icon: 'History', label: 'tab.runs', View: RunsTab },
  { id: 'processes', icon: 'ListTree', label: 'tab.processes', View: ProcessesTab },
]
