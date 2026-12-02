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

import { registerOverlay, type DeepPartial, type OverlayCreate, type OverlayStyle, type OverlayTemplate } from 'klinecharts'

/**
 * v1.9 BoS/ChoCH host event layer.
 *
 * The host owns the market-structure analysis; Pro only projects the facts it
 * receives onto the chart. `StructureEvent` is therefore a closed, versioned,
 * JSON-serializable DTO: no styles, callbacks, HTML, formulas, bar arrays or
 * script text. The label, colour and line type are derived here, so the input
 * contract cannot smuggle a visual or an algorithm conclusion.
 */
export type StructureEventKind = 'bos' | 'choch'

export type StructureEventDirection = 'bullish' | 'bearish'

export interface StructureEvent {
  /** Stable and unique inside one list; used for identity, never drawn. */
  id: string
  kind: StructureEventKind
  direction: StructureEventDirection
  /** Timestamp of the swing point that was broken. */
  pivotTimestamp: number
  /** Timestamp where the break was identified. */
  timestamp: number
  /** Finite price level shared by both ends of the structure line. */
  level: number
  /** Whether the host has confirmed the break. Pro does not infer it. */
  confirmed: boolean
}

export type StructureEventClickCallback = (event: StructureEvent) => void

export interface StructureEventValidationError {
  /** `-1` means a list-level error rather than a per-item one. */
  index: number
  message: string
}

export type StructureEventCompileResult =
  | { ok: true, events: StructureEvent[] }
  | { ok: false, error: StructureEventValidationError }

/** Private overlay group; excluded from drawing-object export and Workspace overlays. */
export const STRUCTURE_EVENT_GROUP_ID = '__pro_structure_events'

/** Private overlay name. Fixed visuals; not a public drawing tool. */
export const STRUCTURE_EVENT_OVERLAY_NAME = '__pro_structure_event'

export const STRUCTURE_EVENT_BULLISH_COLOR = '#089981'

export const STRUCTURE_EVENT_BEARISH_COLOR = '#F23645'

const MAX_ID_LENGTH = 128

const KINDS: StructureEventKind[] = ['bos', 'choch']

const DIRECTIONS: StructureEventDirection[] = ['bullish', 'bearish']

const EVENT_KEYS: Array<keyof StructureEvent> = ['id', 'kind', 'direction', 'pivotTimestamp', 'timestamp', 'level', 'confirmed']

export interface StructureEventOverlayData {
  label: string
  event: StructureEvent
}

const fail = (index: number, message: string): StructureEventCompileResult => ({ ok: false, error: { index, message } })

/**
 * Validates the whole list before anything is drawn. A single invalid item
 * rejects the entire list: the caller keeps its previous layer and no partial
 * structure layer can be observed. Unknown fields are rejected so a host never
 * mistakes an ignored visual or algorithm field for an applied one.
 */
export function createStructureEvents (value: unknown): StructureEventCompileResult {
  if (!Array.isArray(value)) {
    return fail(-1, 'structureEvents must be an array')
  }
  const ids = new Set<string>()
  const events: StructureEvent[] = []
  for (let index = 0; index < value.length; index++) {
    const item = value[index] as Partial<StructureEvent> | null | undefined
    if (typeof item !== 'object' || item === null || Array.isArray(item) || Object.getPrototypeOf(item) !== Object.prototype) {
      return fail(index, 'event must be an object')
    }
    if (Object.keys(item).some(key => !EVENT_KEYS.includes(key as keyof StructureEvent))) {
      return fail(index, 'event contains an unknown field')
    }
    if (typeof item.id !== 'string' || item.id.length === 0 || item.id.length > MAX_ID_LENGTH) {
      return fail(index, `id must be a non-empty string of at most ${MAX_ID_LENGTH} characters`)
    }
    if (ids.has(item.id)) {
      return fail(index, `duplicate id "${item.id}"`)
    }
    if (!KINDS.includes(item.kind as StructureEventKind)) {
      return fail(index, 'kind must be "bos" or "choch"')
    }
    if (!DIRECTIONS.includes(item.direction as StructureEventDirection)) {
      return fail(index, 'direction must be "bullish" or "bearish"')
    }
    if (!Number.isFinite(item.pivotTimestamp)) {
      return fail(index, 'pivotTimestamp must be a finite number')
    }
    if (!Number.isFinite(item.timestamp)) {
      return fail(index, 'timestamp must be a finite number')
    }
    if ((item.pivotTimestamp as number) > (item.timestamp as number)) {
      return fail(index, 'pivotTimestamp must not be after timestamp')
    }
    if (!Number.isFinite(item.level)) {
      return fail(index, 'level must be a finite number')
    }
    if (typeof item.confirmed !== 'boolean') {
      return fail(index, 'confirmed must be a boolean')
    }
    ids.add(item.id)
    events.push({
      id: item.id,
      kind: item.kind as StructureEventKind,
      direction: item.direction as StructureEventDirection,
      pivotTimestamp: item.pivotTimestamp as number,
      timestamp: item.timestamp as number,
      level: item.level as number,
      confirmed: item.confirmed
    })
  }
  return { ok: true, events }
}

