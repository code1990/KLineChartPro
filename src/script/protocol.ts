/**
 * P6: the wire shape spoken with `pine-script-ts/worker-entry`.
 *
 * These are structural mirrors, not imports. The main thread must not depend on
 * the interpreter's declaration graph (the host would otherwise re-export it and
 * `dts-bundle-generator` would inline the whole interpreter), so the shapes are
 * restated here and `protocol.test.ts` pins them against the real types with
 * type-level assertions.
 *
 * `RuntimeValue` is narrowed to `number | null` on purpose: a `plot` of a
 * boolean or string series is refused by the runtime, so any other value in a
 * plot array is a protocol violation rather than data.
 */

import type { KLineData } from 'klinecharts'

/** One bar in the shape the worker accepts (`OhlcvBar`). */
export interface PineScriptBar {
  timestamp: number
  open: number | null
  high: number | null
  low: number | null
  close: number | null
  volume: number | null
}

/** One `plot` call: a title for the legend and one value per bar. */
export interface PineScriptPlot {
  title: string
  values: Array<number | null>
}

/**
 * One visual output the script declared, mirrored from `VisualOutput` in
 * `pine-script-ts`.
 *
 * The `kind` tag is the schema version, so this union grows by adding tags and
 * an unknown tag must be treated as a protocol error rather than skipped. The
 * mirror is deliberately narrow: a `hline` is a level, not a per-bar series, so
 * there is no array here — which is exactly why it can be drawn as one overlay
 * instead of a second indicator figure.
 */
export interface PineScriptHlineVisual {
  kind: 'hline'
  /** Zero-based position among the script's `hline` calls, in source order. */
  index: number
  title: string
  /** `null` only when the run had no bars; nothing must be drawn for it. */
  price: number | null
}

export type PineScriptVisual = PineScriptHlineVisual

export interface PineScriptDiagnostic {
  code: string
  message: string
  line: number
  column: number
}

/** The successful half of a run. */
export interface PineScriptRunSuccess {
  ok: true
  barCount: number
  metadata: { title: string | null }
  plots: PineScriptPlot[]
  visuals: PineScriptVisual[]
}

export type PineScriptRunResult =
  | PineScriptRunSuccess
  | { ok: false, error: PineScriptDiagnostic }

/** Request envelope understood by the P5 worker entry. */
export interface PineScriptWorkerRequest {
  kind: 'run'
  id: string
  source: string
  bars: PineScriptBar[]
}

/** Response envelope produced by the P5 worker entry. */
export type PineScriptWorkerResponse =
  | { kind: 'result', id: string, result: PineScriptRunResult }
  | { kind: 'error', id: string, error: PineScriptDiagnostic }

function finiteOrNull (value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * Converts Core's bar list to the wire shape.
 *
 * Core hands numbers for every field, but a realtime feed or a replay can leave
 * a gap; a missing value becomes `null` so the interpreter sees `na` instead of
 * a hole in the array.
 */
export function toPineScriptBars (dataList: readonly KLineData[]): PineScriptBar[] {
  const bars: PineScriptBar[] = new Array(dataList.length)
  for (let index = 0; index < dataList.length; index++) {
    const bar = dataList[index]
    bars[index] = {
      timestamp: typeof bar?.timestamp === 'number' && Number.isFinite(bar.timestamp) ? bar.timestamp : 0,
      open: finiteOrNull(bar?.open),
      high: finiteOrNull(bar?.high),
      low: finiteOrNull(bar?.low),
      close: finiteOrNull(bar?.close),
      volume: finiteOrNull(bar?.volume)
    }
  }
  return bars
}
