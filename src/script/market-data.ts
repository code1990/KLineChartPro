/**
 * I17.5: the host-facing entry for offline `request.security` data.
 *
 * `pine-script-ts` can already consume a minute `marketDataBundle` and a
 * calendar-bound `dailyMarketData`, but until now nothing in Pro could hand
 * them to the script worker. This module is that boundary, and it is
 * deliberately the only one: one type, one validator, one probe builder.
 *
 * Two rules shape everything here.
 *
 * **The input is raw JSON, not a contract DTO.** `createMarketDataBundle()` and
 * `readDailyBundle()` return *derived* fields (`timeframeMs`, `barCount`,
 * `firstTimestamp`, `lastTimestamp`, `hash`) that their own readers refuse on
 * the way back in. A host that passes factory output would therefore fail
 * inside the worker, far from the mistake. Those keys are rejected here with
 * their own code (`E_MARKET_DATA_RAW`) and a message that names the fix, so the
 * error arrives where the host can act on it. This module does not rewrite or
 * strip them: silently repairing the input would hide a host bug behind a
 * bundle nobody can reproduce.
 *
 * **Validation is about transport, never about market data.** Prices, bar
 * ranges, session geometry, calendar identity and hashes are judged by the
 * worker's own validators, which already have a closed error-code set. A second
 * validator here would drift from it and would let Pro and the interpreter
 * disagree about the same bytes. What *is* checked is everything that cannot
 * survive a structured clone or that would silently change meaning: functions,
 * symbols, cycles, class instances, `NaN`, `Infinity`, `BigInt`, holes, and
 * non-enumerable or symbol-keyed properties.
 */

import type { PineScriptBar } from './protocol'

/** One chart-wide input: a minute bundle, plus the optional daily side. */
export interface PineScriptMarketDataInput {
  marketDataBundle: unknown
  dailyMarketData?: unknown
}

/**
 * `SHAPE` — the value cannot be transferred as JSON.
 * `RAW` — the value carries a field only a contract factory produces.
 */
export type PineScriptMarketDataErrorCode = 'E_MARKET_DATA_SHAPE' | 'E_MARKET_DATA_RAW'

export interface PineScriptMarketDataError {
  code: PineScriptMarketDataErrorCode
  message: string
}

export type PineScriptMarketDataResult =
  | { ok: true, data: PineScriptMarketDataInput }
  | { ok: false, error: PineScriptMarketDataError }

/**
 * The probe primary's timeframe.
 *
 * Fixed at one minute because a legal bundle's contexts are strictly coarser
 * than its primary, so every host context is still coarser than this one and a
 * script that also requests a minute context passes preflight. The probe bars
 * are the only bars in this build that are not real.
 */
const PROBE_TIMEFRAME = '1'

/** One minute: the probe bars' spacing, and the smallest legal window. */
const PROBE_CLOSED_THROUGH = 120000

/**
 * The two synthetic bars a probe runs on.
 *
 * They are `0` and `60000` rather than the `0`/`1` pair the no-data probe uses:
 * the probe bundle claims a one-minute primary, and two bars one millisecond
 * apart would make that claim false to anyone who read the timestamps.
 */
const PROBE_BARS: readonly PineScriptBar[] = Object.freeze([
  Object.freeze({ timestamp: 0, open: 1, high: 1, low: 1, close: 1, volume: 1 }),
  Object.freeze({ timestamp: 60000, open: 1, high: 1, low: 1, close: 1, volume: 1 })
])

/** Keys a minute bundle may carry at each level. */
const BUNDLE_KEYS = Object.freeze(['schemaVersion', 'closedThrough', 'primary', 'contexts'])
const BUNDLE_PRIMARY_KEYS = Object.freeze(['symbol', 'timeframe', 'bars'])
const BUNDLE_CONTEXT_KEYS = Object.freeze(['symbol', 'timeframe', 'bars', 'source'])
const BUNDLE_CONTEXT_REQUIRED_KEYS = Object.freeze(['symbol', 'timeframe', 'bars'])

/** Keys the daily input may carry. */
const DAILY_KEYS = Object.freeze(['primaryCalendarId', 'snapshot', 'dailyBundle'])
const DAILY_BUNDLE_KEYS = Object.freeze(['schemaVersion', 'closedThrough', 'context'])
const DAILY_CONTEXT_KEYS = Object.freeze(['symbol', 'timeframe', 'calendarId', 'bars'])

