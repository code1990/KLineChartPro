import { describe, expect, it } from 'vitest'

import { createAlertRules, createReplayConfig, getAlertEvents, getReplayCursor } from './replay-alert'

describe('replay and alert contracts', () => {
  it('accepts only valid replay config and alert rules', () => {
    expect(createReplayConfig({ from: 1, to: 2, speed: 2 })).toEqual({ from: 1, to: 2, speed: 2 })
    expect(createReplayConfig({ from: 2, to: 1 })).toBeNull()
    expect(createAlertRules([{ id: 'up', direction: 'crossUp', threshold: 10 }, { id: 'up', direction: 'crossDown', threshold: 9 }, { id: 'bad', direction: 'other', threshold: 1 }])).toEqual([{ id: 'up', enabled: true, direction: 'crossUp', threshold: 10 }])
  })

  it('triggers a crossing once per rule and timestamp', () => {
    const triggered = new Set<string>()
    const rules = createAlertRules([{ id: 'up', direction: 'crossUp', threshold: 10 }])
    expect(getAlertEvents(rules, 9, { timestamp: 1, close: 10 } as never, triggered)).toHaveLength(1)
    expect(getAlertEvents(rules, 9, { timestamp: 1, close: 10 } as never, triggered)).toHaveLength(0)
  })

  it('seeks to the first cached bar at or after the requested time', () => {
    const data = [{ timestamp: 10 }, { timestamp: 20 }, { timestamp: 30 }]
    expect(getReplayCursor(data, 15)).toBe(1)
    expect(getReplayCursor(data, 31)).toBe(-1)
    expect(getReplayCursor(data, Number.NaN)).toBe(-1)
  })
})
