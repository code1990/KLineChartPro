import { describe, expect, it } from 'vitest'

import { fromCoreChartType, normalizeCoreCandleType, resolveChartType, toCoreChartType, toCoreStylePatch } from './chart-type'

describe('chart type', () => {
  it('maps every public type to a core type', () => {
    expect(toCoreChartType('candlestick')).toBe('candle_solid')
    expect(toCoreChartType('line_with_markers')).toBe('line_with_markers')
    expect(toCoreChartType('step_line')).toBe('step_line')
    expect(toCoreChartType('column')).toBe('column')
    expect(toCoreChartType('hollow_candles')).toBe('candle_up_stroke')
  })

  it('reads line_with_markers and step_line back exactly', () => {
    expect(fromCoreChartType('line_with_markers')).toBe('line_with_markers')
    expect(fromCoreChartType('step_line')).toBe('step_line')
    expect(fromCoreChartType('line')).toBe('line')
    expect(fromCoreChartType('area')).toBe('area')
  })

  it('maps unsupported core values to the safe default', () => {
    expect(fromCoreChartType('ohlc')).toBe('bar')
    expect(fromCoreChartType('candle_solid')).toBe('candlestick')
    expect(fromCoreChartType('unknown')).toBe('candlestick')
  })

  it('preserves every valid core candle type for Workspace serialization', () => {
    expect(normalizeCoreCandleType('candle_up_stroke')).toBe('candle_up_stroke')
    expect(normalizeCoreCandleType('candle_down_stroke')).toBe('candle_down_stroke')
    expect(normalizeCoreCandleType('candle_stroke')).toBe('candle_stroke')
    expect(normalizeCoreCandleType('unknown')).toBe('candle_solid')
  })

  it('roundtrips the chart type through a workspace style shape', () => {
    const workspace = { styles: { candle: { type: toCoreChartType('line_with_markers') } } }
    expect(fromCoreChartType(workspace.styles.candle.type)).toBe('line_with_markers')
    expect(workspace.styles.candle.type).toBe('line_with_markers')

    const stepWorkspace = { styles: { candle: { type: toCoreChartType('step_line') } } }
    expect(fromCoreChartType(stepWorkspace.styles.candle.type)).toBe('step_line')
    expect(stepWorkspace.styles.candle.type).toBe('step_line')
  })

  it('writes the hollow preset as both core fields in one patch', () => {
    expect(toCoreStylePatch('hollow_candles')).toEqual({
      candle: { type: 'candle_up_stroke', bar: { compareRule: 'previous_close' } }
    })
    expect(toCoreStylePatch('candlestick')).toEqual({ candle: { type: 'candle_solid' } })
    expect(toCoreStylePatch('line')).toEqual({ candle: { type: 'line' } })
  })

  it('resolves the hollow preset only from complete matching styles', () => {
    expect(resolveChartType({ candle: { type: 'candle_up_stroke', bar: { compareRule: 'previous_close' } } })).toBe('hollow_candles')
    expect(resolveChartType({ candle: { type: 'candle_up_stroke', bar: { compareRule: 'current_open' } } })).toBe('candlestick')
    expect(resolveChartType({ candle: { type: 'candle_solid', bar: { compareRule: 'previous_close' } } })).toBe('candlestick')
    expect(resolveChartType({ candle: { type: 'line', bar: { compareRule: 'previous_close' } } })).toBe('line')
  })
})
