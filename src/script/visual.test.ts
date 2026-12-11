/**
 * P13.1/P13.2: the private overlay layer a script's visuals are drawn into.
 *
 * These pin the layer's contract rather than its pixels: what may be drawn, what
 * must never be drawn, and how the layer is kept out of everything the user owns
 * (drawings, drawing export, Workspace overlays).
 */

import { describe, expect, test } from 'vitest'

import {
  PINE_VISUAL_BOX_BORDER_COLOR,
  PINE_VISUAL_BOX_OVERLAY_NAME,
  PINE_VISUAL_BOX_TEMPLATE,
  PINE_VISUAL_GROUP_PREFIX,
  PINE_VISUAL_HLINE_COLOR,
  PINE_VISUAL_HLINE_TEMPLATE,
  PINE_VISUAL_LABEL_OFFSET,
  PINE_VISUAL_LABEL_OVERLAY_NAME,
  PINE_VISUAL_LABEL_TEMPLATE,
  PINE_VISUAL_LINE_OVERLAY_NAME,
  PINE_VISUAL_LINE_TEMPLATE,
  PINE_VISUAL_OVERLAY_NAME,
  PINE_VISUAL_SHAPE_DEFAULT_RADIUS,
  PINE_VISUAL_SHAPE_OVERLAY_NAME,
  PINE_VISUAL_SHAPE_RADII,
  PINE_VISUAL_SHAPE_TEMPLATE,
  createPineShapeOverlays,
  createPineVisualBoxStyles,
  createPineVisualLabelStyles,
  createPineVisualLineStyles,
  createPineVisualOverlay,
  createPineVisualOverlays,
  createPineVisualShapeStyles,
  createPineVisualStyles,
  isPineVisualGroup,
  pineVisualColor,
  pineVisualGroupId,
  withoutPineVisuals
} from './visual'
import type { PineScriptBoxVisual, PineScriptShapeVisual, PineScriptVisual } from './protocol'

const level = (price: number | null, index = 0, title = 'level'): PineScriptVisual => ({
  kind: 'hline',
  index,
  title,
  price
})

const anchor = (x: number, y: number, text = 'entry', index = 0): PineScriptVisual => ({
  kind: 'label',
  index,
  x,
  y,
  text
})

const segment = (x1: number, y1: number, x2: number, y2: number, index = 0): PineScriptVisual => ({
  kind: 'line',
  index,
  x1,
  y1,
  x2,
  y2
})

const marker = (
  values: Array<number | null>,
  index = 0,
  title = 'marker',
  size?: PineScriptShapeVisual['size']
): PineScriptShapeVisual => ({
  kind: 'shape',
  index,
  title,
  ...(size === undefined ? {} : { size }),
  values
})

const rectangle = (
  left: number,
  top: number,
  right: number,
  bottom: number,
  index = 0,
  colours: Pick<PineScriptBoxVisual, 'borderColor' | 'bgColor'> = {}
): PineScriptBoxVisual => ({
  kind: 'box',
  index,
  left,
  top,
  right,
  bottom,
  ...colours
})

describe('group identity', () => {
  test('a group id carries the script token under the private prefix', () => {
    expect(pineVisualGroupId('1:a:abc')).toBe(`${PINE_VISUAL_GROUP_PREFIX}:1:a:abc`)
    expect(isPineVisualGroup(pineVisualGroupId('1:a:abc'))).toBe(true)
  })

  test('every script gets its own group, so one removal cannot drop another', () => {
    expect(pineVisualGroupId('1:a:x')).not.toBe(pineVisualGroupId('1:b:x'))
  })

  test('the prefix test matches the layer only, not a user group that starts the same', () => {
    expect(isPineVisualGroup(undefined)).toBe(false)
    expect(isPineVisualGroup('__pro_chart_events')).toBe(false)
    expect(isPineVisualGroup('__pro_structure_events')).toBe(false)
    expect(isPineVisualGroup('levels')).toBe(false)
    expect(isPineVisualGroup(`${PINE_VISUAL_GROUP_PREFIX}_not_ours`)).toBe(false)
    expect(isPineVisualGroup(`${PINE_VISUAL_GROUP_PREFIX}:1:a:x`)).toBe(true)
  })
})

