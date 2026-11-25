import { describe, expect, it } from 'vitest'

import { fromCoreChartType, toCoreChartType } from './chart-type'

describe('chart type', () => {
  it('maps every public type to a core type', () => {
    expect(toCoreChartType('candlestick')).toBe('candle_solid')
    expect(toCoreChartType('column')).toBe('column')
  })

  it('maps unsupported core values to the safe default', () => {
    expect(fromCoreChartType('ohlc')).toBe('bar')
    expect(fromCoreChartType('unknown')).toBe('candlestick')
  })
})
