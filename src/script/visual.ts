/**
 * P13.1: the private overlay layer a script's visual outputs are drawn into.
 *
 * The interpreter never touches the chart: it returns a frozen snapshot
 * (`hline` levels and the lines that survived the run) and this module is the
 * only place that turns them into something drawn. Three rules keep the layer
 * honest:
 *
 *   - it is a private group per script, `lock: true`, and excluded from the
 *     drawing manager, the drawing export and `Workspace.overlays` — a level is
 *     derived from script source, so restoring it from a saved drawing list
 *     would let the two disagree;
 *   - it is rebuilt as a whole from the latest successful calculation, so a
 *     level or a line cannot survive a source change that removed it;
 *   - it is drawn from `value` points only, never from pixels or timestamps, so
 *     a resize, a scroll and a data reload need no re-measurement here.
 */

import { registerOverlay, type DeepPartial, type OverlayCreate, type OverlayStyle, type OverlayTemplate } from 'klinecharts'

import type { PineScriptVisual } from './protocol'

/** Prefix of every private group; the script token is appended per script. */
export const PINE_VISUAL_GROUP_PREFIX = '__pro_pine_visual'

/** Private overlay name of a level. Fixed visuals; not a public drawing tool. */
export const PINE_VISUAL_OVERLAY_NAME = '__pro_pine_hline'

/**
 * Private overlay name of a line.
 *
 * A second template rather than a branch inside the first: the two draw
 * different figures from different point counts, and one template that had to
 * ask "is this a level" on every frame would make `totalStep` mean two things.
 */
export const PINE_VISUAL_LINE_OVERLAY_NAME = '__pro_pine_line'

/**
 * One neutral colour for every level. Deliberately outside
 * `PINE_SCRIPT_PLOT_COLORS`: a level is not a series, and it must not look like
 * one when a script plots a value that happens to sit on it.
 */
export const PINE_VISUAL_HLINE_COLOR = '#9AA4B2'

/** Group id of one script's level layer. */
export function pineVisualGroupId (token: string): string {
  return `${PINE_VISUAL_GROUP_PREFIX}:${token}`
}

/**
 * Whether an overlay group belongs to the script level layer.
 *
 * Group ids are compared by prefix rather than by equality because there is one
 * group per script: the drawing manager, the drawing export and the Workspace
 * serializer all have to drop every one of them. The separator is part of the
 * test, so a host group that merely starts with the same letters is still the
 * host's.
 */
export function isPineVisualGroup (groupId: string | undefined): boolean {
  return typeof groupId === 'string' && groupId.startsWith(`${PINE_VISUAL_GROUP_PREFIX}:`)
}

interface PineVisualOverlayData {
  label: string
  index: number
}

/**
 * The overlays the user owns: everything except the script level layer.
 *
 * Used by the drawing manager, the drawing export and the Workspace serializer,
 * which all have to see the same list. Keeping it one function is what stops a
 * sixth call site from forgetting one of them.
 */
export function withoutPineVisuals<T extends { groupId?: string }> (overlays: T[]): T[] {
  return overlays.filter(overlay => !isPineVisualGroup(overlay.groupId))
}

/**
 * The level template.
 *
 * Exported for the unit tests only: they call `createPointFigures` directly,
 * because a template's figures are the one part of this layer a test can pin
 * without a chart. Nothing outside this module is expected to register it.
 */
export const PINE_VISUAL_HLINE_TEMPLATE: OverlayTemplate<PineVisualOverlayData> = {
  name: PINE_VISUAL_OVERLAY_NAME,
  // One point: a level has no second end. `totalStep` therefore completes on the
  // first point, which is also why the layer is never left mid-drawing.
  totalStep: 2,
  lock: true,
  createPointFigures: ({ overlay, coordinates, bounding }) => {
    const y = coordinates[0]?.y
    if (typeof y !== 'number') return []
    const width = typeof bounding?.width === 'number' ? bounding.width : 0
    const figures: Array<{ type: string, attrs: unknown }> = [
      { type: 'line', attrs: { coordinates: [{ x: 0, y }, { x: width, y }] } }
    ]
    const label = typeof overlay.extendData?.label === 'string' ? overlay.extendData.label : ''
    if (label.length > 0) {
      // Above the line when there is room, below it near the top edge, so the
      // text never leaves the pane and never sits on the price axis.
      const above = y >= 18
      figures.push({
        type: 'text',
        attrs: {
          x: 4,
          y: above ? y - 3 : y + 3,
          text: label,
          align: 'left',
          baseline: above ? 'bottom' : 'top'
        }
      })
    }
    return figures
  }
}

/**
 * One segment: two `{ dataIndex, value }` points, drawn as one figure.
 *
 * `dataIndex` is the chart's own bar index, which equals the script's
 * `bar_index` — the worker is handed the same array `calc` receives — so no
 * timestamp lookup or pixel measurement happens here. A coordinate left of the
 * first bar or ahead of the last one still has a pixel position (the axis
 * extrapolates linearly), which is what lets a line point into the future.
 *
 * `totalStep: 3` because two points complete a segment; the template never draws
 * interactively (`lock: true`), but a wrong step count would make Core consider
 * a created overlay unfinished.
 *
 * Exported for the unit tests, for the same reason as the level template.
 */