/** The whole input's own keys. */
const INPUT_KEYS = Object.freeze(['marketDataBundle', 'dailyMarketData'])

/**
 * Fields only a contract factory adds.
 *
 * They are listed once so both the rejection and its message stay honest: every
 * one of them is computed from the raw bars, and a caller-supplied copy could
 * disagree with the bars beside it.
 */
const DERIVED_KEYS = Object.freeze(['timeframeMs', 'barCount', 'firstTimestamp', 'lastTimestamp', 'hash'])

function shapeError (path: string, message: string): PineScriptMarketDataError {
  return { code: 'E_MARKET_DATA_SHAPE', message: `${path}: ${message}` }
}

function rawError (path: string, message: string): PineScriptMarketDataError {
  return { code: 'E_MARKET_DATA_RAW', message: `${path}: ${message}` }
}

/** A thrown carrier, so the recursive walk can stop at the first fault. */
class MarketDataFault extends Error {
  readonly detail: PineScriptMarketDataError

  constructor (detail: PineScriptMarketDataError) {
    super(detail.message)
    this.name = 'MarketDataFault'
    this.detail = detail
  }
}

function describe (value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'an array'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'object') return `a ${(value as object).constructor?.name ?? 'object'} instance`
  return typeof value
}

function isPlainObject (value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value) as unknown
  return prototype === Object.prototype || prototype === null
}

/**
 * Own enumerable string keys, after refusing the ones JSON cannot carry.
 *
 * A symbol-keyed or non-enumerable property would be dropped by a structured
 * clone. Dropping it silently is the one outcome that must not happen: the host
 * would believe it passed something it did not, and every later error would
 * point at the wrong field.
 */
function ownKeys (record: Record<string, unknown>, path: string): string[] {
  if (Object.getOwnPropertySymbols(record).length > 0) {
    throw new MarketDataFault(shapeError(path, 'symbol keys cannot be transferred'))
  }
  const names = Object.getOwnPropertyNames(record)
  const enumerable = Object.keys(record)
  if (names.length !== enumerable.length) {
    throw new MarketDataFault(shapeError(path, 'non-enumerable properties cannot be transferred'))
  }
  return enumerable
}

/**
 * Copies one value into plain JSON, or throws the first transport fault.
 *
 * `stack` holds the objects on the current path only, so a value reachable
 * twice is copied twice (which JSON does anyway) while a cycle is refused
 * instead of recursing forever.
 */
function cloneJson (value: unknown, path: string, stack: readonly object[]): unknown {
  if (value === null) return null
  if (typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new MarketDataFault(shapeError(path, `${String(value)} cannot be transferred`))
    }
    // JSON has one zero; keeping `-0` would let two inputs look different to a
    // consumer that compares with `Object.is`.
    return Object.is(value, -0) ? 0 : value
  }
  if (typeof value !== 'object') {
    // function, symbol, bigint, undefined-by-position
    throw new MarketDataFault(shapeError(path, `${typeof value} cannot be transferred`))
  }
  if (stack.includes(value)) {
    throw new MarketDataFault(shapeError(path, 'the input contains a cycle'))
  }
  const next = [...stack, value]
  if (Array.isArray(value)) {
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new MarketDataFault(shapeError(path, 'array properties cannot be transferred'))
    }
    if (Object.keys(value).length !== value.length) {
      throw new MarketDataFault(shapeError(path, 'arrays must be dense and carry no extra properties'))
    }
    const copy: unknown[] = new Array(value.length)
    for (let index = 0; index < value.length; index++) {
      if (!(index in value)) {
        throw new MarketDataFault(shapeError(`${path}[${index}]`, 'array holes cannot be transferred'))
      }
      copy[index] = cloneJson(value[index], `${path}[${index}]`, next)
    }
    return Object.freeze(copy)
  }
  if (!isPlainObject(value)) {
    throw new MarketDataFault(shapeError(path, `${describe(value)} cannot be transferred; pass a plain object`))
  }
  const copy: Record<string, unknown> = {}
  for (const key of ownKeys(value, path)) {
    const field = value[key]
    // JSON's own rule: an `undefined` property simply is not there.
    if (field === undefined) continue
    // A data property, so a key named `__proto__` cannot change the prototype
    // of the copy and quietly delete a field from the result.
    Object.defineProperty(copy, key, {
      value: cloneJson(field, `${path}.${key}`, next),
      enumerable: true,
      writable: false,
      configurable: false
    })
  }
  return Object.freeze(copy)
}