/** Reads the `StructureEvent` carried by an overlay's `extendData`. */
export function readStructureEvent (value: unknown): StructureEvent | null {
  const data = value as Partial<StructureEventOverlayData> | null | undefined
  const event = data?.event as Partial<StructureEvent> | undefined
  if (typeof event !== 'object' || event === null) return null
  if (EVENT_KEYS.some(key => event[key] === undefined)) return null
  return {
    id: event.id as string,
    kind: event.kind as StructureEventKind,
    direction: event.direction as StructureEventDirection,
    pivotTimestamp: event.pivotTimestamp as number,
    timestamp: event.timestamp as number,
    level: event.level as number,
    confirmed: event.confirmed as boolean
  }
}

/**
 * Fixed label: the kind, an arrow for the direction and a `?` while the host
 * has not confirmed the break. The price level is not repeated in the text; it
 * is the vertical position of the line.
 */
export function getStructureEventLabel (event: StructureEvent): string {
  const kind = event.kind === 'bos' ? 'BoS' : 'ChoCH'
  const arrow = event.direction === 'bullish' ? '\u25B2' : '\u25BC'
  return `${kind} ${arrow}${event.confirmed ? '' : '?'}`
}

export function getStructureEventColor (event: StructureEvent): string {
  return event.direction === 'bullish' ? STRUCTURE_EVENT_BULLISH_COLOR : STRUCTURE_EVENT_BEARISH_COLOR
}

/**
 * Three visual states of one fact. `normal` is the projection F2 owns; the
 * other two are temporary layer styles written with `overrideOverlay` while a
 * list selection or a filter is active, and every state names the same keys so
 * going back to `normal` restores the projection exactly.
 */
export type StructureEventVisualState = 'normal' | 'highlight' | 'dim'

/** `#RRGGBB` to `rgba()`: the fade keeps the hue readable instead of turning grey. */
function withAlpha (hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** Confirmed breaks are solid, provisional ones dashed; both colours are fixed. */
export function createStructureEventOverlayStyles (event: StructureEvent, state: StructureEventVisualState = 'normal'): OverlayCreate['styles'] {
  const color = getStructureEventColor(event)
  const dim = state === 'dim'
  const highlighted = state === 'highlight'
  return {
    line: {
      color: dim ? withAlpha(color, 0.32) : color,
      size: highlighted ? 2 : 1,
      style: event.confirmed ? 'solid' : 'dashed',
      dashedValue: [4, 4]
    },
    text: {
      color: dim ? 'rgba(255, 255, 255, 0.62)' : '#FFFFFF',
      size: highlighted ? 11 : 10,
      weight: 'bold',
      backgroundColor: dim ? withAlpha(color, 0.32) : color,
      paddingLeft: 4,
      paddingRight: 4,
      paddingTop: 2,
      paddingBottom: 2,
      borderRadius: 2
    }
  } as DeepPartial<OverlayStyle>
}

/**
 * Stateless template: two points (`pivotTimestamp`/`level` to
 * `timestamp`/`level`), a horizontal line and a tag near the right end. Both
 * figures are hit-testable, so clicking either one reports the same immutable
 * snapshot through the overlay's `onClick`.
 */
const structureEventTemplate: OverlayTemplate<StructureEventOverlayData> = {
  name: STRUCTURE_EVENT_OVERLAY_NAME,
  totalStep: 3,
  lock: true,
  createPointFigures: ({ overlay, coordinates, bounding }) => {
    const start = coordinates[0]
    const end = coordinates[1]
    const figures: Array<{ type: string, attrs: unknown }> = [
      { type: 'line', attrs: { coordinates: [{ x: start.x, y: start.y }, { x: end.x, y: end.y }] } }
    ]
    const label = typeof overlay.extendData?.label === 'string' ? overlay.extendData.label : ''
    if (label.length > 0) {
      // Keep the tag inside the pane: above the line when there is room, below
      // it near the top edge, and right/left aligned close to the side edges.
      const above = start.y >= 24
      const width = typeof bounding?.width === 'number' ? bounding.width : 0
      const align = width <= 0 ? 'center' : (end.x > width - 40 ? 'right' : (end.x < 40 ? 'left' : 'center'))
      figures.push({
        type: 'text',
        attrs: {
          x: end.x,
          y: above ? start.y - 4 : start.y + 4,
          text: label,
          align,
          baseline: above ? 'bottom' : 'top'
        }
      })
    }
    return figures
  }
}

let registered = false

/**
 * Registers the private template on the `klinecharts` module Pro itself uses.
 * Called from the component before `init()`, so a host that bundles two copies
 * of the core still gets the template in the instance that draws the chart.
 */
export function registerStructureEventOverlay (): void {
  if (registered) return
  registerOverlay(structureEventTemplate)
  registered = true
}
