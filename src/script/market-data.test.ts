/**
 * I17.5: the public market-data boundary.
 *
 * Every case here is about what can or cannot cross into a worker, never about
 * whether a price or a session is plausible — that judgement belongs to the
 * interpreter, which already owns a closed set of `E_*` codes. So the tests ask
 * two questions only: can this value be structured-cloned, and does it look like
 * raw JSON rather than a contract factory's output.
 */

import { describe, expect, test } from 'vitest'

import { createProbeMarketData, readPineScriptMarketData, type PineScriptMarketDataError } from './market-data'

function bundle (overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    closedThrough: 120000,
    primary: {
      symbol: 'TEST.SH',
      timeframe: '1',
      bars: [{ timestamp: 0, open: 1, high: 1, low: 1, close: 1, volume: 1 }]
    },
    contexts: [],
    ...overrides
  }
}

function daily (overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    primaryCalendarId: 'research/p17-daily-security',
    snapshot: { calendarId: 'research/p17-daily-security', sessions: [] },
    dailyBundle: {
      schemaVersion: 1,
      closedThrough: 86400000,
      context: {
        symbol: 'TEST.SH',
        timeframe: '1D',
        calendarId: 'research/p17-daily-security',
        bars: [{ timestamp: 0 }]
      }
    },
    ...overrides
  }
}

/** The one input shape every rejection case starts from. */
function input (overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { marketDataBundle: bundle(), ...overrides }
}

function refusal (value: unknown): PineScriptMarketDataError {
  const result = readPineScriptMarketData(value)
  if (result.ok) throw new Error('expected the input to be refused')
  return result.error
}

function accepted (value: unknown): Record<string, unknown> {
  const result = readPineScriptMarketData(value)
  if (!result.ok) throw new Error(`expected the input to be accepted: ${result.error.message}`)
  return result.data as unknown as Record<string, unknown>
}

describe('accepted shapes', () => {
  test('takes a minimal minute bundle with no contexts', () => {
    const data = accepted(input())
    expect(Object.keys(data)).toEqual(['marketDataBundle'])
    expect(data['marketDataBundle']).toEqual(bundle())
  })

  test('takes the optional daily side, including the calendar id', () => {
    const data = accepted(input({ dailyMarketData: daily() }))
    expect(Object.keys(data)).toEqual(['marketDataBundle', 'dailyMarketData'])
    expect((data['dailyMarketData'] as Record<string, unknown>)['primaryCalendarId']).toBe('research/p17-daily-security')
  })

  test('keeps a context source, which is the one optional field the raw contract allows', () => {
    const withSource = bundle({
      contexts: [
        {
          symbol: 'TEST.SH',
          timeframe: '5',
          bars: [{ timestamp: 0 }],
          source: { provider: 'host', version: '1' }
        }
      ]
    })
    const data = accepted({ marketDataBundle: withSource })
    const contexts = (data['marketDataBundle'] as Record<string, unknown>)['contexts'] as unknown[]
    expect(contexts[0]).toEqual({
      symbol: 'TEST.SH',
      timeframe: '5',
      bars: [{ timestamp: 0 }],
      source: { provider: 'host', version: '1' }
    })
  })

  test('drops an undefined property instead of sending it', () => {
    const data = accepted(input({ dailyMarketData: undefined }))
    expect(Object.keys(data)).toEqual(['marketDataBundle'])
  })
})

