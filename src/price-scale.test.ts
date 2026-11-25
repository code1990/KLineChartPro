import { describe, expect, it } from 'vitest'

import { createPriceScale } from './price-scale'

describe('price scale', () => {
  it('uses safe defaults for missing or unknown values', () => {
    expect(createPriceScale()).toEqual({ mode: 'normal', inverted: false, locked: false })
    expect(createPriceScale({ mode: 'log' as never, inverted: 1 as never, locked: 'yes' as never })).toEqual({ mode: 'normal', inverted: false, locked: false })
  })

  it('keeps supported modes and explicit flags', () => {
    expect(createPriceScale({ mode: 'logarithm', inverted: true, locked: true })).toEqual({ mode: 'logarithm', inverted: true, locked: true })
  })
})
