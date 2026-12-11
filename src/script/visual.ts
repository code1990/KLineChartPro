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

import type { PineScriptShapeVisual, PineScriptVisual } from './protocol'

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
 * Private overlay name of a text anchor.
 *
 * A third template rather than a variant of either drawing: a label has one
 * point, no line and no level, and its figure is `text` rather than `line`. One
 * template asking "which of the three am I" on every frame would make `totalStep`
 * mean three things at once.
 */
export const PINE_VISUAL_LABEL_OVERLAY_NAME = '__pro_pine_label'

/**
 * Private overlay name of one shape marker.
 *
 * A fourth template: a marker is a single cross on one bar, and unlike the other
 * three it is created once per *bar* rather than once per visual entry — a
 * `plotshape` is a series, so its overlay count is its marker count.
 */
export const PINE_VISUAL_SHAPE_OVERLAY_NAME = '__pro_pine_shape'

/**
 * Private overlay name of one box.
 *
 * A fifth template, and the only one that draws a `rect`: a rectangle needs two
 * points and a bounding box, where a level needs one and a line needs a segment.
 * It is also the only template whose paint can be a fill, so its styles are
 * computed per overlay rather than fixed.
 */
export const PINE_VISUAL_BOX_OVERLAY_NAME = '__pro_pine_box'

/**
 * The border a box gets when the script named no colour.
 *
 * The same neutral the other four kinds use, so a box does not become the one
 * figure with a colour nobody asked for. A script that wants a different border
 * writes one; the interpreter carries it through as `#rrggbbaa`.
 */
export const PINE_VISUAL_BOX_BORDER_COLOR = '#9AA4B2'

/**
 * One canonical `#rrggbbaa` colour, as the CSS the canvas takes.
 *
 * The runtime stores a colour as eight lower-case hex digits with the alpha last,
 * which is a CSS Colour 4 spelling but not one every canvas call accepts after a
 * version bump. Converting here keeps that assumption in one place: `rgba()` is
 * what `fillStyle` and `strokeStyle` have always taken.
 */
export function pineVisualColor (hex: string): string {
  const red = Number.parseInt(hex.slice(1, 3), 16)
  const green = Number.parseInt(hex.slice(3, 5), 16)
  const blue = Number.parseInt(hex.slice(5, 7), 16)
  const alpha = Number.parseInt(hex.slice(7, 9), 16) / 255
  return `rgba(${red}, ${green}, ${blue}, ${Number(alpha.toFixed(3))})`
}

/**
 * Half the arm length of a cross, in pixels, per size the interpreter can name.
 *
 * Fixed numbers rather than a font-relative measure: a marker is drawn in pixel
 * space like the other three figures, so it needs no re-measurement on resize.
 * `size.auto` never reaches this table — Core writes no `size` for it, and the
 * absent case falls back to `normal`, which is what "auto" means here.
 */
export const PINE_VISUAL_SHAPE_RADII: Readonly<Record<string, number>> = Object.freeze({
  tiny: 3,
  small: 4,
  normal: 5,
  large: 7,
  huge: 9
})

/** The radius when a visual omits `size`. */
export const PINE_VISUAL_SHAPE_DEFAULT_RADIUS = 5

/**
 * One neutral colour for every level. Deliberately outside
 * `PINE_SCRIPT_PLOT_COLORS`: a level is not a series, and it must not look like
 * one when a script plots a value that happens to sit on it.
 */
export const PINE_VISUAL_HLINE_COLOR = '#9AA4B2'

/**
 * How far above its own point a text anchor is drawn, in pixels.
 *
 * A constant, not a style input: the reference's `style`/`size`/`textalign`
 * arguments are outside this build, and a per-label offset would be a number the
 * consumer invented rather than one the script asked for.
 */
export const PINE_VISUAL_LABEL_OFFSET = 4

