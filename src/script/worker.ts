/**
 * v1.8.3 Pine-like scripts, version 1: the worker side of the protocol.
 *
 * This module is the only place a script runs outside the main thread. It is
 * bundled on its own by the `virtual:pine-like-worker-source` plugin and turned
 * into a module worker by `worker-entry.ts`, so the code that runs there is the
 * reviewed evaluator, not a copy.
 *
 * The worker is deliberately dumb: it re-validates the request, re-validates the
 * AST (version, shape, window, function, series) and returns one value per bar
 * or a stable error code. It never evaluates JavaScript from the source text and
 * never keeps state between messages.
 */

import { evaluatePineLike } from './evaluate'
import { MAX_PINE_LIKE_BARS, PINE_LIKE_LANGUAGE_VERSION } from './limits'
import type { PineLikeProgram } from './parser'

export interface PineLikeWorkerRequest {
  type: 'calc'
  id: string
  revision: string
  generation: number
  program: PineLikeProgram
  /** One entry per bar; `null` stands for a bar without a finite close. */
  closes: Array<number | null>
}

export interface PineLikeWorkerResult {
  type: 'result'
  id: string
  revision: string
  generation: number
  values: Array<number | null>
}

export interface PineLikeWorkerError {
  type: 'error'
  id: string
  revision: string
  generation: number
  error: { code: string, line: number, column: number }
}

/** A message that could not be understood at all; echoed without ids. */
export interface PineLikeWorkerInvalid {
  type: 'invalid'
}

export type PineLikeWorkerResponse = PineLikeWorkerResult | PineLikeWorkerError | PineLikeWorkerInvalid

function isRecord (value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorResponse (
  request: Pick<PineLikeWorkerRequest, 'id' | 'revision' | 'generation'>,
  code: string,
  line = 1,
  column = 1
): PineLikeWorkerError {
  return { type: 'error', id: request.id, revision: request.revision, generation: request.generation, error: { code, line, column } }
}

/**
 * Pure request handler. `worker.ts` wires it to `postMessage`; unit tests call
 * it directly, which is why the message shape is validated here rather than
 * trusted from the channel.
 */
export function handlePineLikeWorkerRequest (value: unknown): PineLikeWorkerResponse {
  if (!isRecord(value) || value.type !== 'calc') return { type: 'invalid' }
  const { id, revision, generation, program, closes } = value
  if (typeof id !== 'string' || typeof revision !== 'string' || !Number.isInteger(generation) || (generation as number) <= 0) {
    return { type: 'invalid' }
  }
  const request = { id, revision, generation: generation as number }
  if (!isRecord(program) || program.languageVersion !== PINE_LIKE_LANGUAGE_VERSION) {
    return errorResponse(request, 'E_UNSUPPORTED_FEATURE')
  }
  if (!Array.isArray(closes)) {
    return errorResponse(request, 'E_RUNTIME')
  }
  if (closes.length > MAX_PINE_LIKE_BARS) {
    return errorResponse(request, 'E_LIMIT')
  }
  for (let index = 0; index < closes.length; index++) {
    const close = closes[index]
    if (close !== null && (typeof close !== 'number' || !Number.isFinite(close))) {
      // A forged message must not smuggle a non-number into the evaluator.
      return errorResponse(request, 'E_RUNTIME')
    }
  }
  const bars = closes.map(close => ({ close }))
  const evaluated = evaluatePineLike(program as unknown as PineLikeProgram, bars)
  if (!evaluated.ok) {
    return errorResponse(request, evaluated.error.code, evaluated.error.line, evaluated.error.column)
  }
  const values = evaluated.evaluation.values.map(value => (typeof value === 'number' && Number.isFinite(value) ? value : null))
  return { type: 'result', id: request.id, revision: request.revision, generation: request.generation, values }
}

/**
 * Wires the handler to the worker global scope.
 *
 * The guard keeps a plain `import` in a DOM environment (unit tests, SSR) from
 * registering a listener: only a real dedicated worker has `postMessage` and no
 * `document`.
 */
export function connectPineLikeWorker (scope: unknown): boolean {
  if (!isRecord(scope) || typeof scope.postMessage !== 'function' || typeof scope.addEventListener !== 'function') return false
  if (scope.document !== undefined) return false
  const worker = scope as unknown as {
    postMessage: (message: unknown) => void
    addEventListener: (type: 'message', listener: (event: { data: unknown }) => void) => void
  }
  worker.addEventListener('message', event => {
    worker.postMessage(handlePineLikeWorkerRequest(event.data))
  })
  return true
}

connectPineLikeWorker(globalThis)
