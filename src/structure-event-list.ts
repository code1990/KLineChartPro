/**
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at

 * http://www.apache.org/licenses/LICENSE-2.0

 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * v1.11 Structure event list projection (internal).
 *
 * The list is a view of the facts the host already handed over in F2: it sorts,
 * filters and formats them, and it derives at most a temporary visual state for
 * the layer. It never recomputes a break, never rewrites an event and never
 * becomes a second source of truth — `StructureEvent[]` stays the only one.
 *
 * Filters are three independent multi-select groups. An empty group matches
 * nothing: turning every chip off is a deliberate "show me nothing", not a
 * silent reset, so the empty state stays explainable instead of surprising.
 */

import type { StructureEvent, StructureEventDirection, StructureEventKind, StructureEventVisualState } from './structure-event'

export type StructureEventConfirmation = 'confirmed' | 'provisional'

export interface StructureEventFilter {
  kinds: StructureEventKind[]
  directions: StructureEventDirection[]
  confirmations: StructureEventConfirmation[]
}

export const STRUCTURE_EVENT_KINDS: StructureEventKind[] = ['bos', 'choch']

export const STRUCTURE_EVENT_DIRECTIONS: StructureEventDirection[] = ['bullish', 'bearish']

export const STRUCTURE_EVENT_CONFIRMATIONS: StructureEventConfirmation[] = ['confirmed', 'provisional']

/**
 * Below this content width the list stops reserving a column and docks under
 * the chart. The value is the point where a 288px list plus the MTF scanner's
 * 248px column would leave the chart too narrow to read, so the list gives up
 * width instead of squeezing the candles. Measured on the chart container, not
 * the window: an embedded chart decides for itself.
 */
export const STRUCTURE_EVENT_LIST_SIDE_MIN_WIDTH = 1024

export type StructureEventListLayout = 'side' | 'side-strip' | 'bottom' | 'bottom-strip'

export type StructureEventFilterGroup = keyof StructureEventFilter

/**
 * One chip press. The group is part of the payload so the caller never has to
 * guess which array to walk, and each variant keeps its value type checked.
 */
export type StructureEventFilterToggle =
  | { group: 'kinds', value: StructureEventKind }
  | { group: 'directions', value: StructureEventDirection }
  | { group: 'confirmations', value: StructureEventConfirmation }

export function createStructureEventFilter (): StructureEventFilter {
  return {
    kinds: [...STRUCTURE_EVENT_KINDS],
    directions: [...STRUCTURE_EVENT_DIRECTIONS],
    confirmations: [...STRUCTURE_EVENT_CONFIRMATIONS]
  }
}

export function getStructureEventConfirmation (event: StructureEvent): StructureEventConfirmation {
  return event.confirmed ? 'confirmed' : 'provisional'
}

export function matchesStructureEventFilter (event: StructureEvent, filter: StructureEventFilter): boolean {
  return filter.kinds.includes(event.kind) &&
    filter.directions.includes(event.direction) &&
    filter.confirmations.includes(getStructureEventConfirmation(event))
}

/**
 * Newest first, as the plan requires. Equal timestamps fall back to the id so
 * the order is deterministic: a host that replaces an unrelated event must not
 * see the rows shuffle.
 */
export function sortStructureEventsByTimestampDesc (events: StructureEvent[]): StructureEvent[] {
  return [...events].sort((a, b) => {
    if (a.timestamp !== b.timestamp) return b.timestamp - a.timestamp
    if (a.id === b.id) return 0
    return a.id < b.id ? -1 : 1
  })
}

export function selectStructureEvents (events: StructureEvent[], filter: StructureEventFilter): StructureEvent[] {
  return sortStructureEventsByTimestampDesc(events.filter(event => matchesStructureEventFilter(event, filter)))
}

/**
 * A filtered-out fact is dimmed rather than deleted: the filter is a reading
 * aid, so the layer keeps every fact the host reported and only changes how
 * loudly it is drawn. Selection wins only among the facts the filter keeps.
 */
export function getStructureEventVisualState (
  event: StructureEvent,
  filter: StructureEventFilter,
  selectedId: string | null
): StructureEventVisualState {
  if (!matchesStructureEventFilter(event, filter)) return 'dim'
  return event.id === selectedId ? 'highlight' : 'normal'
}

/** Price text uses the symbol's own precision; an unusable precision falls back to 2. */
export function formatStructureEventLevel (level: number, precision: number): string {
  if (!Number.isFinite(level)) return '--'
  const digits = Number.isInteger(precision) && precision >= 0 && precision <= 8 ? precision : 2
  return level.toFixed(digits)
}

/** Local wall-clock `MM-DD HH:mm`; the year is omitted because the column is narrow. */
export function formatStructureEventTime (timestamp: number): string {
  if (!Number.isFinite(timestamp)) return '--'
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime())) return '--'
  const pad = (value: number): string => (value < 10 ? `0${value}` : `${value}`)
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** A zero width means "not measured yet", which must not dock the list early. */
export function getStructureEventListLayout (contentWidth: number, collapsed: boolean): StructureEventListLayout {
  const side = !(Number.isFinite(contentWidth) && contentWidth > 0 && contentWidth < STRUCTURE_EVENT_LIST_SIDE_MIN_WIDTH)
  if (side) return collapsed ? 'side-strip' : 'side'
  return collapsed ? 'bottom-strip' : 'bottom'
}