describe('what the user owns', () => {
  test('the level layer is dropped from every user-facing overlay list', () => {
    const overlays = [
      { id: 'a', groupId: '__pro_pine_visual:1:a:x' },
      { id: 'b', groupId: '__pro_pine_visual:1:b:y' },
      { id: 'c', groupId: 'levels' },
      { id: 'd', groupId: undefined }
    ]
    expect(withoutPineVisuals(overlays).map(overlay => overlay.id)).toEqual(['c', 'd'])
  })

  test('a list with no level layer is returned unchanged in content', () => {
    const overlays = [{ id: 'a', groupId: 'levels' }]
    expect(withoutPineVisuals(overlays)).toEqual(overlays)
  })
})

describe('a whole layer', () => {
  test('one calculation builds one overlay per level, in source order', () => {
    const overlays = createPineVisualOverlays([level(112, 0, 'upper'), level(100, 1, 'lower')], '1:a:x')
    expect(overlays.map(overlay => overlay.extendData)).toEqual([
      { label: 'upper', index: 0 },
      { label: 'lower', index: 1 }
    ])
    expect(overlays.map(overlay => overlay.points)).toEqual([[{ value: 112 }], [{ value: 100 }]])
    expect(new Set(overlays.map(overlay => overlay.groupId))).toEqual(new Set([pineVisualGroupId('1:a:x')]))
  })

  test('a level that draws nothing is dropped from the layer, not left as a hole', () => {
    const overlays = createPineVisualOverlays([level(null, 0, 'a'), level(2, 1, 'b')], 'g')
    expect(overlays).toHaveLength(1)
    expect(overlays[0]?.extendData).toEqual({ label: 'b', index: 1 })
  })

  test('no visuals build no overlays', () => {
    expect(createPineVisualOverlays([], 'g')).toEqual([])
  })

  test('levels and lines keep the interpreter order, each with its own template', () => {
    const overlays = createPineVisualOverlays([level(50, 0, 'mid'), segment(0, 10, 2, 20, 1)], 'g')
    expect(overlays.map(overlay => overlay.name)).toEqual([PINE_VISUAL_OVERLAY_NAME, PINE_VISUAL_LINE_OVERLAY_NAME])
    expect(overlays.map(overlay => overlay.points)).toEqual([
      [{ value: 50 }],
      [{ dataIndex: 0, value: 10 }, { dataIndex: 2, value: 20 }]
    ])
    expect(new Set(overlays.map(overlay => overlay.groupId))).toEqual(new Set([pineVisualGroupId('g')]))
  })

  test('a line that cannot be drawn is dropped, not left as a hole', () => {
    const overlays = createPineVisualOverlays([segment(0.5, 1, 1, 2, 0), segment(1, 3, 2, 4, 1)], 'g')
    expect(overlays).toHaveLength(1)
    expect(overlays[0]?.points).toEqual([{ dataIndex: 1, value: 3 }, { dataIndex: 2, value: 4 }])
  })
})

