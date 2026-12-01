/**
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at

 * http://www.apache.org/licenses/LICENSE-2.0

 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * v1.10 MTF scanner results (read-only host data).
 *
 * The multi-timeframe aggregation, the data fetching, the refresh cadence and
 * the "is this stale?" decision all belong to the host. Pro only renders the
 * finished rows, so `MtfScanResult` is a closed, JSON-serializable DTO: no
 * score, signal, formula, bar array, HTML, error stack or data-source
 * credential. `trend` is a display-only market direction, not a trade signal,
 * and `status` is the host's own freshness verdict — Pro never promotes a row
 * to `stale` from its local clock.
 */
export type MtfScanTrend = 'bullish' | 'bearish' | 'neutral'

export type MtfScanStatus = 'ready' | 'loading' | 'stale' | 'error'

export interface MtfScanResult {
  /** Stable and unique inside one list; used for identity, never drawn. */
  id: string
  /** Human-readable symbol the host scanned (`BTCUSDT`, `AAPL`, ...). */
  symbol: string
  /** Timeframe text of the completed scan, kept verbatim (`1H`, `4H`, `1D`). */
  timeframe: string
  trend: MtfScanTrend
  /** The host's freshness verdict for this row. */
  status: MtfScanStatus
  /** Finite epoch milliseconds of the last completed scan. */
  updatedAt: number
}

export type MtfScanResultClickCallback = (result: MtfScanResult) => void

export interface MtfScanValidationError {
  /** `-1` means a list-level error rather than a per-item one. */
  index: number
  message: string
}

export type MtfScanCompileResult =
  | { ok: true, results: MtfScanResult[] }
  | { ok: false, error: MtfScanValidationError }

/**
 * Below this content width the scanner stops reserving a column on the right
 * and docks under the chart instead, so the chart never gets squeezed into a
 * strip. Measured on the chart container, not the window: an embedded chart in
 * a wide viewport still gets the compact layout.
 */
export const MTF_SCANNER_COMPACT_WIDTH = 720

const MAX_ID_LENGTH = 128

const MAX_SYMBOL_LENGTH = 32

const MAX_TIMEFRAME_LENGTH = 16

const TRENDS: MtfScanTrend[] = ['bullish', 'bearish', 'neutral']

const STATUSES: MtfScanStatus[] = ['ready', 'loading', 'stale', 'error']

const RESULT_KEYS: Array<keyof MtfScanResult> = ['id', 'symbol', 'timeframe', 'trend', 'status', 'updatedAt']

// Rendered as a single table cell, so a line break or a control character
// would break the row instead of informing the reader.
const SINGLE_LINE = /^[^\u0000-\u001F\u007F]+$/

const fail = (index: number, message: string): MtfScanCompileResult => ({ ok: false, error: { index, message } })

/**
 * Validates the whole list before it reaches the UI. One invalid row rejects
 * the entire list, so the scanner never shows a partial scan: the caller keeps
 * the rows it already displays. Unknown fields are rejected too, so a host
 * cannot mistake an ignored `score` or `signal` for an applied one.
 */
export function createMtfScanResults (value: unknown): MtfScanCompileResult {
  if (!Array.isArray(value)) {
    return fail(-1, 'mtfScanResults must be an array')
  }
  const ids = new Set<string>()
  const results: MtfScanResult[] = []
  for (let index = 0; index < value.length; index++) {
    const item = value[index] as Partial<MtfScanResult> | null | undefined
    if (typeof item !== 'object' || item === null || Array.isArray(item) || Object.getPrototypeOf(item) !== Object.prototype) {
      return fail(index, 'result must be an object')
    }
    if (Object.keys(item).some(key => !RESULT_KEYS.includes(key as keyof MtfScanResult))) {
      return fail(index, 'result contains an unknown field')
    }
    if (typeof item.id !== 'string' || item.id.length === 0 || item.id.length > MAX_ID_LENGTH) {
      return fail(index, `id must be a non-empty string of at most ${MAX_ID_LENGTH} characters`)
    }
    if (ids.has(item.id)) {
      return fail(index, `duplicate id "${item.id}"`)
    }
    if (typeof item.symbol !== 'string' || !SINGLE_LINE.test(item.symbol) || item.symbol.trim().length === 0 || item.symbol.length > MAX_SYMBOL_LENGTH) {
      return fail(index, `symbol must be a non-blank single-line string of at most ${MAX_SYMBOL_LENGTH} characters`)
    }
    if (typeof item.timeframe !== 'string' || !SINGLE_LINE.test(item.timeframe) || item.timeframe.trim().length === 0 || item.timeframe.length > MAX_TIMEFRAME_LENGTH) {
      return fail(index, `timeframe must be a non-blank single-line string of at most ${MAX_TIMEFRAME_LENGTH} characters`)
    }
    if (!TRENDS.includes(item.trend as MtfScanTrend)) {
      return fail(index, 'trend must be "bullish", "bearish" or "neutral"')
    }
    if (!STATUSES.includes(item.status as MtfScanStatus)) {
      return fail(index, 'status must be "ready", "loading", "stale" or "error"')
    }
    if (!Number.isFinite(item.updatedAt)) {
      return fail(index, 'updatedAt must be a finite number')
    }
    ids.add(item.id)
    results.push({
      id: item.id,
      symbol: item.symbol,
      timeframe: item.timeframe,
      trend: item.trend as MtfScanTrend,
      status: item.status as MtfScanStatus,
      updatedAt: item.updatedAt as number
    })
  }
  return { ok: true, results }
}

/** A click callback gets a read-only point-in-time row, never UI state. */
export function createMtfScanResultSnapshot (result: MtfScanResult): MtfScanResult {
  return Object.freeze({ ...result })
}

/**
 * Local wall-clock `HH:mm:ss` of the last completed scan. It is a timestamp
 * label only: the panel never derives age or freshness from it, because the
 * host already said what the row's status is.
 */
export function formatMtfScanTime (updatedAt: number): string {
  if (!Number.isFinite(updatedAt)) return '--:--:--'
  const date = new Date(updatedAt)
  if (!Number.isFinite(date.getTime())) return '--:--:--'
  const pad = (value: number): string => (value < 10 ? `0${value}` : `${value}`)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/**
 * The scanner reserves a column only while the chart keeps a usable width.
 * A zero width (hidden container, no layout yet) is not compact: it would
 * otherwise dock the scanner before the first measurement.
 */
export function isMtfScannerCompact (contentWidth: number): boolean {
  return Number.isFinite(contentWidth) && contentWidth > 0 && contentWidth < MTF_SCANNER_COMPACT_WIDTH
}
