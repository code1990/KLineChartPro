import { describe, expect, it } from 'vitest'

import { createVisibleTimeRange, getBarCountdown, isDateRange } from './time-navigation'

describe('time navigation', () => {
  it('maps the visible index range to timestamps', () => {
    const data = [{ timestamp: 10 }, { timestamp: 20 }, { timestamp: 30 }]
    expect(createVisibleTimeRange(data as never, { from: 1, to: 3, realFrom: 1, realTo: 3 })).toEqual({ from: 20, to: 30 })
    expect(createVisibleTimeRange(data as never, { from: 3, to: 3, realFrom: 3, realTo: 3 })).toBeNull()
  })

  it('returns a safe countdown only for an explicit close time', () => {
    expect(getBarCountdown(1500, 1000)).toBe(500)
    expect(getBarCountdown(500, 1000)).toBe(0)
    expect(getBarCountdown(null, 1000)).toBeNull()
  })

  it('accepts finite ordered date ranges only', () => {
    expect(isDateRange({ from: 10, to: 10 })).toBe(true)
    expect(isDateRange({ from: 20, to: 10 })).toBe(false)
    expect(isDateRange({ from: '10', to: 20 })).toBe(false)
  })
})