describe('what is drawn', () => {
  test('a level becomes one locked, value-only point in its own group', () => {
    const overlay = createPineVisualOverlay(level(20), pineVisualGroupId('1:a:x'))
    expect(overlay).not.toBeNull()
    expect(overlay?.name).toBe(PINE_VISUAL_OVERLAY_NAME)
    expect(overlay?.groupId).toBe(`${PINE_VISUAL_GROUP_PREFIX}:1:a:x`)
    expect(overlay?.paneId).toBe('candle_pane')
    expect(overlay?.lock).toBe(true)
    // A value, not a timestamp or a pixel: that is what makes a resize and a
    // scroll free of any work in this layer.
    expect(overlay?.points).toEqual([{ value: 20 }])
    expect(overlay?.extendData).toEqual({ label: 'level', index: 0 })
  })

  test('the title travels with the overlay instead of being invented from the index', () => {
    expect(createPineVisualOverlay(level(1, 3, 'upper'), 'g')?.extendData).toEqual({ label: 'upper', index: 3 })
  })

  test('a level of zero is a level, not an absent one', () => {
    expect(createPineVisualOverlay(level(0), 'g')?.points).toEqual([{ value: 0 }])
  })

  test('a null level draws nothing', () => {
    // `null` means the run had no bars, so the argument was never evaluated.
    expect(createPineVisualOverlay(level(null), 'g')).toBeNull()
  })

  test('a non-finite level draws nothing', () => {
    expect(createPineVisualOverlay(level(Number.POSITIVE_INFINITY), 'g')).toBeNull()
    expect(createPineVisualOverlay(level(Number.NaN), 'g')).toBeNull()
  })

  test('an unknown kind is refused, not skipped', () => {
    // `readVisuals` already rejects an unknown tag, so reaching this function
    // with one means the mirror and the decoder disagree. Drawing nothing would
    // hide that behind a chart that is quietly missing a visual.
    const foreign = { kind: 'fill', index: 0, title: 'a', price: 1 } as unknown as PineScriptVisual
    expect(() => createPineVisualOverlay(foreign, 'g')).toThrow(/unknown pine script visual kind: fill/)
  })

  test('a label becomes one point at its bar and price', () => {
    const overlay = createPineVisualOverlay(anchor(2, 101), 'g')
    expect(overlay?.name).toBe(PINE_VISUAL_LABEL_OVERLAY_NAME)
    expect(overlay?.points).toEqual([{ dataIndex: 2, value: 101 }])
    expect(overlay?.extendData).toEqual({ label: 'entry', index: 0 })
  })

  test('an updated label draws the final position and text, not the ones it was created with', () => {
    // I17.7: the interpreter rewrites `x`, `y` and `text` in place and hands over
    // the final snapshot only. Pro is a pure function of that DTO, so the overlay
    // has to carry the new values — a cache keyed by `index` would keep the old
    // ones and no compiler would notice.
    const created = createPineVisualOverlay(anchor(4, 103, 'entry'), 'g')
    const updated = createPineVisualOverlay(anchor(110, 120, 'latest', 0), 'g')
    expect(created?.points).toEqual([{ dataIndex: 4, value: 103 }])
    expect(created?.extendData).toEqual({ label: 'entry', index: 0 })
    expect(updated?.points).toEqual([{ dataIndex: 110, value: 120 }])
    expect(updated?.extendData).toEqual({ label: 'latest', index: 0 })
    expect(updated?.name).toBe(PINE_VISUAL_LABEL_OVERLAY_NAME)
  })

  test('two anchors copied from one creation point stay two overlays', () => {
    // I17.8: `label.copy` hands over a second entry with the same `x`, `y` and
    // text. The only thing telling the two apart is `index`, so a consumer that
    // keyed its layer by the drawn values would paint one label where the script
    // asked for two — a mistake no single-anchor test could notice.
    const copies = createPineVisualOverlays([anchor(0, 100, 'entry', 0), anchor(0, 100, 'entry', 1)], 'g')
    expect(copies).toHaveLength(2)
    expect(copies.map(overlay => overlay.extendData)).toEqual([
      { label: 'entry', index: 0 },
      { label: 'entry', index: 1 }
    ])
    expect(copies[0]?.points).toEqual([{ dataIndex: 0, value: 100 }])
    expect(copies[1]?.points).toEqual([{ dataIndex: 0, value: 100 }])
    expect(copies[0]?.name).toBe(copies[1]?.name)
    expect(copies[0]?.groupId).toBe(copies[1]?.groupId)

    // And once they diverge, each entry keeps its own values: the copy is a
    // snapshot, not a second view of the source.
    const diverged = createPineVisualOverlays(
      [anchor(0, 100, 'entry', 0), anchor(2, 103, 'copy moved', 1)],
      'g'
    )
    expect(diverged.map(overlay => overlay.points)).toEqual([
      [{ dataIndex: 0, value: 100 }],
      [{ dataIndex: 2, value: 103 }]
    ])
    expect(diverged.map(overlay => overlay.extendData)).toEqual([
      { label: 'entry', index: 0 },
      { label: 'copy moved', index: 1 }
    ])
  })

  test('a label the script read back draws exactly like one it never touched', () => {
    // I17.9: reading `x`, `y` or `text` adds nothing to the DTO — a label read on
    // every bar and a label only created carry the same five fields, so Pro cannot
    // and should not draw them differently. The failure this rules out is a reader
    // that left a trace (an extra key, a second entry) and a layer that reacted.
    const read = createPineVisualOverlay(anchor(5, 107, 'read every bar'), 'g')
    const untouched = createPineVisualOverlay(anchor(5, 107, 'read every bar'), 'g')
    expect(read).toEqual(untouched)
    expect(Object.keys(anchor(5, 107, 'read every bar') as object).sort()).toEqual([
      'index',
      'kind',
      'text',
      'x',
      'y'
    ])

    // And a layer built from a read anchor has one entry, not two: the read is not
    // a visual of its own.
    expect(createPineVisualOverlays([anchor(5, 107, 'read every bar')], 'g')).toHaveLength(1)
  })

  test('a label with an empty string or a fractional bar draws nothing', () => {
    expect(createPineVisualOverlay(anchor(0, 100, ''), 'g')).toBeNull()
    expect(createPineVisualOverlay(anchor(0.5, 100), 'g')).toBeNull()
    expect(createPineVisualOverlay(anchor(0, Number.NaN), 'g')).toBeNull()
  })

  test('the label template draws text above its point, never a line', () => {
    expect(PINE_VISUAL_LABEL_TEMPLATE.totalStep).toBe(2)
    const figures = PINE_VISUAL_LABEL_TEMPLATE.createPointFigures?.({
      overlay: { extendData: { label: 'entry', index: 0 } },
      coordinates: [{ x: 40, y: 80 }]
    } as never) as Array<{ type: string, attrs: { x: number, y: number, text: string, align: string, baseline: string } }>
    expect(figures).toHaveLength(1)
    expect(figures[0]?.type).toBe('text')
    expect(figures[0]?.attrs).toMatchObject({
      x: 40,
      y: 80 - PINE_VISUAL_LABEL_OFFSET,
      text: 'entry',
      align: 'center',
      baseline: 'bottom'
    })
  })

  test('the label style is the same neutral colour as the other two kinds', () => {
    const styles = createPineVisualLabelStyles()
    expect(styles.text).toMatchObject({ color: PINE_VISUAL_HLINE_COLOR, size: 10 })
  })

  test('three kinds coexist in one layer, in interpreter order', () => {
    const overlays = createPineVisualOverlays(
      [level(50, 0, 'level'), segment(0, 100, 1, 101, 1), anchor(2, 102, 'entry', 2)],
      'g'
    )
    expect(overlays.map(overlay => overlay.name)).toEqual([
      PINE_VISUAL_OVERLAY_NAME,
      PINE_VISUAL_LINE_OVERLAY_NAME,
      PINE_VISUAL_LABEL_OVERLAY_NAME
    ])
    expect(overlays.every(overlay => overlay.groupId === pineVisualGroupId('g'))).toBe(true)
  })

  test('the style is fixed: dashed, one pixel, one neutral colour', () => {
    const styles = createPineVisualStyles()
    expect(styles.line).toMatchObject({ color: PINE_VISUAL_HLINE_COLOR, size: 1, style: 'dashed' })
    expect(styles.text).toMatchObject({ color: PINE_VISUAL_HLINE_COLOR, size: 10 })
  })

  test('the level template still draws one horizontal line from one point', () => {
    // Pinned here as well because the two templates share the layer: a change
    // that made a level need two points would break every existing script.
    expect(PINE_VISUAL_HLINE_TEMPLATE.totalStep).toBe(2)
    const figures = PINE_VISUAL_HLINE_TEMPLATE.createPointFigures?.({
      overlay: { extendData: { label: 'upper', index: 0 } },
      coordinates: [{ x: 0, y: 30 }],
      bounding: { width: 200 }
    } as never) as Array<{ type: string, attrs: { coordinates: Array<{ x: number, y: number }> } }>
    expect(figures[0]?.type).toBe('line')
    expect(figures[0]?.attrs.coordinates).toEqual([{ x: 0, y: 30 }, { x: 200, y: 30 }])
    expect(figures[1]?.type).toBe('text')
  })
})