describe('shape refusals', () => {
  test('refuses unknown keys at every level', () => {
    expect(refusal({ marketDataBundle: bundle(), extra: 1 }).message).toContain('pineScriptMarketData.extra')
    expect(refusal({ marketDataBundle: bundle({ extra: 1 }) }).message).toContain('marketDataBundle.extra')
    expect(refusal({ marketDataBundle: bundle({ primary: { symbol: 'a', timeframe: '1', bars: [{}], extra: 1 } }) }).message)
      .toContain('primary.extra')
    expect(refusal({ marketDataBundle: bundle({ contexts: [{ symbol: 'a', timeframe: '5', bars: [{}], extra: 1 }] }) }).message)
      .toContain('contexts[0].extra')
    expect(refusal(input({ dailyMarketData: daily({ extra: 1 }) })).message).toContain('dailyMarketData.extra')
    expect(refusal(input({ dailyMarketData: daily({ dailyBundle: { schemaVersion: 1, closedThrough: 1, context: { symbol: 'a', timeframe: '1D', calendarId: 'c', bars: [{}] }, extra: 1 } }) })).message)
      .toContain('dailyBundle.extra')
  })

  test('refuses a missing top-level field by name, not as an unusable value', () => {
    const error = refusal({})
    expect(error.code).toBe('E_MARKET_DATA_SHAPE')
    expect(error.message).toContain('pineScriptMarketData.marketDataBundle')
    // The distinction matters to a host: "you forgot it" and "it is not an
    // object" are different fixes, and only the presence check can tell them
    // apart before the value is looked at.
    expect(error.message).toContain('required key is missing')
  })

  test('refuses an unsupported version, window or label', () => {
    expect(refusal({ marketDataBundle: bundle({ schemaVersion: 2 }) }).message).toContain('schemaVersion')
    expect(refusal({ marketDataBundle: bundle({ closedThrough: -1 }) }).message).toContain('closedThrough')
    expect(refusal({ marketDataBundle: bundle({ closedThrough: 1.5 }) }).message).toContain('closedThrough')
    expect(refusal({ marketDataBundle: bundle({ primary: { symbol: '', timeframe: '1', bars: [{}] } }) }).message).toContain('symbol')
    expect(refusal({ marketDataBundle: bundle({ primary: { symbol: 'a', timeframe: '', bars: [{}] } }) }).message).toContain('timeframe')
    expect(refusal({ marketDataBundle: bundle({ primary: { symbol: 'a', timeframe: '1', bars: [] } }) }).message).toContain('bars')
    expect(refusal({ marketDataBundle: bundle({ contexts: {} }) }).message).toContain('contexts')
    expect(refusal(input({ dailyMarketData: daily({ primaryCalendarId: '' }) })).message).toContain('primaryCalendarId')
  })

  test('refuses values a structured clone cannot carry', () => {
    expect(refusal(input({ dailyMarketData: () => 1 })).message).toContain('function')
    expect(refusal({ marketDataBundle: bundle({ closedThrough: Number.NaN }) }).message).toContain('NaN')
    expect(refusal({ marketDataBundle: bundle({ closedThrough: Number.POSITIVE_INFINITY }) }).message).toContain('Infinity')
    expect(refusal({ marketDataBundle: bundle({ closedThrough: 10n }) }).message).toContain('bigint')
    expect(refusal({ marketDataBundle: bundle({ closedThrough: Symbol('s') }) }).message).toContain('symbol')
    expect(refusal({ marketDataBundle: bundle({ contexts: [new Date(0)] }) }).message).toContain('instance')
    expect(refusal({ marketDataBundle: bundle({ contexts: [new Map()] }) }).message).toContain('instance')
    expect(refusal({ marketDataBundle: bundle({ contexts: [new (class { readonly value = 1 })()] }) }).message).toContain('instance')
  })

  test('refuses a sparse array and an array with extra properties', () => {
    // eslint-disable-next-line no-sparse-arrays
    expect(refusal({ marketDataBundle: bundle({ contexts: [,] }) }).message).toContain('dense')
    const decorated = [1]
    Object.defineProperty(decorated, 'extra', { value: 1, enumerable: true })
    expect(refusal({ marketDataBundle: bundle({ contexts: decorated }) }).message).toContain('dense')
  })

  test('refuses symbol keys and non-enumerable properties instead of dropping them', () => {
    const symbolKeyed = { ...bundle(), [Symbol('flag')]: true }
    expect(refusal({ marketDataBundle: symbolKeyed }).message).toContain('symbol keys')

    const hidden = bundle()
    Object.defineProperty(hidden, 'hidden', { value: 1, enumerable: false })
    expect(refusal({ marketDataBundle: hidden }).message).toContain('non-enumerable')
  })

  test('refuses a cycle rather than recursing', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic['self'] = cyclic
    expect(refusal({ marketDataBundle: bundle({ contexts: [cyclic] }) }).message).toContain('cycle')
  })

  test('refuses a top-level array, null and a class instance', () => {
    expect(refusal([]).message).toContain('pineScriptMarketData')
    expect(refusal(null).message).toContain('pineScriptMarketData')
    expect(refusal(new (class { readonly value = 1 })()).message).toContain('instance')
  })
})