export const PINE_VISUAL_LINE_TEMPLATE: OverlayTemplate = {
  name: PINE_VISUAL_LINE_OVERLAY_NAME,
  totalStep: 3,
  lock: true,
  createPointFigures: ({ coordinates }) => {
    const start = coordinates[0]
    const end = coordinates[1]
    if (typeof start?.x !== 'number' || typeof start.y !== 'number') return []
    if (typeof end?.x !== 'number' || typeof end.y !== 'number') return []
    return [
      {
        type: 'line',
        attrs: {
          coordinates: [
            { x: start.x, y: start.y },
            { x: end.x, y: end.y }
          ]
        }
      }
    ]
  }
}

let registered = false

/**
 * Registers the private template on the `klinecharts` module Pro itself uses.
 *
 * Called from the component before `init()`, for the same reason the structure
 * layer does: a host that bundles two copies of the core still gets the template
 * in the instance that draws the chart.
 */
export function registerPineVisualOverlay (): void {
  if (registered) return
  registerOverlay(PINE_VISUAL_HLINE_TEMPLATE)
  registerOverlay(PINE_VISUAL_LINE_TEMPLATE)
  registered = true
}

/**
 * Styles of one level.
 *
 * Dashed and one pixel wide: a level is a reference, not a plotted value, and
 * the fixed style is what makes that legible without a format dialog — the
 * reference's `linestyle`/`linewidth`/`color` inputs are not part of this slice.
 */
export function createPineVisualStyles (): DeepPartial<OverlayStyle> {
  return {
    line: {
      color: PINE_VISUAL_HLINE_COLOR,
      size: 1,
      style: 'dashed',
      dashedValue: [4, 4]
    },
    text: {
      color: PINE_VISUAL_HLINE_COLOR,
      size: 10,
      backgroundColor: 'transparent',
      paddingLeft: 0,
      paddingRight: 0,
      paddingTop: 0,
      paddingBottom: 0
    }
  } as DeepPartial<OverlayStyle>
}

/**
 * Styles of one line.
 *
 * Solid, one pixel, and the same neutral colour a level uses. Both are script
 * output rather than a plotted series, so they share the colour that is
 * deliberately outside `PINE_SCRIPT_PLOT_COLORS`; the line type is what
 * separates a reference level from a segment. The reference's `color`, `style`
 * and `width` arguments are not part of this slice, so this is fixed.
 */
export function createPineVisualLineStyles (): DeepPartial<OverlayStyle> {
  return {
    line: {
      color: PINE_VISUAL_HLINE_COLOR,
      size: 1,
      style: 'solid'
    }
  } as DeepPartial<OverlayStyle>
}

/**
 * One overlay per level, or `null` when there is nothing to draw.
 *
 * A level with `price: null` is a run that had no bars, so the argument was never
 * evaluated: drawing it would mean inventing a level, and skipping it is the only
 * truthful answer. The same `null` is what a host sees for a script that declared
 * no levels at all — an empty list — so nothing here has to guess.
 */
export function createPineVisualOverlay (visual: PineScriptVisual, groupId: string): OverlayCreate<PineVisualOverlayData> | null {
  if (visual.kind === 'hline') {
    if (visual.price === null || !Number.isFinite(visual.price)) return null
    return {
      name: PINE_VISUAL_OVERLAY_NAME,
      groupId,
      paneId: 'candle_pane',
      lock: true,
      points: [{ value: visual.price }],
      styles: createPineVisualStyles(),
      extendData: { label: visual.title, index: visual.index }
    }
  }
  if (visual.kind !== 'line') return null
  // The runtime already refuses a fractional bar index and a non-finite price,
  // so this is the second gate, not the first: a payload that got past it would
  // make Core draw a segment at a coordinate no bar has.
  if (!Number.isSafeInteger(visual.x1) || !Number.isSafeInteger(visual.x2)) return null
  if (!Number.isFinite(visual.y1) || !Number.isFinite(visual.y2)) return null
  return {
    name: PINE_VISUAL_LINE_OVERLAY_NAME,
    groupId,
    paneId: 'candle_pane',
    lock: true,
    points: [
      { dataIndex: visual.x1, value: visual.y1 },
      { dataIndex: visual.x2, value: visual.y2 }
    ],
    styles: createPineVisualLineStyles()
  }
}

/**
 * Every overlay one script's visuals need, in list order.
 *
 * The whole list is built from one calculation, so the caller can replace the
 * layer as a unit: a visual has no identity beyond its position in the result,
 * and a partial update would leave a removed level or line on the chart. Entries
 * that draw nothing (`price: null`, or a coordinate that could never be drawn)
 * are dropped here rather than by the caller, so "what is on the chart" has
 * exactly one answer.
 *
 * Levels come first because the interpreter emits them first: declarations are a
 * stable prefix, so drawing a line never renumbers a level.
 */
export function createPineVisualOverlays (visuals: readonly PineScriptVisual[], token: string): Array<OverlayCreate<PineVisualOverlayData>> {
  const groupId = pineVisualGroupId(token)
  const overlays: Array<OverlayCreate<PineVisualOverlayData>> = []
  visuals.forEach(visual => {
    const overlay = createPineVisualOverlay(visual, groupId)
    if (overlay !== null) overlays.push(overlay)
  })
  return overlays
}