describe('a segment', () => {
  test('two points, in chart bar indexes, in its own group and template', () => {
    const overlay = createPineVisualOverlay(segment(0, 10, 2, 20), pineVisualGroupId('1:a:x'))
    expect(overlay).not.toBeNull()
    expect(overlay?.name).toBe(PINE_VISUAL_LINE_OVERLAY_NAME)
    expect(overlay?.groupId).toBe(`${PINE_VISUAL_GROUP_PREFIX}:1:a:x`)
    expect(overlay?.paneId).toBe('candle_pane')
    expect(overlay?.lock).toBe(true)
    // `dataIndex`, not a timestamp and not a pixel: the script's `bar_index` is
    // the chart's bar index, so a resize and a scroll need no work here.
    expect(overlay?.points).toEqual([{ dataIndex: 0, value: 10 }, { dataIndex: 2, value: 20 }])
  })

  test('a segment is solid, one pixel, and the same neutral colour as a level', () => {
    const styles = createPineVisualLineStyles()
    expect(styles.line).toMatchObject({ color: PINE_VISUAL_HLINE_COLOR, size: 1, style: 'solid' })
  })

  test('a coordinate left of the first bar is still a segment', () => {
    // The interpreter allows a negative bar index; the axis extrapolates, so the
    // endpoint is simply off-screen rather than absent.
    expect(createPineVisualOverlay(segment(-10, 1, 0, 2), 'g')?.points).toEqual([
      { dataIndex: -10, value: 1 },
      { dataIndex: 0, value: 2 }
    ])
  })

  test('a fractional bar index draws nothing', () => {
    expect(createPineVisualOverlay(segment(1.5, 1, 2, 2), 'g')).toBeNull()
    expect(createPineVisualOverlay(segment(1, 1, 2.5, 2), 'g')).toBeNull()
  })

  test('a non-finite price draws nothing', () => {
    expect(createPineVisualOverlay(segment(0, Number.POSITIVE_INFINITY, 1, 2), 'g')).toBeNull()
    expect(createPineVisualOverlay(segment(0, 1, 1, Number.NaN), 'g')).toBeNull()
  })

  test('the template draws one figure from the two overlay coordinates', () => {
    // Two points complete a segment; an overlay created with the wrong step
    // count would be treated by Core as still being drawn.
    expect(PINE_VISUAL_LINE_TEMPLATE.totalStep).toBe(3)
    expect(PINE_VISUAL_LINE_TEMPLATE.name).toBe(PINE_VISUAL_LINE_OVERLAY_NAME)
    const figures = PINE_VISUAL_LINE_TEMPLATE.createPointFigures?.({
      coordinates: [{ x: 10, y: 20 }, { x: 30, y: 40 }]
    } as never)
    // Coordinates in, coordinates out: nothing here measures a pixel or looks up
    // a timestamp, which is what makes a resize free.
    expect(figures).toEqual([
      { type: 'line', attrs: { coordinates: [{ x: 10, y: 20 }, { x: 30, y: 40 }] } }
    ])
  })

  test('the template draws nothing when one endpoint has no coordinate', () => {
    // A half-resolved endpoint would draw a segment to (0, 0), which is a line
    // the script never asked for.
    expect(PINE_VISUAL_LINE_TEMPLATE.createPointFigures?.({ coordinates: [{ x: 10, y: 20 }] } as never)).toEqual([])
    expect(PINE_VISUAL_LINE_TEMPLATE.createPointFigures?.({ coordinates: [{ x: 10 }, { x: 30, y: 40 }] } as never)).toEqual([])
  })

  test('a zero-length segment is a segment, not an absent one', () => {
    // Two identical points draw nothing visible, but they are what the script
    // asked for; dropping the entry would make the layer disagree with the run.
    expect(createPineVisualOverlay(segment(3, 5, 3, 5), 'g')?.points).toEqual([
      { dataIndex: 3, value: 5 },
      { dataIndex: 3, value: 5 }
    ])
  })
})

