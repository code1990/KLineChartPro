import { describe, expect, it, vi } from 'vitest'

import { compilePineLikeDeclarations } from './declaration'
import { MAX_PINE_LIKE_BARS } from './limits'
import { connectPineLikeWorker, handlePineLikeWorkerRequest } from './worker'

const SMA = ['indicator("SMA close", overlay = true)', 'length = 3', 'plot(sma(close, length))', ''].join('\n')

const program = (): unknown => {
  const result = compilePineLikeDeclarations([{ id: 'sma', languageVersion: 1, source: SMA, visible: true }])
  if (!result.ok) throw new Error(result.error.message)
  return result.scripts[0].program
}

const request = (overrides: Record<string, unknown> = {}): unknown => ({
  type: 'calc', id: 'sma', revision: 'rev', generation: 1, program: program(), closes: [1, 2, 3, 4],
  ...overrides
})

describe('handlePineLikeWorkerRequest', () => {
  it('evaluates a well-formed request and returns one value per bar', () => {
    const response = handlePineLikeWorkerRequest(request())
    expect(response.type).toBe('result')
    if (response.type !== 'result') return
    expect(response).toMatchObject({ id: 'sma', revision: 'rev', generation: 1 })
    expect(response.values).toEqual([null, null, 2, 3])
  })

  it('keeps a gap where the close is missing instead of interpolating', () => {
    const response = handlePineLikeWorkerRequest(request({ closes: [1, 2, null, 4] }))
    expect(response.type).toBe('result')
    if (response.type !== 'result') return
    expect(response.values).toEqual([null, null, null, null])
  })

  it('rejects envelopes it cannot read', () => {
    for (const invalid of [null, 1, 'calc', [], { type: 'other' }, { type: 'calc' }, request({ id: 1 }), request({ generation: 0 })]) {
      expect(handlePineLikeWorkerRequest(invalid).type).toBe('invalid')
    }
  })

  it('rejects an unsupported AST version', () => {
    const response = handlePineLikeWorkerRequest(request({ program: { ...(program() as object), languageVersion: 2 } }))
    expect(response.type).toBe('error')
    if (response.type !== 'error') return
    expect(response.error.code).toBe('E_UNSUPPORTED_FEATURE')
  })

  it('rejects a non-finite close smuggled into the message', () => {
    const response = handlePineLikeWorkerRequest(request({ closes: [1, Number.POSITIVE_INFINITY, 3, 4] }))
    expect(response.type).toBe('error')
    if (response.type !== 'error') return
    expect(response.error.code).toBe('E_RUNTIME')
  })

  it('refuses more bars than the budget', () => {
    const response = handlePineLikeWorkerRequest(request({ closes: new Array(MAX_PINE_LIKE_BARS + 1).fill(1) }))
    expect(response.type).toBe('error')
    if (response.type !== 'error') return
    expect(response.error.code).toBe('E_LIMIT')
  })

  it('reports an invalid program with its position instead of evaluating it', () => {
    const tampered = JSON.parse(JSON.stringify(program())) as { statements: Array<{ kind: string, call?: { name: string } }> }
    const plot = tampered.statements.find(statement => statement.kind === 'plot')
    if (plot?.call !== undefined) plot.call.name = 'wma'
    const response = handlePineLikeWorkerRequest(request({ program: tampered }))
    expect(response.type).toBe('error')
    if (response.type !== 'error') return
    expect(response.error.code).toBe('E_UNKNOWN_FUNCTION')
    expect(response.error.line).toBe(3)
  })

  it('never returns a non-finite value', () => {
    // A huge but legal window cannot produce NaN/Infinity; a missing series must
    // still map to a hole, and the response type itself is a finite number check.
    const response = handlePineLikeWorkerRequest(request({ closes: [0, 0, 0, 0] }))
    expect(response.type).toBe('result')
    if (response.type !== 'result') return
    for (const value of response.values) {
      expect(value === null || Number.isFinite(value)).toBe(true)
    }
  })
})

describe('connectPineLikeWorker', () => {
  it('wires the handler only in a worker-like scope', () => {
    const postMessage = vi.fn()
    const listeners: Array<(event: { data: unknown }) => void> = []
    const scope = {
      postMessage,
      addEventListener: (type: string, listener: (event: { data: unknown }) => void) => { if (type === 'message') listeners.push(listener) }
    }
    expect(connectPineLikeWorker(scope)).toBe(true)
    listeners.forEach(listener => { listener({ data: request() }) })
    expect(postMessage).toHaveBeenCalledTimes(1)
    expect((postMessage.mock.calls[0][0] as { type: string }).type).toBe('result')

    // A DOM global has `document`, so importing the module in jsdom must not
    // register a listener on `window`.
    expect(connectPineLikeWorker({ ...scope, document: {} })).toBe(false)
    expect(connectPineLikeWorker(null)).toBe(false)
  })
})