function failWhenKeys (record: Record<string, unknown>, path: string, required: readonly string[], allowed: readonly string[]): void {
  const keys = Object.keys(record)
  for (const key of keys) {
    if (DERIVED_KEYS.includes(key)) {
      throw new MarketDataFault(rawError(
        `${path}.${key}`,
        `${key} is derived from the bars and is not part of the raw contract; pass raw JSON, not contract factory output`
      ))
    }
  }
  for (const key of keys) {
    if (!allowed.includes(key)) {
      throw new MarketDataFault(shapeError(`${path}.${key}`, `unknown key; allowed keys are ${allowed.join(', ')}`))
    }
  }
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) {
      throw new MarketDataFault(shapeError(`${path}.${key}`, 'required key is missing'))
    }
  }
}

function requireLabel (record: Record<string, unknown>, key: string, path: string): void {
  const value = record[key]
  if (typeof value !== 'string' || value.length === 0) {
    throw new MarketDataFault(shapeError(`${path}.${key}`, 'needs a non-empty string'))
  }
}

function requireBars (record: Record<string, unknown>, path: string): void {
  const bars = record['bars']
  if (!Array.isArray(bars) || bars.length === 0) {
    throw new MarketDataFault(shapeError(`${path}.bars`, 'needs a non-empty array'))
  }
  for (let index = 0; index < bars.length; index++) {
    if (!isPlainObject(bars[index])) {
      throw new MarketDataFault(shapeError(`${path}.bars[${index}]`, 'needs a plain object'))
    }
  }
}

function requireVersionAndWindow (record: Record<string, unknown>, path: string): void {
  if (record['schemaVersion'] !== 1) {
    throw new MarketDataFault(shapeError(`${path}.schemaVersion`, 'must be 1'))
  }
  const closedThrough = record['closedThrough']
  if (typeof closedThrough !== 'number' || !Number.isSafeInteger(closedThrough) || closedThrough < 0) {
    throw new MarketDataFault(shapeError(`${path}.closedThrough`, 'needs a non-negative safe integer'))
  }
}

/**
 * Reads one bundle's raw shape.
 *
 * Only the keys the worker reads are checked here; bar fields are left to the
 * worker, because a bar is where the interpreter's own `E_BAR_*` codes live and
 * a second opinion would only produce a different code for the same bytes.
 */
function readBundle (value: unknown, path: string): Record<string, unknown> {
  if (!isPlainObject(value)) {
    throw new MarketDataFault(shapeError(path, `needs a plain object, but found ${describe(value)}`))
  }
  failWhenKeys(value, path, BUNDLE_KEYS, BUNDLE_KEYS)
  requireVersionAndWindow(value, path)

  const primary = value['primary']
  if (!isPlainObject(primary)) {
    throw new MarketDataFault(shapeError(`${path}.primary`, 'needs a plain object'))
  }
  failWhenKeys(primary, `${path}.primary`, BUNDLE_PRIMARY_KEYS, BUNDLE_PRIMARY_KEYS)
  requireLabel(primary, 'symbol', `${path}.primary`)
  requireLabel(primary, 'timeframe', `${path}.primary`)
  requireBars(primary, `${path}.primary`)

  const contexts = value['contexts']
  if (!Array.isArray(contexts)) {
    throw new MarketDataFault(shapeError(`${path}.contexts`, 'needs an array'))
  }
  for (let index = 0; index < contexts.length; index++) {
    const contextPath = `${path}.contexts[${index}]`
    const context = contexts[index]
    if (!isPlainObject(context)) {
      throw new MarketDataFault(shapeError(contextPath, 'needs a plain object'))
    }
    failWhenKeys(context, contextPath, BUNDLE_CONTEXT_REQUIRED_KEYS, BUNDLE_CONTEXT_KEYS)
    requireLabel(context, 'symbol', contextPath)
    requireLabel(context, 'timeframe', contextPath)
    requireBars(context, contextPath)
    const source = context['source']
    if (source !== undefined && !isPlainObject(source)) {
      throw new MarketDataFault(shapeError(`${contextPath}.source`, 'needs a plain object'))
    }
  }
  return value
}

