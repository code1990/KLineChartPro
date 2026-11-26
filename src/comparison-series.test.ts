import { describe, expect, it } from 'vitest'

import { createComparisonSeries, createComparisonValues, MAX_COMPARISON_SERIES } from './comparison-series'

describe('comparison series', () => {
  it('normalizes the comparison close to the first common bar', () => {
    const primary = [{ timestamp: 1, close: 100 }, { timestamp: 2, close: 110 }, { timestamp: 3, close: 90 }]
    const comparison = [{ timestamp: 1, close: 20 }, { timestamp: 3, close: 30 }]
    expect(createComparisonValues(primary as never, comparison as never)).toEqual([{ value: 100 }, {}, { value: 150 }])
  })

  it('rejects series without a common timestamp', () => {
    expect(createComparisonValues([{ timestamp: 1, close: 1 }] as never, [{ timestamp: 2, close: 1 }] as never)).toBeNull()
  })

  it('accepts only serializable comparison workspace entries', () => {
    expect(MAX_COMPARISON_SERIES).toBe(5)
    expect(createComparisonSeries({ symbol: { ticker: 'ETH' }, color: '#fff', visible: false })).toEqual({ symbol: { ticker: 'ETH' }, color: '#fff', visible: false })
    expect(createComparisonSeries({ symbol: {}, color: '#fff', visible: true })).toBeNull()
  })
})
