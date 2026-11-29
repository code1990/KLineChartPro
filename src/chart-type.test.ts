import { describe, expect, it } from 'vitest'

import { fromCoreChartType, toCoreChartType } from './chart-type'

describe('chart type', () => {
  it('maps every public type to a core type', () => {
    expect(toCoreChartType('candlestick')).toBe('candle_solid')
    expect(toCoreChartType('line_with_markers')).toBe('line_with_markers')
    expect(toCoreChartType('column')).toBe('column')
  })

  it('reads line_with_markers back exactly', () => {
    expect(fromCoreChartType('line_with_markers')).toBe('line_with_markers')
    expect(fromCoreChartType('line')).toBe('line')
    expect(fromCoreChartType('area')).toBe('area')
  })

  it('maps unsupported core values to the safe default', () => {
    expect(fromCoreChartType('ohlc')).toBe('bar')
    expect(fromCoreChartType('candle_solid')).toBe('candlestick')
    expect(fromCoreChartType('unknown')).toBe('candlestick')
  })

  it('roundtrips the chart type through a workspace style shape', () => {
    const workspace = { styles: { candle: { type: toCoreChartType('line_with_markers') } } }
    expect(fromCoreChartType(workspace.styles.candle.type)).toBe('line_with_markers')
    expect(workspace.styles.candle.type).toBe('line_with_markers')
  })
})
