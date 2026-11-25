import { describe, expect, it } from 'vitest'

import { isIndicatorTooltipFeatureEvent } from './ChartProComponent'

describe('isIndicatorTooltipFeatureEvent', () => {
  it('accepts the v10 indicator tooltip feature event shape only', () => {
    expect(isIndicatorTooltipFeatureEvent({ paneId: 'candle_pane', indicator: {}, feature: { id: 'close' } })).toBe(true)
    expect(isIndicatorTooltipFeatureEvent({ paneId: 'candle_pane', feature: { id: 'close' } })).toBe(false)
  })
})
