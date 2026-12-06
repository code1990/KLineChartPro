/**
 * P13.1: the private overlay layer a script's visual outputs are drawn into.
 *
 * The interpreter never touches the chart: it returns frozen declarations
 * (`hline` levels) and this module is the only place that turns them into
 * something drawn. Three rules keep the layer honest:
 *
 *   - it is a private group per script, `lock: true`, and excluded from the
 *     drawing manager, the drawing export and `Workspace.overlays` — a level is
 *     derived from script source, so restoring it from a saved drawing list
 *     would let the two disagree;
 *   - it is rebuilt as a whole from the latest successful calculation, so a
 *     level cannot survive a source change that removed it;
 *   - it is drawn from `value` points only, never from pixels or timestamps, so
 *     a resize, a scroll and a data reload need no re-measurement here.
 */

import { registerOverlay, type DeepPartial, type OverlayCreate, type OverlayStyle, type OverlayTemplate } from 'klinecharts'

import type { PineScriptVisual } from './protocol'

/** Prefix of every private group; the script token is appended per script. */
export const PINE_VISUAL_GROUP_PREFIX = '__pro_pine_visual'

/** Private overlay name. Fixed visuals; not a public drawing tool. */
export const PINE_VISUAL_OVERLAY_NAME = '__pro_pine_hline'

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

const hlineTemplate: OverlayTemplate<PineVisualOverlayData> = {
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
  registerOverlay(hlineTemplate)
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
 * One overlay per level, or `null` when there is nothing to draw.
 *
 * A level with `price: null` is a run that had no bars, so the argument was never
 * evaluated: drawing it would mean inventing a level, and skipping it is the only
 * truthful answer. The same `null` is what a host sees for a script that declared
 * no levels at all — an empty list — so nothing here has to guess.
 */
export function createPineVisualOverlay (visual: PineScriptVisual, groupId: string): OverlayCreate<PineVisualOverlayData> | null {
  if (visual.kind !== 'hline') return null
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

/**
 * Every overlay one script's levels need, in source order.
 *
 * The whole list is built from one calculation, so the caller can replace the
 * layer as a unit: a level has no identity beyond its position in the source,
 * and a partial update would leave a removed level on the chart. Entries that
 * draw nothing (`price: null`) are dropped here rather than by the caller, so
 * "which levels exist" has exactly one answer.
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