/** Group id of one script's level layer. */export function pineVisualGroupId (token: string): string {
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
  /** Half-arm length of a marker, in pixels; only a shape uses it. */
  radius?: number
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

/**
 * The text-anchor template.
 *
 * One point in, one `text` figure out. The figure is drawn in pixel space like
 * the core's own text figure, so the offset above the anchor is a constant here
 * rather than a value the interpreter could ask for: this build has no
 * `textalign`/`size`/`color` argument, and a fixed offset is what keeps a label
 * off the bar it belongs to without measuring anything on resize.
 *
 * Exported for the unit tests, for the same reason as the other two templates.
 */
export const PINE_VISUAL_LABEL_TEMPLATE: OverlayTemplate = {
  name: PINE_VISUAL_LABEL_OVERLAY_NAME,
  // One point, so two steps — the same `points + 1` the level template uses. A
  // step count of one would leave the overlay waiting for a coordinate it already
  // has, and `createPointFigures` would never be asked to draw.
  totalStep: 2,
  lock: true,
  createPointFigures: ({ coordinates, overlay }) => {
    const point = coordinates[0]
    if (typeof point?.x !== 'number' || typeof point.y !== 'number') return []
    const text = (overlay.extendData as PineVisualOverlayData | undefined)?.label
    if (typeof text !== 'string' || text.length === 0) return []
    return [
      {
        type: 'text',
        attrs: {
          x: point.x,
          y: point.y - PINE_VISUAL_LABEL_OFFSET,
          text,
          align: 'center',
          baseline: 'bottom'
        }
      }
    ]
  }
}

/**
 * The marker template: one cross, drawn around one point.
 *
 * Two one-pixel segments rather than a glyph, because there is no font in this
 * layer and a glyph would need one. The arms are half as long as the size the
 * script named, and they are drawn in pixel space, so a resize needs no
 * re-measurement: the point moves, the cross moves with it.
 *
 * Exported for the unit tests, for the same reason as the other three templates.
 */
export const PINE_VISUAL_SHAPE_TEMPLATE: OverlayTemplate = {
  name: PINE_VISUAL_SHAPE_OVERLAY_NAME,
  // One point, so two steps — the same `points + 1` the level and label
  // templates use.
  totalStep: 2,
  lock: true,
  createPointFigures: ({ coordinates, overlay }) => {
    const point = coordinates[0]
    if (typeof point?.x !== 'number' || typeof point.y !== 'number') return []
    const radius = (overlay.extendData as PineVisualOverlayData | undefined)?.radius
    const arm =
      typeof radius === 'number' && Number.isFinite(radius) && radius > 0
        ? radius
        : PINE_VISUAL_SHAPE_DEFAULT_RADIUS
    return [
      {
        type: 'line',
        attrs: {
          coordinates: [
            { x: point.x - arm, y: point.y },
            { x: point.x + arm, y: point.y }
          ]
        }
      },
      {
        type: 'line',
        attrs: {
          coordinates: [
            { x: point.x, y: point.y - arm },
            { x: point.x, y: point.y + arm }
          ]
        }
      }
    ]
  }
}

/**
 * The box template.
 *
 * Two points in, one `rect` figure out. The figure's origin is the top-left
 * corner, so the template takes the smaller of the two x's and the smaller of the
 * two y's — a script may write its corners in any order, and `box.new(3, 99, 0,
 * 105)` is the same rectangle as `box.new(0, 105, 3, 99)`. The size is the
 * distance between them, always positive for the same reason.
 *
 * A point Core could not project (an edge far outside the bar array) makes the
 * whole figure absent rather than a rectangle at `NaN`: a missing drawing is
 * honest, a mispositioned one is not. Nothing is clamped, because the snapshot
 * describes the rectangle the script wrote and the pane's clipping is the only
 * thing that decides visibility.
 *
 * Exported for the unit tests, for the same reason as the other four templates.
 */
export const PINE_VISUAL_BOX_TEMPLATE: OverlayTemplate = {
  name: PINE_VISUAL_BOX_OVERLAY_NAME,
  totalStep: 3,
  lock: true,
  createPointFigures: ({ coordinates }) => {
    const first = coordinates[0]
    const second = coordinates[1]
    if (typeof first?.x !== 'number' || typeof first.y !== 'number') return []
    if (typeof second?.x !== 'number' || typeof second.y !== 'number') return []
    if (!Number.isFinite(first.x) || !Number.isFinite(first.y)) return []
    if (!Number.isFinite(second.x) || !Number.isFinite(second.y)) return []
    return [
      {
        type: 'rect',
        attrs: {
          x: Math.min(first.x, second.x),
          y: Math.min(first.y, second.y),
          width: Math.abs(second.x - first.x),
          height: Math.abs(second.y - first.y)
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
  registerOverlay(PINE_VISUAL_LABEL_TEMPLATE)
  registerOverlay(PINE_VISUAL_SHAPE_TEMPLATE)
  registerOverlay(PINE_VISUAL_BOX_TEMPLATE)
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
 * Styles of one box.
 *
 * The only figure whose paint depends on the payload. With no `bgColor` the box
 * is an outline: `style: 'stroke'` and a transparent fill, which the core's rect
 * draw skips outright rather than painting zero-alpha pixels. With one, it is a
 * filled rectangle whose border is a separate colour — that is two style fields,
 * which is exactly why the interpreter carries them as two optional values
 * instead of one.
 *
 * The border falls back to the same neutral the other four kinds use, so a box
 * the script did not colour is not the one drawing with an invented colour.
 */
export function createPineVisualBoxStyles (
  borderColor?: string,
  bgColor?: string
): DeepPartial<OverlayStyle> {
  const border = borderColor === undefined ? PINE_VISUAL_BOX_BORDER_COLOR : pineVisualColor(borderColor)
  return {
    rect: {
      style: bgColor === undefined ? 'stroke' : 'stroke_fill',
      color: bgColor === undefined ? 'transparent' : pineVisualColor(bgColor),
      borderColor: border,
      borderSize: 1,
      borderStyle: 'solid'
    }
  } as DeepPartial<OverlayStyle>
}

/**
 * Styles of one text anchor.
 *
 * The same neutral colour the other two kinds use, ten-pixel text and no padding:
 * the anchor is a mark on the chart, not a badge, so it must not look like a
 * label the host drew. Everything here is fixed; the interpreter exposes no
 * style argument for a label.
 */
export function createPineVisualLabelStyles (): DeepPartial<OverlayStyle> {
  return {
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
 * Styles of one marker.
 *
 * Solid and one pixel, in the same neutral colour every script output uses: the
 * marker is a mark the script made, not a plotted series, so it must not borrow a
 * plot colour. The reference's `color`, `text` and `textcolor` are outside this
 * slice, which is why there is nothing here the source could have asked for.
 */
export function createPineVisualShapeStyles (): DeepPartial<OverlayStyle> {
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
  if (visual.kind === 'label') {
    // The runtime refuses a fractional bar index, a non-finite price and an empty
    // string, so this is the second gate. A payload that got past it would draw
    // text at a coordinate no bar has, or an anchor with nothing to say.
    if (!Number.isSafeInteger(visual.x)) return null
    if (!Number.isFinite(visual.y)) return null
    if (typeof visual.text !== 'string' || visual.text.length === 0) return null
    return {
      name: PINE_VISUAL_LABEL_OVERLAY_NAME,
      groupId,
      paneId: 'candle_pane',
      lock: true,
      points: [{ dataIndex: visual.x, value: visual.y }],
      styles: createPineVisualLabelStyles(),
      extendData: { label: visual.text, index: visual.index }
    }
  }
  if (visual.kind === 'line') {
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
  if (visual.kind === 'box') {
    // The same second gate a line's endpoints get. Either edge may lie outside
    // the bar array — that is a rectangle drawn partly off-screen, and Core's own
    // projection decides what to do with it — but a fractional index or a
    // non-finite price is a payload this build never wrote.
    if (!Number.isSafeInteger(visual.left) || !Number.isSafeInteger(visual.right)) return null
    if (!Number.isFinite(visual.top) || !Number.isFinite(visual.bottom)) return null
    return {
      name: PINE_VISUAL_BOX_OVERLAY_NAME,
      groupId,
      paneId: 'candle_pane',
      lock: true,
      points: [
        { dataIndex: visual.left, value: visual.top },
        { dataIndex: visual.right, value: visual.bottom }
      ],
      styles: createPineVisualBoxStyles(visual.borderColor, visual.bgColor)
    }
  }
  if (visual.kind === 'shape') {
    // A shape is one entry and many drawings, so the plural function fans it out.
    // Reaching here means a caller skipped that step — a bug in this module, not a
    // payload to draw.
    throw new Error('a shape expands to one overlay per marker; use createPineShapeOverlays')
  }
  // A kind this build does not know is a protocol error, not a drawing to skip.
  // `readVisuals` already refuses it, so reaching here means the mirror and the
  // decoder disagree — a state that should fail loudly instead of leaving a
  // chart that is quietly missing whatever the tag meant.
  throw new Error(`unknown pine script visual kind: ${String((visual as { kind?: unknown }).kind)}`)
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
  for (const visual of visuals) {
    if (visual.kind === 'shape') {
      // One entry, many drawings: a shape is a series, so its overlay count is
      // its marker count and every non-`na` bar gets its own cross. They share
      // the entry's `index` because that is the entry they came from, and the
      // bar each sits on is its own `dataIndex`.
      overlays.push(...createPineShapeOverlays(visual, groupId))
      continue
    }
    const overlay = createPineVisualOverlay(visual, groupId)
    if (overlay !== null) overlays.push(overlay)
  }
  return overlays
}

/**
 * Every cross one `plotshape` entry draws, in bar order.
 *
 * The runtime refuses a fractional bar index and a non-finite price, so the two
 * gates here are the second ones, exactly like the other kinds: a payload that
 * got past them would put a marker at a coordinate no bar has. `null` is not a
 * marker at no price — it is the absence of a marker, so it is skipped.
 */
export function createPineShapeOverlays (
  visual: PineScriptShapeVisual,
  groupId: string
): Array<OverlayCreate<PineVisualOverlayData>> {
  const radius =
    visual.size === undefined
      ? PINE_VISUAL_SHAPE_DEFAULT_RADIUS
      : PINE_VISUAL_SHAPE_RADII[visual.size] ?? PINE_VISUAL_SHAPE_DEFAULT_RADIUS
  const overlays: Array<OverlayCreate<PineVisualOverlayData>> = []
  for (let bar = 0; bar < visual.values.length; bar++) {
    const price = visual.values[bar]
    if (price === null || !Number.isFinite(price)) continue
    overlays.push({
      name: PINE_VISUAL_SHAPE_OVERLAY_NAME,
      groupId,
      paneId: 'candle_pane',
      lock: true,
      points: [{ dataIndex: bar, value: price }],
      styles: createPineVisualShapeStyles(),
      extendData: { label: visual.title, index: visual.index, radius }
    })
  }
  return overlays
}