/** Reads the daily input's raw shape; the snapshot's inside is the worker's. */
function readDaily (value: unknown, path: string): Record<string, unknown> {
  if (!isPlainObject(value)) {
    throw new MarketDataFault(shapeError(path, `needs a plain object, but found ${describe(value)}`))
  }
  failWhenKeys(value, path, DAILY_KEYS, DAILY_KEYS)
  requireLabel(value, 'primaryCalendarId', path)

  const snapshot = value['snapshot']
  if (!isPlainObject(snapshot)) {
    throw new MarketDataFault(shapeError(`${path}.snapshot`, 'needs a plain object'))
  }

  const bundle = value['dailyBundle']
  if (!isPlainObject(bundle)) {
    throw new MarketDataFault(shapeError(`${path}.dailyBundle`, 'needs a plain object'))
  }
  failWhenKeys(bundle, `${path}.dailyBundle`, DAILY_BUNDLE_KEYS, DAILY_BUNDLE_KEYS)
  requireVersionAndWindow(bundle, `${path}.dailyBundle`)

  const context = bundle['context']
  const contextPath = `${path}.dailyBundle.context`
  if (!isPlainObject(context)) {
    throw new MarketDataFault(shapeError(contextPath, 'needs a plain object'))
  }
  failWhenKeys(context, contextPath, DAILY_CONTEXT_KEYS, DAILY_CONTEXT_KEYS)
  requireLabel(context, 'symbol', contextPath)
  requireLabel(context, 'timeframe', contextPath)
  requireLabel(context, 'calendarId', contextPath)
  requireBars(context, contextPath)
  return value
}

/**
 * Validates and clones one chart-wide input.
 *
 * The order is fixed: transport faults first (they can appear anywhere in the
 * value), then the input's own keys, then the bundle, then the daily side. A
 * host fixing one complaint at a time meets them in that order.
 */
export function readPineScriptMarketData (value: unknown): PineScriptMarketDataResult {
  try {
    const cloned = cloneJson(value, 'pineScriptMarketData', [])
    if (!isPlainObject(cloned)) {
      // `cloneJson` already refused every value JSON cannot carry; an array or
      // `null` survives it (both are legal JSON) and is refused here, because the
      // input has named fields rather than positional ones.
      throw new MarketDataFault(shapeError('pineScriptMarketData', `needs a plain object, but found ${describe(cloned)}`))
    }
    const record = cloned as Record<string, unknown>
    failWhenKeys(record, 'pineScriptMarketData', ['marketDataBundle'], INPUT_KEYS)
    readBundle(record['marketDataBundle'], 'pineScriptMarketData.marketDataBundle')
    const daily = record['dailyMarketData']
    if (daily !== undefined) readDaily(daily, 'pineScriptMarketData.dailyMarketData')
    return { ok: true, data: cloned as unknown as PineScriptMarketDataInput }
  } catch (error) {
    if (error instanceof MarketDataFault) return { ok: false, error: error.detail }
    throw error
  }
}

/**
 * The bundle a probe runs on: synthetic one-minute bars, the host's contexts.
 *
 * A probe only exists to discover plot slots, and the interpreter refuses any
 * `request.security` without a bundle whose primary matches the run's bars.
 * Sending the host's real bundle on the probe would fail that check — the probe
 * has two bars, the chart has thousands. A synthetic primary that overlaps no
 * session projects `null` everywhere, so nothing is read from the future, and
 * the host's contexts are kept so a script that also requests a coarser minute
 * context still passes preflight.
 *
 * The bars are returned by reference: the same array goes into the message, so
 * there is exactly one copy of the only two bars that are not real.
 */
export function createProbeMarketData (input: PineScriptMarketDataInput): { bars: readonly PineScriptBar[], bundle: unknown } {
  const bundle = input.marketDataBundle as Record<string, unknown>
  const primary = bundle['primary'] as Record<string, unknown>
  const closedThrough = bundle['closedThrough'] as number
  return {
    bars: PROBE_BARS,
    bundle: Object.freeze({
      schemaVersion: 1,
      closedThrough: Math.max(closedThrough, PROBE_CLOSED_THROUGH),
      primary: Object.freeze({
        symbol: primary['symbol'] as string,
        timeframe: PROBE_TIMEFRAME,
        bars: PROBE_BARS
      }),
      contexts: bundle['contexts']
    })
  }
}
