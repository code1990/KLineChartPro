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

  it('keeps indexed through workspace JSON and downgrades unknown modes', () => {
    const workspace = JSON.parse(JSON.stringify({
      priceScale: { mode: 'indexed', inverted: true, locked: false },
      priceScales: [
        { paneId: 'candle_pane', axisId: 'candle_pane_y_axis', mode: 'indexed', inverted: false, locked: true },
        { paneId: 'VOL', axisId: 'VOL_y_axis', mode: 'percentage', inverted: true, locked: false }
      ]
    }))
    expect(createPriceScale(workspace.priceScale)).toEqual({ mode: 'indexed', inverted: true, locked: false })
    expect(createAxisPriceScale(workspace.priceScales[0])).toEqual({ paneId: 'candle_pane', axisId: 'candle_pane_y_axis', mode: 'indexed', inverted: false, locked: true })
    expect(createAxisPriceScale(workspace.priceScales[1])).toEqual({ paneId: 'VOL', axisId: 'VOL_y_axis', mode: 'percentage', inverted: true, locked: false })
    expect(createPriceScale({ mode: 'indexed_v2' as never })).toEqual({ mode: 'normal', inverted: false, locked: false })
    expect(createAxisPriceScale({ paneId: 'candle_pane', axisId: 'candle_pane_y_axis', mode: 'unknown' })).toEqual({ paneId: 'candle_pane', axisId: 'candle_pane_y_axis', mode: 'normal', inverted: false, locked: false })
  })

  it('requires a stable pane and axis identity', () => {
    expect(createAxisPriceScale({ paneId: 'candle_pane', axisId: 'candle_pane_y_axis', mode: 'percentage' })).toEqual({ paneId: 'candle_pane', axisId: 'candle_pane_y_axis', mode: 'percentage', inverted: false, locked: false })
    expect(createAxisPriceScale({ paneId: 'candle_pane' })).toBeNull()
  })
})
