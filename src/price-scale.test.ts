import { describe, expect, it } from 'vitest'

import { createAxisPriceScale, createPriceScale } from './price-scale'

describe('price scale', () => {
  it('uses safe defaults for missing or unknown values', () => {
    expect(createPriceScale()).toEqual({ mode: 'normal', inverted: false, locked: false })
    expect(createPriceScale({ mode: 'log' as never, inverted: 1 as never, locked: 'yes' as never })).toEqual({ mode: 'normal', inverted: false, locked: false })
  })

  it('keeps supported modes and explicit flags', () => {
    expect(createPriceScale({ mode: 'logarithm', inverted: true, locked: true })).toEqual({ mode: 'logarithm', inverted: true, locked: true })
  })

  it('requires a stable pane and axis identity', () => {
    expect(createAxisPriceScale({ paneId: 'candle_pane', axisId: 'candle_pane_y_axis', mode: 'percentage' })).toEqual({ paneId: 'candle_pane', axisId: 'candle_pane_y_axis', mode: 'percentage', inverted: false, locked: false })
    expect(createAxisPriceScale({ paneId: 'candle_pane' })).toBeNull()
  })
})