describe('a marker', () => {
  test('one entry draws one cross per priced bar, and nothing for a null one', () => {
    // I18.5a: a `plotshape` is a series, so its overlay count is its marker
    // count. `null` is the absence of a marker (`na`, or an `offset` that left
    // the bar range), so it must not become a cross at price zero.
    const overlays = createPineShapeOverlays(marker([101, null, 103], 0, 'highs'), pineVisualGroupId('1:a:x'))
    expect(overlays).toHaveLength(2)
    expect(overlays.map(overlay => overlay.points)).toEqual([
      [{ dataIndex: 0, value: 101 }],
      [{ dataIndex: 2, value: 103 }]
    ])
    expect(overlays.map(overlay => overlay.name)).toEqual([
      PINE_VISUAL_SHAPE_OVERLAY_NAME,
      PINE_VISUAL_SHAPE_OVERLAY_NAME
    ])
    expect(overlays.every(overlay => overlay.groupId === pineVisualGroupId('1:a:x'))).toBe(true)
    expect(overlays.every(overlay => overlay.paneId === 'candle_pane' && overlay.lock === true)).toBe(true)
  })

  test('every cross of one entry carries that entry index, not its own bar', () => {
    // The bar a cross sits on is its own `dataIndex`; the `index` in
    // `extendData` is the entry the crosses came from. Reusing the bar number
    // there would make two markers of one call look like two entries.
    const overlays = createPineShapeOverlays(marker([1, 2, 3], 4, 'highs'), 'g')
    expect(overlays.map(overlay => overlay.extendData?.index)).toEqual([4, 4, 4])
    expect(overlays.map(overlay => overlay.extendData?.label)).toEqual(['highs', 'highs', 'highs'])
    expect(overlays.map(overlay => overlay.points?.[0]?.dataIndex)).toEqual([0, 1, 2])
  })

  test('the size becomes the half-arm length the template draws', () => {
    // The numbers are written out here rather than read off the table: a test that
    // took its expectation from the table would agree with a table that gave every
    // size the same arm, which is exactly the bug it is meant to catch.
    expect(PINE_VISUAL_SHAPE_RADII).toEqual({ tiny: 3, small: 4, normal: 5, large: 7, huge: 9 })
    expect(PINE_VISUAL_SHAPE_DEFAULT_RADIUS).toBe(5)
    const arms: Array<[PineScriptShapeVisual['size'], number]> = [
      ['tiny', 3],
      ['small', 4],
      ['normal', 5],
      ['large', 7],
      ['huge', 9]
    ]
    for (const [size, radius] of arms) {
      const [overlay] = createPineShapeOverlays(marker([5], 0, 'm', size), 'g')
      expect(overlay?.extendData?.radius).toBe(radius)
    }
    const [absent] = createPineShapeOverlays(marker([5]), 'g')
    expect(absent?.extendData?.radius).toBe(5)
  })

  test('a size name outside the table falls back instead of drawing a NaN arm', () => {
    // The decoder already refuses it, so this is the second gate: a radius of
    // `undefined` would make the template draw at NaN coordinates.
    const [overlay] = createPineShapeOverlays(
      { kind: 'shape', index: 0, title: 'm', size: 'enormous' as never, values: [5] },
      'g'
    )
    expect(overlay?.extendData?.radius).toBe(5)
  })

  test('a value that is not a finite number is dropped, not drawn', () => {
    const overlays = createPineShapeOverlays(
      marker([1, Number.NaN, Number.POSITIVE_INFINITY, 4]),
      'g'
    )
    expect(overlays.map(overlay => overlay.points?.[0])).toEqual([
      { dataIndex: 0, value: 1 },
      { dataIndex: 3, value: 4 }
    ])
  })

  test('an entry with no priced bar draws no overlay at all', () => {
    // A script whose condition was never true is a script with nothing to draw;
    // an empty array is the truthful answer and matches `createPineVisualOverlays`.
    expect(createPineShapeOverlays(marker([null, null]), 'g')).toEqual([])
    expect(createPineShapeOverlays(marker([]), 'g')).toEqual([])
  })

  test('the plural layer fans a shape out and keeps entry order around it', () => {
    // A shape sits between a level and a line in interpreter order, so its
    // crosses have to appear between them, not after every other kind.
    const overlays = createPineVisualOverlays(
      [level(50, 0, 'level'), marker([null, 101, 102], 1, 'highs'), segment(0, 10, 2, 20, 2)],
      'g'
    )
    expect(overlays.map(overlay => overlay.name)).toEqual([
      PINE_VISUAL_OVERLAY_NAME,
      PINE_VISUAL_SHAPE_OVERLAY_NAME,
      PINE_VISUAL_SHAPE_OVERLAY_NAME,
      PINE_VISUAL_LINE_OVERLAY_NAME
    ])
    expect(overlays.map(overlay => overlay.extendData?.index ?? null)).toEqual([0, 1, 1, null])
  })

  test('the singular builder refuses a shape instead of drawing one cross', () => {
    // One entry, many drawings: reaching the singular builder means a caller
    // skipped the fan-out. Drawing the first marker would silently drop the rest.
    expect(() => createPineVisualOverlay(marker([1, 2]) as PineScriptVisual, 'g')).toThrow(
      /a shape expands to one overlay per marker; use createPineShapeOverlays/
    )
  })

  test('the template draws two one-pixel arms around its point', () => {
    expect(PINE_VISUAL_SHAPE_TEMPLATE.totalStep).toBe(2)
    expect(PINE_VISUAL_SHAPE_TEMPLATE.name).toBe(PINE_VISUAL_SHAPE_OVERLAY_NAME)
    const figures = PINE_VISUAL_SHAPE_TEMPLATE.createPointFigures?.({
      overlay: { extendData: { label: 'm', index: 0, radius: 4 } },
      coordinates: [{ x: 40, y: 80 }]
    } as never) as Array<{ type: string, attrs: { coordinates: Array<{ x: number, y: number }> } }>
    expect(figures).toHaveLength(2)
    expect(figures.every(figure => figure.type === 'line')).toBe(true)
    expect(figures[0]?.attrs.coordinates).toEqual([{ x: 36, y: 80 }, { x: 44, y: 80 }])
    expect(figures[1]?.attrs.coordinates).toEqual([{ x: 40, y: 76 }, { x: 40, y: 84 }])
  })

  test('the template falls back to the default arm when no radius survives', () => {
    const figures = PINE_VISUAL_SHAPE_TEMPLATE.createPointFigures?.({
      overlay: { extendData: { label: 'm', index: 0 } },
      coordinates: [{ x: 10, y: 20 }]
    } as never) as Array<{ attrs: { coordinates: Array<{ x: number, y: number }> } }>
    expect(figures).toHaveLength(2)
    expect(figures[0]?.attrs.coordinates).toEqual([{ x: 5, y: 20 }, { x: 15, y: 20 }])
    expect(figures[1]?.attrs.coordinates).toEqual([{ x: 10, y: 15 }, { x: 10, y: 25 }])
  })

  test('the template draws nothing when the point has no coordinate', () => {
    // A half-resolved point would draw a cross at (0, 0), which is a mark the
    // script never asked for.
    expect(PINE_VISUAL_SHAPE_TEMPLATE.createPointFigures?.({ coordinates: [] } as never)).toEqual([])
    expect(PINE_VISUAL_SHAPE_TEMPLATE.createPointFigures?.({ coordinates: [{ x: 10 }] } as never)).toEqual([])
    expect(PINE_VISUAL_SHAPE_TEMPLATE.createPointFigures?.({ coordinates: [{ y: 20 }] } as never)).toEqual([])
  })

  test('a marker is solid, one pixel, and the same neutral colour as the rest', () => {
    const styles = createPineVisualShapeStyles()
    expect(styles.line).toMatchObject({ color: PINE_VISUAL_HLINE_COLOR, size: 1, style: 'solid' })
  })

  test('five kinds coexist in one layer, each with its own template', () => {
    const overlays = createPineVisualOverlays(
      [
        rectangle(0, 105, 2, 99, 0),
        level(50, 1, 'level'),
        marker([100], 2, 'highs'),
        segment(0, 100, 1, 101, 3),
        anchor(2, 102, 'entry', 4)
      ],
      'g'
    )
    expect(overlays.map(overlay => overlay.name)).toEqual([
      PINE_VISUAL_BOX_OVERLAY_NAME,
      PINE_VISUAL_OVERLAY_NAME,
      PINE_VISUAL_SHAPE_OVERLAY_NAME,
      PINE_VISUAL_LINE_OVERLAY_NAME,
      PINE_VISUAL_LABEL_OVERLAY_NAME
    ])
    expect(overlays.every(overlay => overlay.groupId === pineVisualGroupId('g'))).toBe(true)
  })
})