describe('factory output is refused with its own code', () => {
  test('names every derived field on the primary and on a context', () => {
    for (const key of ['timeframeMs', 'barCount', 'firstTimestamp', 'lastTimestamp', 'hash']) {
      const onPrimary = refusal({ marketDataBundle: bundle({ primary: { symbol: 'a', timeframe: '1', bars: [{}], [key]: 1 } }) })
      expect(onPrimary.code).toBe('E_MARKET_DATA_RAW')
      expect(onPrimary.message).toContain(`primary.${key}`)
      expect(onPrimary.message).toContain('pass raw JSON, not contract factory output')

      const onContext = refusal({ marketDataBundle: bundle({ contexts: [{ symbol: 'a', timeframe: '5', bars: [{}], [key]: 1 }] }) })
      expect(onContext.code).toBe('E_MARKET_DATA_RAW')
      expect(onContext.message).toContain(`contexts[0].${key}`)
    }
  })

  test('names a derived field on the daily context too', () => {
    const error = refusal(input({
      dailyMarketData: daily({
        dailyBundle: {
          schemaVersion: 1,
          closedThrough: 86400000,
          context: { symbol: 'a', timeframe: '1D', calendarId: 'c', bars: [{}], barCount: 1 }
        }
      })
    }))
    expect(error.code).toBe('E_MARKET_DATA_RAW')
    expect(error.message).toContain('dailyBundle.context.barCount')
  })
})

describe('clone and freeze', () => {
  test('isolates the result from later mutation of the host object', () => {
    const source = input()
    const data = accepted(source)
    const primary = (source['marketDataBundle'] as Record<string, Record<string, unknown>>)['primary']

    primary['symbol'] = 'CHANGED'
    const clonedPrimary = (data['marketDataBundle'] as Record<string, Record<string, unknown>>)['primary']
    expect(clonedPrimary['symbol']).toBe('TEST.SH')
  })

  test('freezes every level, including nested bars', () => {
    const data = accepted(input({ dailyMarketData: daily() }))
    expect(Object.isFrozen(data)).toBe(true)
    expect(Object.isFrozen(data['marketDataBundle'])).toBe(true)
    const primary = (data['marketDataBundle'] as Record<string, unknown>)['primary'] as Record<string, unknown>
    expect(Object.isFrozen(primary)).toBe(true)
    expect(Object.isFrozen(primary['bars'])).toBe(true)
    expect(Object.isFrozen((primary['bars'] as unknown[])[0])).toBe(true)
  })

  test('normalises negative zero, because JSON has one zero', () => {
    const data = accepted({ marketDataBundle: bundle({ closedThrough: -0 }) })
    const closedThrough = (data['marketDataBundle'] as Record<string, unknown>)['closedThrough']
    expect(Object.is(closedThrough, 0)).toBe(true)
    expect(Object.is(closedThrough, -0)).toBe(false)
  })
})

describe('probe bundle', () => {
  test('builds two one-minute bars and keeps the host contexts and symbol', () => {
    const contexts = [{ symbol: 'OTHER.SZ', timeframe: '5', bars: [{ timestamp: 0 }] }]
    const data = accepted({
      marketDataBundle: bundle({
        primary: { symbol: 'OTHER.SZ', timeframe: '30', bars: [{ timestamp: 0 }] },
        contexts
      })
    })
    const probe = createProbeMarketData(data as never)
    const built = probe.bundle as Record<string, unknown>
    const primary = built['primary'] as Record<string, unknown>

    expect(probe.bars).toHaveLength(2)
    expect(probe.bars.map(bar => bar.timestamp)).toEqual([0, 60000])
    for (const bar of probe.bars) {
      expect([bar.open, bar.high, bar.low, bar.close, bar.volume]).toEqual([1, 1, 1, 1, 1])
    }
    expect(primary['timeframe']).toBe('1')
    // The host's symbol, not a fixed one: the probe bundle is bound to the chart
    // it was built for, and a hard-coded label would silently mix two symbols.
    expect(primary['symbol']).toBe('OTHER.SZ')
    // One array, not a copy: the message carries the same two bars.
    expect(primary['bars']).toBe(probe.bars)
    expect(built['contexts']).toEqual(contexts)
    expect(Object.isFrozen(probe.bundle)).toBe(true)
  })

  test('raises the window to the probe bars and never narrows the host\'s', () => {
    const small = createProbeMarketData(accepted({ marketDataBundle: bundle({ closedThrough: 1 }) }) as never)
    expect((small.bundle as Record<string, unknown>)['closedThrough']).toBe(120000)

    const large = createProbeMarketData(accepted({ marketDataBundle: bundle({ closedThrough: 240000 }) }) as never)
    expect((large.bundle as Record<string, unknown>)['closedThrough']).toBe(240000)
  })
})
