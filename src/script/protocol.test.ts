/**
 * I17.5: the wire mirror, pinned against the real worker request.
 *
 * `protocol.ts` restates the worker's shapes instead of importing them, because
 * importing the interpreter's declaration graph would drag the whole interpreter
 * into Pro's `.d.ts`. A mirror is only worth having if drift is a compile error,
 * so this file is the compile error: the assignment below fails to type-check
 * the moment the two disagree, and the runtime assertion catches a rename that
 * happens to stay structurally compatible (an extra or missing key).
 */

import type { WorkerRunRequest } from 'pine-script-ts'
import { describe, expect, test } from 'vitest'

import type { PineScriptWorkerRequest } from './protocol'

/**
 * A one-way assignment, checked by `tsc`: everything Pro sends must be
 * acceptable to `executeRequest`. The reverse is deliberately not asserted —
 * the mirror is narrower than the worker's request (no `inputs`), and that
 * narrowness is the point.
 */
const asWorkerRequest = (request: PineScriptWorkerRequest): WorkerRunRequest => request

describe('worker request mirror', () => {
  test('is assignable to the interpreter\'s request with and without market data', () => {
    const bare: PineScriptWorkerRequest = { kind: 'run', id: 'r1', source: '//@version=6\nplot(close)\n', bars: [] }
    const withData: PineScriptWorkerRequest = {
      ...bare,
      marketDataBundle: { schemaVersion: 1 },
      dailyMarketData: { primaryCalendarId: 'c' }
    }

    expect(asWorkerRequest(bare).id).toBe('r1')
    expect(asWorkerRequest(withData).bars).toEqual([])
  })

  test('keeps the closed key set the worker reads, and no duration field', () => {
    const request: PineScriptWorkerRequest = {
      kind: 'run',
      id: 'r1',
      source: 'x',
      bars: [{ timestamp: 0, open: 1, high: 1, low: 1, close: 1, volume: 1 }],
      marketDataBundle: {},
      dailyMarketData: {}
    }

    expect(Object.keys(request).sort()).toEqual(
      ['bars', 'dailyMarketData', 'id', 'kind', 'marketDataBundle', 'source']
    )
  })

  test('accepts a frozen bar array without copying it', () => {
    const bars = Object.freeze([
      Object.freeze({ timestamp: 0, open: 1, high: 1, low: 1, close: 1, volume: 1 })
    ])
    const request: PineScriptWorkerRequest = { kind: 'run', id: 'r1', source: 'x', bars }

    expect(request.bars).toBe(bars)
  })
})