describe('the I18.5b box figure', () => {
  const figuresOf = (
    coordinates: Array<{ x: number, y: number } | undefined>
  ): Array<{ attrs: { x: number, y: number, width: number, height: number } }> =>
    PINE_VISUAL_BOX_TEMPLATE.createPointFigures?.({
      overlay: { extendData: { label: 'r', index: 0 } },
      coordinates,
      bounding: { width: 900, height: 500 }
    } as never) as Array<{ attrs: { x: number, y: number, width: number, height: number } }>

  test('two points become one rectangle with a positive size', () => {
    const figures = figuresOf([{ x: 100, y: 40 }, { x: 220, y: 160 }])
    expect(figures).toHaveLength(1)
    expect(figures[0]?.attrs).toEqual({ x: 100, y: 40, width: 120, height: 120 })
  })

  test('the corners may be written in any order', () => {
    // `box.new(3, 99, 0, 105)` is the same rectangle as `box.new(0, 105, 3, 99)`,
    // so the template takes the smaller corner and a positive extent rather than
    // drawing a rect with a negative width.
    const figures = figuresOf([{ x: 220, y: 160 }, { x: 100, y: 40 }])
    expect(figures[0]?.attrs).toEqual({ x: 100, y: 40, width: 120, height: 120 })
  })

  test('a point Core could not project draws nothing', () => {
    // An edge outside the bar array is a rectangle drawn partly off-screen; the
    // projection may still answer it. A missing or non-finite coordinate is a
    // different thing, and a rectangle at NaN would be worse than no rectangle.
    expect(figuresOf([{ x: 100, y: 40 }, undefined])).toEqual([])
    expect(figuresOf([{ x: 100, y: 40 }, { x: Number.NaN, y: 160 }])).toEqual([])
    expect(figuresOf([undefined, { x: 100, y: 40 }])).toEqual([])
  })

  test('the canonical colour becomes the CSS the canvas takes', () => {
    expect(pineVisualColor('#ff0000ff')).toBe('rgba(255, 0, 0, 1)')
    expect(pineVisualColor('#00ff0080')).toBe('rgba(0, 255, 0, 0.502)')
    expect(pineVisualColor('#00000000')).toBe('rgba(0, 0, 0, 0)')
    expect(pineVisualColor('#9aa4b2ff')).toBe('rgba(154, 164, 178, 1)')
  })

  test('no colours means an outline in the shared neutral', () => {
    // The absence of `bgColor` is not "transparent fill" as a colour: the rect
    // draw skips the fill entirely, which is why the style is `stroke`.
    const styles = createPineVisualBoxStyles() as { rect: Record<string, unknown> }
    expect(styles.rect['style']).toBe('stroke')
    expect(styles.rect['color']).toBe('transparent')
    expect(styles.rect['borderColor']).toBe(PINE_VISUAL_BOX_BORDER_COLOR)
    expect(styles.rect['borderSize']).toBe(1)
  })

  test('a fill turns the same rectangle into a filled figure', () => {
    const styles = createPineVisualBoxStyles('#ff0000ff', '#00ff0080') as { rect: Record<string, unknown> }
    expect(styles.rect['style']).toBe('stroke_fill')
    expect(styles.rect['color']).toBe('rgba(0, 255, 0, 0.502)')
    expect(styles.rect['borderColor']).toBe('rgba(255, 0, 0, 1)')
  })

  test('one entry is one overlay, unlike a marker series', () => {
    const overlays = createPineVisualOverlays(
      [rectangle(0, 105, 2, 99, 0), rectangle(3, 104, 5, 100, 1)],
      'g'
    )
    expect(overlays).toHaveLength(2)
    expect(overlays.map(overlay => overlay.name)).toEqual([
      PINE_VISUAL_BOX_OVERLAY_NAME,
      PINE_VISUAL_BOX_OVERLAY_NAME
    ])
    expect(overlays[0]?.points).toEqual([
      { dataIndex: 0, value: 105 },
      { dataIndex: 2, value: 99 }
    ])
  })

  test('a box the payload coloured carries those colours into its styles', () => {
    const [overlay] = createPineVisualOverlays(
      [rectangle(0, 105, 2, 99, 0, { borderColor: '#ff0000ff', bgColor: '#00ff0080' })],
      'g'
    )
    const styles = overlay?.styles as { rect: Record<string, unknown> }
    expect(styles.rect['style']).toBe('stroke_fill')
    expect(styles.rect['color']).toBe('rgba(0, 255, 0, 0.502)')
  })

  test('a box is not a user drawing and never enters the exported layer', () => {
    const overlays = createPineVisualOverlays([rectangle(0, 105, 2, 99, 0)], 'g')
    expect(withoutPineVisuals(overlays as Array<{ groupId?: string }>)).toEqual([])
    expect(overlays.every(overlay => overlay.lock === true)).toBe(true)
  })
})
