import { describe, expect, it } from 'vitest'

import { createLiveSubscriptionGate, isIndicatorTooltipFeatureEvent } from './ChartProComponent'

describe('isIndicatorTooltipFeatureEvent', () => {
  it('accepts the v10 indicator tooltip feature event shape only', () => {
    expect(isIndicatorTooltipFeatureEvent({ paneId: 'candle_pane', indicator: {}, feature: { id: 'close' } })).toBe(true)
    expect(isIndicatorTooltipFeatureEvent({ paneId: 'candle_pane', feature: { id: 'close' } })).toBe(false)
  })
})

describe('createLiveSubscriptionGate', () => {
  it('accepts only the newest generation and nothing before the first subscribe', () => {
    const gate = createLiveSubscriptionGate()
    expect(gate.accepts(0)).toBe(false)
    const first = gate.begin()
    expect(gate.accepts(first)).toBe(true)
    const second = gate.begin()
    expect(gate.accepts(first)).toBe(false)
    expect(gate.accepts(second)).toBe(true)
  })

  it('drops the outstanding generation once the subscription is released', () => {
    const gate = createLiveSubscriptionGate()
    const generation = gate.begin()
    gate.invalidate()
    expect(gate.accepts(generation)).toBe(false)
    const next = gate.begin()
    expect(gate.accepts(next)).toBe(true)
    expect(gate.accepts(generation)).toBe(false)
  })

  it('forwards a late callback from a replaced subscription to nobody', () => {
    const gate = createLiveSubscriptionGate()
    const delivered: number[] = []
    const subscribe = (): ((value: number) => void) => {
      const generation = gate.begin()
      return value => {
        if (!gate.accepts(generation)) return
        delivered.push(value)
      }
    }
    const oldSubscription = subscribe()
    oldSubscription(10)
    const newSubscription = subscribe()
    // The provider still holds the old callback and pushes into it.
    oldSubscription(11)
    newSubscription(20)
    expect(delivered).toEqual([10, 20])
    gate.invalidate()
    newSubscription(21)
    expect(delivered).toEqual([10, 20])
  })
})
