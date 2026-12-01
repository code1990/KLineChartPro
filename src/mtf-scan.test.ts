import { describe, expect, it } from 'vitest'

import {
  createMtfScanResultSnapshot, createMtfScanResults, formatMtfScanTime, isMtfScannerCompact, MTF_SCANNER_COMPACT_WIDTH, type MtfScanResult
} from './mtf-scan'

const result = (overrides: Partial<MtfScanResult> = {}): MtfScanResult => ({
  id: 'r1',
  symbol: 'BTCUSDT',
  timeframe: '1H',
  trend: 'bullish',
  status: 'ready',
  updatedAt: 1_700_000_000_000,
  ...overrides
})

const results = (value: unknown): MtfScanResult[] => {
  const compiled = createMtfScanResults(value)
  if (!compiled.ok) throw new Error(`unexpected rejection at ${compiled.error.index}: ${compiled.error.message}`)
  return compiled.results
}

const rejection = (value: unknown): { index: number, message: string } => {
  const compiled = createMtfScanResults(value)
  if (compiled.ok) throw new Error('expected the list to be rejected')
  return compiled.error
}

describe('createMtfScanResults', () => {
  it('normalizes a valid list with only the declared fields', () => {
    const compiled = results([result()])
    expect(compiled).toEqual([result()])
    expect(Object.keys(compiled[0])).toEqual(['id', 'symbol', 'timeframe', 'trend', 'status', 'updatedAt'])
  })

  it('rejects unknown scoring, signal or diagnostic fields instead of dropping them', () => {
    expect(rejection([{ ...result(), score: 0.82 }])).toEqual({ index: 0, message: 'result contains an unknown field' })
    expect(rejection([{ ...result(), signal: 'buy' }])).toEqual({ index: 0, message: 'result contains an unknown field' })
    expect(rejection([{ ...result(), stack: 'Error: no data' }])).toEqual({ index: 0, message: 'result contains an unknown field' })
  })

  it('round-trips through JSON unchanged', () => {
    const list = results([
      result(),
      result({ id: 'r2', symbol: 'ETHUSDT', timeframe: '4H', trend: 'bearish', status: 'stale', updatedAt: 1_700_000_060_000 })
    ])
    expect(results(JSON.parse(JSON.stringify(list)))).toEqual(list)
    expect(JSON.parse(JSON.stringify(list))).toEqual(list)
  })

  it('keeps the host order instead of sorting the rows', () => {
    const list = results([
      result({ id: 'c', symbol: 'SOLUSDT', updatedAt: 1 }),
      result({ id: 'a', symbol: 'BTCUSDT', updatedAt: 3 }),
      result({ id: 'b', symbol: 'ETHUSDT', updatedAt: 2 })
    ])
    expect(list.map(item => item.id)).toEqual(['c', 'a', 'b'])
  })

  it('rejects a non-array at list level', () => {
    expect(rejection(null).index).toBe(-1)
    expect(rejection({}).index).toBe(-1)
    expect(rejection('res').index).toBe(-1)
    expect(rejection(undefined).index).toBe(-1)
  })

  it('rejects an item that is not a plain object', () => {
    expect(rejection([null])).toMatchObject({ index: 0 })
    expect(rejection([result(), ['BTCUSDT']])).toMatchObject({ index: 1 })
    expect(rejection([result(), new Map()])).toMatchObject({ index: 1 })
  })

  it('rejects a missing, empty, over-long or duplicate id', () => {
    expect(rejection([result({ id: '' })])).toMatchObject({ index: 0 })
    expect(rejection([{ ...result(), id: undefined }])).toMatchObject({ index: 0 })
    expect(rejection([{ ...result(), id: 7 }])).toMatchObject({ index: 0 })
    expect(rejection([result({ id: 'x'.repeat(129) })])).toMatchObject({ index: 0 })
    expect(results([result({ id: 'x'.repeat(128) })])).toHaveLength(1)
    expect(rejection([result(), result({ symbol: 'ETHUSDT' })])).toMatchObject({ index: 1, message: 'duplicate id "r1"' })
  })

  it('rejects an empty, over-long or multi-line symbol and timeframe', () => {
    expect(rejection([result({ symbol: '' })])).toMatchObject({ index: 0 })
    expect(rejection([result({ symbol: ' '.repeat(4) })])).toMatchObject({ index: 0 })
    expect(rejection([result({ symbol: 'X'.repeat(33) })])).toMatchObject({ index: 0 })
    expect(rejection([result({ timeframe: 'H'.repeat(17) })])).toMatchObject({ index: 0 })
    expect(rejection([result({ timeframe: '1H\n4H' })])).toMatchObject({ index: 0 })
    expect(rejection([result({ symbol: undefined })])).toMatchObject({ index: 0 })
    expect(results([result({ symbol: 'X'.repeat(32), timeframe: 'Y'.repeat(16) })])).toHaveLength(1)
  })

  it('rejects unknown trends and statuses', () => {
    expect(rejection([result({ trend: 'up' as never })])).toMatchObject({ index: 0, message: 'trend must be "bullish", "bearish" or "neutral"' })
    expect(rejection([result({ status: 'done' as never })])).toMatchObject({ index: 0 })
    expect(results([result({ trend: 'neutral', status: 'loading' })])).toHaveLength(1)
    expect(results([result({ status: 'stale' })])).toHaveLength(1)
    expect(results([result({ status: 'error' })])).toHaveLength(1)
  })

  it('rejects a non-finite updatedAt', () => {
    expect(rejection([result({ updatedAt: Number.NaN })])).toMatchObject({ index: 0, message: 'updatedAt must be a finite number' })
    expect(rejection([result({ updatedAt: Number.POSITIVE_INFINITY })])).toMatchObject({ index: 0 })
    expect(rejection([{ ...result(), updatedAt: '1700000000000' }])).toMatchObject({ index: 0 })
    expect(results([result({ updatedAt: 0 })])).toHaveLength(1)
  })

  it('rejects the whole list and reports the exact index when one row is invalid', () => {
    expect(rejection([result(), result({ id: 'r2' }), result({ id: 'r3', status: 'unknown' as never })])).toMatchObject({ index: 2 })
    expect(rejection([result({ id: 'r2' }), { ...result(), id: 'r3', trend: 'sideways' }])).toMatchObject({ index: 1 })
  })

  it('accepts an empty list', () => {
    expect(results([])).toEqual([])
  })

  it('returns fresh objects that do not alias the host list', () => {
    const input = [result()]
    const list = results(input)
    list[0].symbol = 'MUTATED'
    expect(input[0].symbol).toBe('BTCUSDT')
  })
})

