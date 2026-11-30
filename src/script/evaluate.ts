/**
 * v1.8.1 prototype: evaluator for the Pine-like language.
 *
 * The evaluator is the only place a script touches chart data. It receives a
 * frozen AST plus the bar array and returns one value per bar — never a partial
 * array, never a mutated input, never a callback into the host. A window that
 * cannot be computed (not enough samples, non-finite input, a hole inside the
 * window) yields `null`, which the caller renders as "no point" rather than 0.
 *
 * `sma` is implemented here directly: no `eval`, no `Function`, no prototype
 * walking, no dynamic property access by user-provided name.
 */

import { createPineLikeError, type PineLikeError } from './tokens'
import {
  MAX_SMA_LENGTH,
  SUPPORTED_SERIES,
  type PineLikeAssignmentStatement,
  type PineLikeIndicatorStatement,
  type PineLikePlotStatement,
  type PineLikeProgram
} from './parser'

export interface PineLikeEvaluation {
  /** One entry per input bar; `null` means "no point at this bar". */
  values: Array<number | null>
  /** The resolved window length, so a legend can be rendered without re-parsing. */
  window: number
}

export type PineLikeEvaluateResult =
  | { ok: true, evaluation: PineLikeEvaluation }
  | { ok: false, error: PineLikeError }

function readClose (bar: unknown): unknown {
  if (typeof bar !== 'object' || bar === null) return undefined
  return (bar as { close?: unknown }).close
}

/**
 * Arithmetic mean over `[index - window + 1, index]`.
 *
 * Returns `null` for every window that is short of samples or that contains a
 * non-finite close, which is what makes the plotted line start exactly at the
 * first fully valid window instead of interpolating across a hole.
 */
export function evaluateSma (dataList: unknown[], window: number): Array<number | null> {
  const values: Array<number | null> = new Array(dataList.length)
  for (let index = 0; index < dataList.length; index++) {
    if (index + 1 < window) {
      values[index] = null
      continue
    }
    let sum = 0
    let valid = true
    for (let cursor = index - window + 1; cursor <= index; cursor++) {
      const close = readClose(dataList[cursor])
      if (typeof close !== 'number' || !Number.isFinite(close)) {
        valid = false
        break
      }
      sum += close
    }
    values[index] = valid ? sum / window : null
  }
  return values
}

export function evaluatePineLike (program: PineLikeProgram, dataList: unknown): PineLikeEvaluateResult {
  if (!Array.isArray(dataList)) {
    return { ok: false, error: createPineLikeError('E_RUNTIME', 'The bar list must be an array.', 1, 1) }
  }

  const statements = Array.isArray(program?.statements) ? program.statements : []
  const indicator = statements.find(
    (statement): statement is PineLikeIndicatorStatement => statement.kind === 'indicator'
  )
  const assignment = statements.find(
    (statement): statement is PineLikeAssignmentStatement => statement.kind === 'assignment'
  )
  const plot = statements.find(
    (statement): statement is PineLikePlotStatement => statement.kind === 'plot'
  )

  if (indicator === undefined || assignment === undefined || plot === undefined) {
    return { ok: false, error: createPineLikeError('E_RUNTIME', 'The program is missing a declaration, a constant or a plot.', 1, 1) }
  }

  const window = assignment.value
  if (typeof window !== 'number' || !Number.isInteger(window) || window <= 0 || window > MAX_SMA_LENGTH) {
    return {
      ok: false,
      error: createPineLikeError(
        'E_INVALID_NUMBER',
        `The window must be a positive integer no greater than ${MAX_SMA_LENGTH}.`,
        assignment.line,
        assignment.column
      )
    }
  }

  const call = plot.call
  const args: unknown[] = Array.isArray(call?.args) ? call.args : []
  if (call?.name !== 'sma' || args.length !== 2) {
    return { ok: false, error: createPineLikeError('E_RUNTIME', 'The plot must call sma(close, window).', plot.line, plot.column) }
  }

  const series = args[0] as { kind?: unknown, name?: unknown, line?: number, column?: number }
  if (series?.kind !== 'identifier' || !(SUPPORTED_SERIES as readonly string[]).includes(series.name as string)) {
    return {
      ok: false,
      error: createPineLikeError('E_UNSUPPORTED_SERIES', 'Only the close series is available.', series?.line ?? 1, series?.column ?? 1)
    }
  }

  const windowArgument = args[1] as { kind?: unknown, name?: unknown, line?: number, column?: number }
  if (windowArgument?.kind !== 'identifier' || windowArgument.name !== assignment.name) {
    return {
      ok: false,
      error: createPineLikeError(
        'E_UNDEFINED_IDENTIFIER',
        `"${String(windowArgument?.name)}" is not the declared constant "${assignment.name}".`,
        windowArgument?.line ?? 1,
        windowArgument?.column ?? 1
      )
    }
  }

  return { ok: true, evaluation: { values: evaluateSma(dataList, window), window } }
}
