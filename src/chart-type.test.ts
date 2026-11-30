import { describe, expect, it } from 'vitest'

import { fromCoreChartType, normalizeCoreCandleType, resolveChartType, toCoreChartType, toCoreStylePatch } from './chart-type'

describe('chart type', () => {
  it('maps every public type to a core type', () => {
    expect(toCoreChartType('candlestick')).toBe('candle_solid')
    expect(toCoreChartType('line_with_markers')).toBe('line_with_markers')
    expect(toCoreChartType('step_line')).toBe('step_line')
    expect(toCoreChartType('column')).toBe('column')
    expect(toCoreChartType('hlc_bars')).toBe('hlc')
    expect(toCoreChartType('high_low')).toBe('high_low')
    expect(toCoreChartType('hlc_area')).toBe('hlc_area')
    expect(toCoreChartType('hollow_candles')).toBe('candle_up_stroke')
  })

  it('reads high_low back exactly instead of flattening it into another bar type', () => {
    expect(fromCoreChartType('high_low')).toBe('high_low')
    expect(resolveChartType({ candle: { type: 'high_low' } })).toBe('high_low')
    expect(fromCoreChartType('hlc')).toBe('hlc_bars')
    expect(fromCoreChartType('ohlc')).toBe('bar')
  })

  it('keeps high_low in the Workspace whitelist', () => {
    expect(normalizeCoreCandleType('high_low')).toBe('high_low')
  })

  it('maps hlc_area to the core type of the same name and reads it back', () => {
    expect(toCoreChartType('hlc_area')).toBe('hlc_area')
    expect(fromCoreChartType('hlc_area')).toBe('hlc_area')
    expect(resolveChartType({ candle: { type: 'hlc_area' } })).toBe('hlc_area')
    expect(resolveChartType({ candle: { type: 'hlc_area', bar: { compareRule: 'previous_close' } } })).toBe('hlc_area')
    expect(normalizeCoreCandleType('hlc_area')).toBe('hlc_area')
    expect(toCoreStylePatch('hlc_area')).toEqual({ candle: { type: 'hlc_area' } })
  })

  it('never flattens hlc_area into area or candlestick', () => {
    expect(fromCoreChartType('hlc_area')).not.toBe('area')
    expect(fromCoreChartType('hlc_area')).not.toBe('candlestick')
    expect(fromCoreChartType('area')).not.toBe('hlc_area')
    for (const type of ['high_low', 'hlc', 'area', 'line'] as const) {
      expect(normalizeCoreCandleType(type)).toBe(type)
      expect(fromCoreChartType(type)).not.toBe('hlc_area')
    }
  })

  it('reads hlc_bars back exactly instead of flattening it into bar', () => {
    expect(fromCoreChartType('hlc')).toBe('hlc_bars')
    expect(fromCoreChartType('ohlc')).toBe('bar')
    expect(resolveChartType({ candle: { type: 'hlc' } })).toBe('hlc_bars')
    expect(resolveChartType({ candle: { type: 'hlc', bar: { compareRule: 'previous_close' } } })).toBe('hlc_bars')
  })

  it('keeps hlc in the Workspace whitelist', () => {
    expect(normalizeCoreCandleType('hlc')).toBe('hlc')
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

    const hlcWorkspace = { styles: { candle: { type: toCoreChartType('hlc_bars') } } }
    expect(fromCoreChartType(hlcWorkspace.styles.candle.type)).toBe('hlc_bars')
    expect(hlcWorkspace.styles.candle.type).toBe('hlc')

    const highLowWorkspace = { styles: { candle: { type: toCoreChartType('high_low') } } }
    expect(fromCoreChartType(highLowWorkspace.styles.candle.type)).toBe('high_low')
    expect(highLowWorkspace.styles.candle.type).toBe('high_low')
  })

  it('never rewrites the neighbouring candle types while handling hlc', () => {
    for (const type of ['candle_up_stroke', 'candle_down_stroke', 'candle_stroke', 'candle_solid'] as const) {
      expect(normalizeCoreCandleType(type)).toBe(type)
      expect(fromCoreChartType(type)).toBe('candlestick')
    }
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
