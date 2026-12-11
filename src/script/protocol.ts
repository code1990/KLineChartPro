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

/**
 * One line that was still alive when the run ended.
 *
 * A snapshot, not a command: the script may have created, moved and deleted
 * lines while the bars ran, and only the survivors reach the page. There is no
 * id here — the interpreter's heap id is private to one run and would mean
 * nothing across two — so `index` is the entry's position in `visuals`.
 *
 * `x` is a `bar_index`, and a `bar_index` is an index into the bar array the
 * worker was given. Core hands that same array to an indicator's `calc`, so `x`
 * is also the chart's `dataIndex` and the two need no translation. That equality
 * is the whole reason this shape can be drawn with public overlay points.
 *
 * `y` is a price. Both endpoints are finite, and `x` is a safe integer, because
 * the interpreter refuses anything else before it builds a result.
 */
export interface PineScriptLineVisual {
  kind: 'line'
  /** Position in `visuals`; contiguous, so deleting a line renumbers the rest. */
  index: number
  /** First endpoint: bar index and price. */
  x1: number
  y1: number
  /** Second endpoint: bar index and price. */
  x2: number
  y2: number
}

/**
 * One rectangle that was still alive when the run ended.
 *
 * A snapshot like a line or a label, and the first visual that carries colour.
 * `left`/`right` are bar indices — the same integers `PineScriptLineVisual` uses,
 * so they are `dataIndex` values as written — and `top`/`bottom` are prices.
 * Neither edge is clamped: a rectangle the script drew partly off-screen is
 * described exactly as it was written, and the pane's own clipping decides what
 * is visible. Clamping here would make the page disagree with the run.
 *
 * The two colours are optional and each is a canonical `#rrggbbaa` string. An
 * absent field is not "transparent" — it is "the script did not ask", which the
 * template answers with the same neutral the other figures use. Because core
 * refuses `na`, there is no third state to interpret.
 */
export interface PineScriptBoxVisual {
  kind: 'box'
  /** Position in `visuals`; boxes come first, so this is a stable prefix. */
  index: number
  /** Bar index of the left edge, as written. */
  left: number
  /** Price of the top edge. */
  top: number
  /** Bar index of the right edge, as written. */
  right: number
  /** Price of the bottom edge. */
  bottom: number
  /** Present only when the source named `border_color`. */
  borderColor?: string
  /** Present only when the source named `bgcolor`. */
  bgColor?: string
}

export type PineScriptVisual =
  | PineScriptBoxVisual
  | PineScriptHlineVisual
  | PineScriptLabelVisual
  | PineScriptLineVisual
  | PineScriptShapeVisual

/**
 * One `plotshape` call: a marker on each bar that named a price.
 *
 * The only tag that is a series rather than a snapshot, because the reference's
 * `plotshape` is declared once and evaluated per bar — the same shape `plots`
 * has, in a different list. `values` is therefore exactly `barCount` long, and a
 * `null` slot is a bar with no marker (`na` in the source, or a marker an
 * `offset` pushed outside the bar range).
 *
 * `style` and `location` are not fields: this tag means "an xcross at an absolute
 * price", so a second figure would need a second tag. `size` is present only when
 * the source wrote a size other than `size.auto`, whose meaning is the same as
 * writing nothing — the consumer's fixed default.
 */
export interface PineScriptShapeVisual {
  kind: 'shape'
  /** Position in `visuals`; declarations come first, so this is a stable prefix. */
  index: number
  /** Title of the call, or `plotshape_<n>` when it had none. */
  title: string
  /** One of five sizes; absent when the source asked for the default. */
  size?: 'tiny' | 'small' | 'normal' | 'large' | 'huge'
  /** Absolute price per bar, or `null` where the bar draws nothing. */
  values: Array<number | null>
}

/**
 * One text anchor that was still alive when the run ended.
 *
 * The third tag, and the same snapshot rule as a line: created and deleted while
 * the bars ran, only the survivors reach the page, numbered by position with no
 * gap. There is no id, no style and no colour: this build fixes the appearance
 * in `visual.ts`, so a payload cannot ask for a look the consumer would ignore.
 */
export interface PineScriptLabelVisual {
  kind: 'label'
  /** Position in `visuals`; contiguous across all three kinds. */
  index: number
  /** Bar index the anchor sits on, so it is also the chart's `dataIndex`. */
  x: number
  /** Price the anchor sits at. Finite. */
  y: number
  /** What the script asked to show. Never empty. */
  text: string
}

export interface PineScriptDiagnostic {
  code: string
  message: string
  line: number
  column: number
}

/**
 * What the script declared about itself before the first bar.
 *
 * `title` is always present (`null` when the script gave none). The three below
 * are optional on the wire: Core omits a field the source never mentioned, so a
 * plain indicator serializes exactly as it did before these parameters existed.
 * Nothing on this page draws from them yet — they are carried because the run
 * result is the script's own description, and dropping half of it here would
 * make the host silently disagree with Core about what the script said.
 */
export interface PineScriptMetadata {
  title: string | null
  shortTitle?: string
  overlay?: boolean
  maxBarsBack?: number
}

/**
 * One titled `input.*` as Core describes it. The page does not render a form
 * from these yet, but it carries them unchanged: `defval` uses the same spelling
 * an override does (hex text for a color, a member name for an enum), and the UI
 * fields are present only when the source wrote them.
 */
export interface PineScriptInputDescriptor {
  title: string
  kind: 'int' | 'float' | 'bool' | 'string' | 'color' | 'enum'
  defval: string | number | boolean
  minval?: number
  step?: number
  group?: string
  tooltip?: string
  options?: string[]
}

/** The successful half of a run. */
export interface PineScriptRunSuccess {
  ok: true
  barCount: number
  metadata: PineScriptMetadata
  /** Present exactly when the script declared a titled input. */
  inputs?: PineScriptInputDescriptor[]
  plots: PineScriptPlot[]
  visuals: PineScriptVisual[]
}

export type PineScriptRunResult =
  | PineScriptRunSuccess
  | { ok: false, error: PineScriptDiagnostic }

/**
 * Request envelope understood by the P5 worker entry.
 *
 * `bars` is readonly so the two frozen probe arrays can be sent without copying
 * a chart's bars first; nothing on the wire mutates them.
 *
 * `marketDataBundle` and `dailyMarketData` are `unknown` on purpose. Their raw
 * shape is validated where the host enters (`./market-data`), and their meaning
 * is judged by the worker's own contract readers, which is why this mirror must
 * not restate either. They are omitted, never sent as `undefined`, when the
 * chart has no data: a structured clone of `undefined` would still create a key
 * whose value is not JSON.
 */
export interface PineScriptWorkerRequest {
  kind: 'run'
  id: string
  source: string
  languageProfile?: 5 | 6
  bars: readonly PineScriptBar[]
  marketDataBundle?: unknown
  dailyMarketData?: unknown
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
