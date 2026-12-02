import { describe, expect, it } from 'vitest'

import type { StructureEvent } from './structure-event'
import {
  createStructureEventFilter, formatStructureEventLevel, formatStructureEventTime, getStructureEventConfirmation,
  getStructureEventListLayout, getStructureEventVisualState, matchesStructureEventFilter, selectStructureEvents,
  sortStructureEventsByTimestampDesc, STRUCTURE_EVENT_LIST_SIDE_MIN_WIDTH, type StructureEventFilter
} from './structure-event-list'

const event = (overrides: Partial<StructureEvent> = {}): StructureEvent => ({
  id: 'e1',
  kind: 'bos',
  direction: 'bullish',
  pivotTimestamp: 1_000,
  timestamp: 2_000,
  level: 100.5,
  confirmed: true,
  ...overrides
})

const filter = (overrides: Partial<StructureEventFilter> = {}): StructureEventFilter => ({
  ...createStructureEventFilter(),
  ...overrides
})

describe('structure event filter', () => {
  it('starts with every chip selected, so the default view is unfiltered', () => {
    const all = createStructureEventFilter()
    expect(all.kinds).toEqual(['bos', 'choch'])
    expect(all.directions).toEqual(['bullish', 'bearish'])
    expect(all.confirmations).toEqual(['confirmed', 'provisional'])
    expect(matchesStructureEventFilter(event(), all)).toBe(true)
    expect(matchesStructureEventFilter(event({ kind: 'choch', direction: 'bearish', confirmed: false }), all)).toBe(true)
  })

  it('returns a fresh filter, so a caller cannot mutate the shared default', () => {
    const first = createStructureEventFilter()
    first.kinds.pop()
    expect(createStructureEventFilter().kinds).toEqual(['bos', 'choch'])
  })

  it('matches on any selected value inside one group, and on all three groups together', () => {
    const onlyBos = filter({ kinds: ['bos'] })
    expect(matchesStructureEventFilter(event({ kind: 'bos' }), onlyBos)).toBe(true)
    expect(matchesStructureEventFilter(event({ kind: 'choch' }), onlyBos)).toBe(false)

    const bosBull = filter({ kinds: ['bos'], directions: ['bullish'] })
    expect(matchesStructureEventFilter(event({ kind: 'bos', direction: 'bullish' }), bosBull)).toBe(true)
    expect(matchesStructureEventFilter(event({ kind: 'bos', direction: 'bearish' }), bosBull)).toBe(false)
    expect(matchesStructureEventFilter(event({ kind: 'choch', direction: 'bullish' }), bosBull)).toBe(false)
  })

  it('treats an emptied group as "nothing matches" instead of a silent reset', () => {
    expect(matchesStructureEventFilter(event(), filter({ kinds: [] }))).toBe(false)
    expect(matchesStructureEventFilter(event(), filter({ directions: [] }))).toBe(false)
    expect(matchesStructureEventFilter(event(), filter({ confirmations: [] }))).toBe(false)
    expect(selectStructureEvents([event()], filter({ kinds: [] }))).toEqual([])
  })

  it('reads confirmed/provisional from the flag the host sent', () => {
    expect(getStructureEventConfirmation(event({ confirmed: true }))).toBe('confirmed')
    expect(getStructureEventConfirmation(event({ confirmed: false }))).toBe('provisional')
    expect(matchesStructureEventFilter(event({ confirmed: false }), filter({ confirmations: ['provisional'] }))).toBe(true)
    expect(matchesStructureEventFilter(event({ confirmed: false }), filter({ confirmations: ['confirmed'] }))).toBe(false)
  })
})

