/**
 * P13.1: the private overlay layer a script's `hline` levels are drawn into.
 *
 * These pin the layer's contract rather than its pixels: what may be drawn, what
 * must never be drawn, and how the layer is kept out of everything the user owns
 * (drawings, drawing export, Workspace overlays).
 */

import { describe, expect, test } from 'vitest'

import {
  PINE_VISUAL_GROUP_PREFIX,
  PINE_VISUAL_HLINE_COLOR,
  PINE_VISUAL_OVERLAY_NAME,
  createPineVisualOverlay,
  createPineVisualOverlays,
  createPineVisualStyles,
  isPineVisualGroup,
  pineVisualGroupId,
  withoutPineVisuals
} from './visual'
import type { PineScriptVisual } from './protocol'

const level = (price: number | null, index = 0, title = 'level'): PineScriptVisual => ({
  kind: 'hline',
  index,
  title,
  price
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

  test('no levels build no overlays', () => {
    expect(createPineVisualOverlays([], 'g')).toEqual([])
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

  test('an unknown kind draws nothing', () => {
    const foreign = { kind: 'fill', index: 0, title: 'a', price: 1 } as unknown as PineScriptVisual
    expect(createPineVisualOverlay(foreign, 'g')).toBeNull()
  })

  test('the style is fixed: dashed, one pixel, one neutral colour', () => {
    const styles = createPineVisualStyles()
    expect(styles.line).toMatchObject({ color: PINE_VISUAL_HLINE_COLOR, size: 1, style: 'dashed' })
    expect(styles.text).toMatchObject({ color: PINE_VISUAL_HLINE_COLOR, size: 10 })
  })
})
