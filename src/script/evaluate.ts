/**
 * v1.8.2 Pine-like language, version 1: evaluator.
 *
 * The evaluator is the only place a script touches chart data. It receives a
 * frozen AST plus the bar array and returns one value per bar — never a partial
 * array, never a mutated input, never a callback into the host. A bar whose
 * value cannot be computed (warm-up, non-finite input, a hole inside the window)
 * yields `null`, which the caller renders as "no point" rather than 0.
 *
 * `sma`, `ema` and `rsi` are implemented here directly: no `eval`, no `Function`,
 * no prototype walking, no dynamic property access by user-provided name.
 */

import { createPineLikeError, type PineLikeError } from './tokens'
import {
  MAX_WINDOW_LENGTH,
  PINE_LIKE_LANGUAGE_VERSION,
  SUPPORTED_FUNCTIONS,
  SUPPORTED_SERIES,
  type PineLikeAssignmentStatement,
  type PineLikeFunctionName,
  type PineLikeIndicatorStatement,
  type PineLikePlotStatement,
  type PineLikeProgram
} from './parser'

export interface PineLikeEvaluation {
  /** One entry per input bar; `null` means "no point at this bar". */
  values: Array<number | null>
  /** The resolved window length, so a legend can be rendered without re-parsing. */
  window: number
  /** The whitelisted function that produced `values`. */
  fn: PineLikeFunctionName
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

/**
 * Exponential moving average seeded by the SMA of the first full window.
 *
 * The first value appears only after `window` consecutive finite closes; from
 * there on `alpha = 2 / (window + 1)`. A non-finite or missing close emits
 * `null`, drops the carried value and forces a fresh full window before the line
 * resumes — the line never bridges a hole.
 */
export function evaluateEma (dataList: unknown[], window: number): Array<number | null> {
  const values: Array<number | null> = new Array(dataList.length)
  const alpha = 2 / (window + 1)
  let seedSum = 0
  let seedCount = 0
  let previous: number | null = null

  for (let index = 0; index < dataList.length; index++) {
    const close = readClose(dataList[index])
    if (typeof close !== 'number' || !Number.isFinite(close)) {
      seedSum = 0
      seedCount = 0
      previous = null
      values[index] = null
      continue
    }
    if (previous === null) {
      seedSum += close
      seedCount++
      if (seedCount < window) {
        values[index] = null
      } else {
        previous = seedSum / window
        values[index] = previous
      }
      continue
    }
    previous = alpha * close + (1 - alpha) * previous
    values[index] = previous
  }
  return values
}

/**
 * Relative strength index with Wilder smoothing.
 *
 * Needs `window + 1` consecutive finite closes: the first value uses the mean
 * gain/loss of the first `window` changes, later ones the Wilder recursion
 * `(average * (window - 1) + change) / window`. Flat windows resolve explicitly
 * (both zero -> 50, only loss zero -> 100, only gain zero -> 0) instead of
 * dividing by zero. An invalid close restarts the warm-up.
 */
export function evaluateRsi (dataList: unknown[], window: number): Array<number | null> {
  const values: Array<number | null> = new Array(dataList.length)
  let run = 0
  let previousClose: number | null = null
  let gainSum = 0
  let lossSum = 0
  let averageGain: number | null = null
  let averageLoss: number | null = null

  for (let index = 0; index < dataList.length; index++) {
    const close = readClose(dataList[index])
    if (typeof close !== 'number' || !Number.isFinite(close)) {
      run = 0
      previousClose = null
      gainSum = 0
      lossSum = 0
      averageGain = null
      averageLoss = null
      values[index] = null
      continue
    }
    if (previousClose === null) {
      previousClose = close
      run = 1
      values[index] = null
      continue
    }
    const change = close - previousClose
    previousClose = close
    run++
    const gain = change > 0 ? change : 0
    const loss = change < 0 ? -change : 0

    if (averageGain === null || averageLoss === null) {
      gainSum += gain
      lossSum += loss
      if (run < window + 1) {
        values[index] = null
        continue
      }
      averageGain = gainSum / window
      averageLoss = lossSum / window
      values[index] = rsiFrom(averageGain, averageLoss)
      continue
    }

    averageGain = (averageGain * (window - 1) + gain) / window
    averageLoss = (averageLoss * (window - 1) + loss) / window
    values[index] = rsiFrom(averageGain, averageLoss)
  }
  return values
}

function rsiFrom (averageGain: number, averageLoss: number): number {
  if (averageGain === 0 && averageLoss === 0) return 50
  if (averageLoss === 0) return 100
  if (averageGain === 0) return 0
  return 100 - 100 / (1 + averageGain / averageLoss)
}

function evaluateFunction (fn: PineLikeFunctionName, dataList: unknown[], window: number): Array<number | null> {
  switch (fn) {
    case 'sma': return evaluateSma(dataList, window)
    case 'ema': return evaluateEma(dataList, window)
    case 'rsi': return evaluateRsi(dataList, window)
  }
}

export function evaluatePineLike (program: PineLikeProgram, dataList: unknown): PineLikeEvaluateResult {
  if (program === null || typeof program !== 'object') {
    return { ok: false, error: createPineLikeError('E_RUNTIME', 'The program must be an object.', 1, 1) }
  }
  if (program.languageVersion !== PINE_LIKE_LANGUAGE_VERSION) {
    return {
      ok: false,
      error: createPineLikeError(
        'E_UNSUPPORTED_FEATURE',
        `Language version ${String(program.languageVersion)} is not supported; this build evaluates version ${PINE_LIKE_LANGUAGE_VERSION}.`,
        1,
        1
      )
    }
  }
  if (!Array.isArray(dataList)) {
    return { ok: false, error: createPineLikeError('E_RUNTIME', 'The bar list must be an array.', 1, 1) }
  }

  const statements = Array.isArray(program.statements) ? program.statements : []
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
  if (typeof window !== 'number' || !Number.isInteger(window) || window <= 0 || window > MAX_WINDOW_LENGTH) {
    return {
      ok: false,
      error: createPineLikeError(
        'E_INVALID_NUMBER',
        `The window must be a positive integer no greater than ${MAX_WINDOW_LENGTH}.`,
        assignment.line,
        assignment.column
      )
    }
  }

  const call = plot.call
  const args: unknown[] = Array.isArray(call?.args) ? call.args : []
  const fn = call?.name as PineLikeFunctionName
  if (!(SUPPORTED_FUNCTIONS as readonly string[]).includes(fn) || args.length !== 2) {
    return {
      ok: false,
      error: createPineLikeError('E_UNKNOWN_FUNCTION', `The plot must call ${SUPPORTED_FUNCTIONS.join('(), ')}() with two arguments.`, plot.line, plot.column)
    }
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

  return { ok: true, evaluation: { values: evaluateFunction(fn, dataList, window), window, fn } }
}
