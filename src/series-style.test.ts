import { describe, expect, it } from 'vitest'

import {
  isValidColor,
  normalizeSeriesStyle,
  pickValidSeriesStyle,
  readIndicatorStyleEdit,
  readOverlayStyleEdit,
  hasSeriesStyleEdit,
  toIndicatorStylePatch,
  toOverlayStylePatch
} from './series-style'

describe('series style validation', () => {
  it('accepts the minimal allow-listed edit', () => {
    const edit = normalizeSeriesStyle({ color: '#ff0000', size: 2, style: 'dashed', visible: false })
    expect(edit).toEqual({ color: '#ff0000', size: 2, style: 'dashed', visible: false })
    expect(normalizeSeriesStyle({})).toEqual({})
  })

  it('rejects unknown keys, functions, gradients and out-of-range values', () => {
    expect(normalizeSeriesStyle({ styles: {} })).toBeNull()
    expect(normalizeSeriesStyle({ color: 'url(javascript:alert(1))' })).toBeNull()
    expect(normalizeSeriesStyle({ color: () => '#fff' })).toBeNull()
    expect(normalizeSeriesStyle({ size: 0 })).toBeNull()
    expect(normalizeSeriesStyle({ size: 21 })).toBeNull()
    expect(normalizeSeriesStyle({ size: Number.NaN })).toBeNull()
    expect(normalizeSeriesStyle({ style: 'dotted' })).toBeNull()
    expect(normalizeSeriesStyle({ visible: 'yes' })).toBeNull()
    expect(isValidColor('#abc')).toBe(true)
    expect(isValidColor('#abcd')).toBe(false)
    expect(isValidColor('red')).toBe(true)
  })

  it('drops invalid fields individually for Workspace downgrade', () => {
    expect(pickValidSeriesStyle({ color: 'url(x)', size: 3, style: 'dotted', visible: true, extra: 1 })).toEqual({ size: 3, visible: true })
    expect(pickValidSeriesStyle('bad')).toEqual({})
    expect(pickValidSeriesStyle(null)).toEqual({})
  })
})

describe('style patches and readback', () => {
  it('maps line edits to Core line style and bar edits to borderSize', () => {
    expect(toIndicatorStylePatch({ color: '#f00', size: 2, style: 'dashed' }, 'line')).toEqual({
      lines: [{ color: '#f00', size: 2, style: 'dashed' }]
    })
    expect(toIndicatorStylePatch({ color: '#0f0', size: 3, style: 'dashed' }, 'bar')).toEqual({
      bars: [{ color: '#0f0', borderSize: 3 }]
    })
    expect(toOverlayStylePatch({ color: '#00f', size: 1, style: 'solid' })).toEqual({
      line: { color: '#00f', size: 1, style: 'solid' }
    })
  })

  it('reads the restricted edit back from real merged styles', () => {
    expect(readIndicatorStyleEdit({ lines: [{ color: '#123456', size: 2, style: 'solid', smooth: true }] }, false)).toEqual({
      visible: false, color: '#123456', size: 2, style: 'solid'
    })
    expect(readIndicatorStyleEdit({ bars: [{ color: '#654321', borderSize: 3, style: 'fill' }] }, true)).toEqual({
      visible: true, color: '#654321', size: 3
    })
    expect(readOverlayStyleEdit({ line: { color: '#abc', size: 2, style: 'dashed' } }, true)).toEqual({
      visible: true, color: '#abc', size: 2, style: 'dashed'
    })
    expect(readIndicatorStyleEdit({ lines: [{ color: () => '#000' }] }, true)).toEqual({ visible: true })
  })

  it('requires Core readback for every requested field', () => {
    expect(hasSeriesStyleEdit({ color: '#123456', size: 2, style: 'solid', visible: true }, { color: '#123456', size: 2 })).toBe(true)
    expect(hasSeriesStyleEdit({ color: '#123456', visible: true }, { size: 2 })).toBe(false)
  })
})
