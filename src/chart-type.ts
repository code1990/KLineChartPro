export type ChartType = 'candlestick' | 'bar' | 'area' | 'line' | 'line_with_markers' | 'step_line' | 'baseline' | 'column'

const CORE_CHART_TYPES: Record<ChartType, string> = {
  candlestick: 'candle_solid',
  bar: 'ohlc',
  area: 'area',
  line: 'line',
  line_with_markers: 'line_with_markers',
  step_line: 'step_line',
  baseline: 'baseline',
  column: 'column'
}

export function toCoreChartType (type: ChartType): string {
  return CORE_CHART_TYPES[type]
}

export function fromCoreChartType (type: unknown): ChartType {
  if (type === 'ohlc') return 'bar'
  if (type === 'area' || type === 'line' || type === 'line_with_markers' || type === 'step_line' || type === 'baseline' || type === 'column') return type
  return 'candlestick'
}