describe('formatMtfScanTime', () => {
  it('prints a zero-padded local wall clock time', () => {
    expect(formatMtfScanTime(new Date(2026, 11, 1, 9, 5, 7).getTime())).toBe('09:05:07')
    expect(formatMtfScanTime(new Date(2026, 0, 2, 23, 59, 59).getTime())).toBe('23:59:59')
  })

  it('degrades to a placeholder instead of printing NaN', () => {
    expect(formatMtfScanTime(Number.NaN)).toBe('--:--:--')
    expect(formatMtfScanTime(Number.POSITIVE_INFINITY)).toBe('--:--:--')
    expect(formatMtfScanTime(8.64e15 + 1)).toBe('--:--:--')
  })
})

describe('createMtfScanResultSnapshot', () => {
  it('returns a frozen copy that cannot alias the rendered row', () => {
    const source = result()
    const snapshot = createMtfScanResultSnapshot(source)
    expect(snapshot).toEqual(source)
    expect(snapshot).not.toBe(source)
    expect(Object.isFrozen(snapshot)).toBe(true)
  })
})

describe('isMtfScannerCompact', () => {
  it('reserves a column only while the chart keeps a usable width', () => {
    expect(MTF_SCANNER_COMPACT_WIDTH).toBe(720)
    expect(isMtfScannerCompact(MTF_SCANNER_COMPACT_WIDTH - 1)).toBe(true)
    expect(isMtfScannerCompact(MTF_SCANNER_COMPACT_WIDTH)).toBe(false)
    expect(isMtfScannerCompact(1280)).toBe(false)
  })

  it('treats an unmeasured container as not compact', () => {
    expect(isMtfScannerCompact(0)).toBe(false)
    expect(isMtfScannerCompact(Number.NaN)).toBe(false)
  })
})