describe('structure event ordering', () => {
  it('lists the newest timestamp first', () => {
    const rows = sortStructureEventsByTimestampDesc([
      event({ id: 'old', timestamp: 1_000 }),
      event({ id: 'new', timestamp: 3_000 }),
      event({ id: 'mid', timestamp: 2_000 })
    ])
    expect(rows.map(row => row.id)).toEqual(['new', 'mid', 'old'])
  })

  it('breaks equal timestamps by id, so a replacement cannot reshuffle the rows', () => {
    const a = event({ id: 'a', timestamp: 5_000 })
    const b = event({ id: 'b', timestamp: 5_000 })
    expect(sortStructureEventsByTimestampDesc([b, a]).map(row => row.id)).toEqual(['a', 'b'])
    expect(sortStructureEventsByTimestampDesc([a, b]).map(row => row.id)).toEqual(['a', 'b'])
  })

  it('does not reorder the host list in place', () => {
    const source = [event({ id: 'a', timestamp: 1_000 }), event({ id: 'b', timestamp: 2_000 })]
    sortStructureEventsByTimestampDesc(source)
    expect(source.map(row => row.id)).toEqual(['a', 'b'])
  })

  it('filters and sorts in one pass without copying event objects', () => {
    const source = [
      event({ id: 'bear', direction: 'bearish', timestamp: 3_000 }),
      event({ id: 'bull-old', direction: 'bullish', timestamp: 1_000 }),
      event({ id: 'bull-new', direction: 'bullish', timestamp: 2_000 })
    ]
    const rows = selectStructureEvents(source, filter({ directions: ['bullish'] }))
    expect(rows.map(row => row.id)).toEqual(['bull-new', 'bull-old'])
    expect(rows[0]).toBe(source[2])
  })
})

describe('structure event visual state', () => {
  it('stays normal when nothing is selected and everything is visible', () => {
    expect(getStructureEventVisualState(event(), createStructureEventFilter(), null)).toBe('normal')
  })

  it('highlights the selected fact and leaves its neighbours alone', () => {
    expect(getStructureEventVisualState(event({ id: 'a' }), createStructureEventFilter(), 'a')).toBe('highlight')
    expect(getStructureEventVisualState(event({ id: 'b' }), createStructureEventFilter(), 'a')).toBe('normal')
  })

  it('dims a fact the filter hides, even when it is the selected one', () => {
    const onlyBear = filter({ directions: ['bearish'] })
    expect(getStructureEventVisualState(event({ id: 'a', direction: 'bullish' }), onlyBear, 'a')).toBe('dim')
  })
})

describe('structure event formatting', () => {
  it('prints the level with the symbol precision', () => {
    expect(formatStructureEventLevel(200, 2)).toBe('200.00')
    expect(formatStructureEventLevel(1.23456, 4)).toBe('1.2346')
    expect(formatStructureEventLevel(60000.5, 0)).toBe('60001')
    expect(formatStructureEventLevel(1.5, 8)).toBe('1.50000000')
  })

  it('falls back to two decimals for an unusable precision and a non-finite level', () => {
    expect(formatStructureEventLevel(1.5, -1)).toBe('1.50')
    expect(formatStructureEventLevel(1.5, 9)).toBe('1.50')
    expect(formatStructureEventLevel(1.5, 1.5)).toBe('1.50')
    expect(formatStructureEventLevel(Number.NaN, 2)).toBe('--')
  })

  it('prints a zero-padded local MM-DD HH:mm', () => {
    const timestamp = new Date(2026, 0, 2, 3, 4, 5).getTime()
    expect(formatStructureEventTime(timestamp)).toBe('01-02 03:04')
    expect(formatStructureEventTime(new Date(2026, 11, 31, 23, 59).getTime())).toBe('12-31 23:59')
  })

  it('prints a placeholder for a non-finite timestamp', () => {
    expect(formatStructureEventTime(Number.NaN)).toBe('--')
    expect(formatStructureEventTime(Number.POSITIVE_INFINITY)).toBe('--')
  })
})

describe('structure event list layout', () => {
  it('reserves a column on a wide container', () => {
    expect(getStructureEventListLayout(1280, false)).toBe('side')
    expect(getStructureEventListLayout(STRUCTURE_EVENT_LIST_SIDE_MIN_WIDTH, false)).toBe('side')
  })

  it('docks under the chart below the threshold', () => {
    expect(getStructureEventListLayout(STRUCTURE_EVENT_LIST_SIDE_MIN_WIDTH - 1, false)).toBe('bottom')
    expect(getStructureEventListLayout(640, false)).toBe('bottom')
  })

  it('keeps the axis of the collapsed strip', () => {
    expect(getStructureEventListLayout(1280, true)).toBe('side-strip')
    expect(getStructureEventListLayout(640, true)).toBe('bottom-strip')
  })

  it('does not dock before the first measurement', () => {
    expect(getStructureEventListLayout(0, false)).toBe('side')
    expect(getStructureEventListLayout(Number.NaN, false)).toBe('side')
  })
})
