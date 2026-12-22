import { createContext, useContext } from 'react'
import type { useEventDetailsEditor } from './event-details-editor'
import type { EventWriter } from './event-writer'

interface Workspace {
  /** Shared by every section, so a write in one is known to the next. */
  writer: EventWriter
  /** Kept here so that it outlives the Details section. */
  details: ReturnType<typeof useEventDetailsEditor>
  /** Keys the writers: a Reload remounts them. */
  reloads: number
  /** The Member is an owner or admin. */
  manager: boolean
  /** Why this Member can't edit the Event now, or null when they can. */
  readOnly: string | null
}

const WorkspaceContext = createContext<Workspace | null>(null)

/** Gives an Event's sections what its layout route holds. */
export const EventWorkspace = WorkspaceContext.Provider

export function useEventWorkspace() {
  const workspace = useContext(WorkspaceContext)
  if (!workspace) throw new Error('useEventWorkspace needs an EventWorkspace above it')
  return workspace
}
