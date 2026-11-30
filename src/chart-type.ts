import type { DeepPartial, Styles } from 'klinecharts'

export type ChartType = 'candlestick' | 'bar' | 'hlc_bars' | 'high_low' | 'hlc_area' | 'area' | 'line' | 'line_with_markers' | 'step_line' | 'baseline' | 'column' | 'hollow_candles'

/** The public name of a core candle type that has its own Pro chart type. */
export const HLC_BARS_CHART_TYPE = 'hlc_bars'
export const HLC_BARS_CORE_TYPE = 'hlc'
export const HIGH_LOW_CHART_TYPE = 'high_low'
export const HIGH_LOW_CORE_TYPE = 'high_low'
export const HLC_AREA_CHART_TYPE = 'hlc_area'
export const HLC_AREA_CORE_TYPE = 'hlc_area'

export type CoreCandleType = Styles['candle']['type']
export type CandleCompareRule = 'current_open' | 'previous_close'

/** Core style fields that make up the `hollow_candles` Pro preset. */
export const HOLLOW_CANDLES_PRESET_KEY = 'hollow_candles'
export const HOLLOW_CANDLES_CORE_TYPE: CoreCandleType = 'candle_up_stroke'
export const HOLLOW_CANDLES_COMPARE_RULE: CandleCompareRule = 'previous_close'
export const DEFAULT_CANDLE_COMPARE_RULE: CandleCompareRule = 'current_open'

const CORE_CHART_TYPES: Record<ChartType, CoreCandleType> = {
  candlestick: 'candle_solid',
  bar: 'ohlc',
  hlc_bars: HLC_BARS_CORE_TYPE,
  high_low: HIGH_LOW_CORE_TYPE,
  hlc_area: HLC_AREA_CORE_TYPE,
  area: 'area',
  line: 'line',
  line_with_markers: 'line_with_markers',
  step_line: 'step_line',
  baseline: 'baseline',
  column: 'column',
  hollow_candles: HOLLOW_CANDLES_CORE_TYPE
}

const CORE_CANDLE_TYPES = new Set<CoreCandleType>([
  'candle_solid', 'candle_stroke', 'candle_up_stroke', 'candle_down_stroke',
  'ohlc', 'hlc', 'high_low', 'hlc_area', 'area', 'line', 'line_with_markers', 'step_line', 'baseline', 'column'
])

export function toCoreChartType (type: ChartType): CoreCandleType {
  return CORE_CHART_TYPES[type]
}

/** Preserve every valid core type in Workspace; only unknown input is downgraded. */
export function normalizeCoreCandleType (type: unknown): CoreCandleType {
  return typeof type === 'string' && CORE_CANDLE_TYPES.has(type as CoreCandleType)
    ? type as CoreCandleType
    : 'candle_solid'
}

/** A complete, JSON-serializable core style patch for a public chart type. */
export interface CoreCandleStylePatch {
  candle: {
    type: CoreCandleType
    bar?: { compareRule: CandleCompareRule }
  }
}

/**
 * The complete core style patch that establishes a public chart type.
 * `hollow_candles` is a named preset of two core fields and must never be
 * written as a single field, otherwise it leaves a visual half-preset.
 */
export function toCoreStylePatch (type: ChartType): CoreCandleStylePatch {
  if (type === HOLLOW_CANDLES_PRESET_KEY) {
    return { candle: { type: HOLLOW_CANDLES_CORE_TYPE, bar: { compareRule: HOLLOW_CANDLES_COMPARE_RULE } } }
  }
  return { candle: { type: CORE_CHART_TYPES[type] } }
}

export function isHollowCandlesPresetKey (value: unknown): boolean {
  return value === HOLLOW_CANDLES_PRESET_KEY
}

export function fromCoreChartType (type: unknown): ChartType {
  if (type === 'ohlc') return 'bar'
  if (type === HLC_BARS_CORE_TYPE) return HLC_BARS_CHART_TYPE
  if (type === HIGH_LOW_CORE_TYPE) return HIGH_LOW_CHART_TYPE
  if (type === HLC_AREA_CORE_TYPE) return HLC_AREA_CHART_TYPE
  if (type === 'area' || type === 'line' || type === 'line_with_markers' || type === 'step_line' || type === 'baseline' || type === 'column') return type
  return 'candlestick'
}

/**
 * Resolve a Pro chart type from the *complete* core styles returned by
 * `chart.getStyles()`. `hollow_candles` is reported only when both the core
 * candle type and the comparison rule match; any half-preset, plain
 * `candle_up_stroke`, unknown value or non-object input falls back through
 * `fromCoreChartType()` instead of being misreported as the preset.
 */
export function resolveChartType (styles: unknown): ChartType {
  const candle = (styles as { candle?: unknown } | null | undefined)?.candle
  if (typeof candle !== 'object' || candle === null) return 'candlestick'
  const record = candle as { type?: unknown, bar?: unknown }
  const bar = record.bar
  const compareRule = typeof bar === 'object' && bar !== null ? (bar as { compareRule?: unknown }).compareRule : undefined
  if (record.type === HOLLOW_CANDLES_CORE_TYPE && compareRule === HOLLOW_CANDLES_COMPARE_RULE) return HOLLOW_CANDLES_PRESET_KEY
  return fromCoreChartType(record.type)
}

/**
 * Complete a patch that leaves the `hollow_candles` preset. Writing only
 * `candle.type` would keep `previous_close` on an ordinary candle type, which
 * is the half-preset this slice forbids, so the default compare rule is
 * restored in the same patch. A host-provided compareRule or a color callback
 * is never overwritten.
 */
export function completePresetExitPatch (
  currentType: ChartType,
  patch: DeepPartial<Styles>,
  defaultCompareRule: CandleCompareRule = DEFAULT_CANDLE_COMPARE_RULE
): DeepPartial<Styles> {
  if (currentType !== HOLLOW_CANDLES_PRESET_KEY) return patch
  const candle = patch.candle
  if (candle === undefined || candle.type === undefined || candle.type === HOLLOW_CANDLES_CORE_TYPE) return patch
  const bar = candle.bar
  if (typeof bar === 'function') return patch
  const record = (bar ?? {}) as { compareRule?: unknown }
  if (record.compareRule !== undefined) return patch
  return {
    ...patch,
    candle: { ...candle, bar: { ...record, compareRule: defaultCompareRule } }
  } as DeepPartial<Styles>
}
