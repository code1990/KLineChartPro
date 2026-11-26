import type { KLineData } from 'klinecharts'

import type { SymbolInfo } from './types'

export interface ComparisonSeriesOptions {
  color?: string
}

export interface ComparisonSeries {
  symbol: SymbolInfo
  color: string
  visible: boolean
}

export const MAX_COMPARISON_SERIES = 5

export interface ComparisonValue {
  value?: number
}

export function createComparisonSeries (value: unknown): ComparisonSeries | null {
  if (typeof value !== 'object' || value === null) return null
  const series = value as Partial<ComparisonSeries>
  if (typeof series.symbol !== 'object' || series.symbol === null || typeof series.symbol.ticker !== 'string' || series.symbol.ticker.length === 0 || typeof series.color !== 'string' || typeof series.visible !== 'boolean') return null
  return { symbol: { ...series.symbol }, color: series.color, visible: series.visible }
}

export function createComparisonValues (primary: KLineData[], comparison: KLineData[]): ComparisonValue[] | null {
  const comparisonByTimestamp = new Map(comparison.map(data => [data.timestamp, data.close]))
  const base = primary.find(data => {
    const close = comparisonByTimestamp.get(data.timestamp)
    return Number.isFinite(data.close) && Number.isFinite(close) && close !== 0
  })
  if (base === undefined) {
    return null
  }
  const baseClose = comparisonByTimestamp.get(base.timestamp)!
  return primary.map(data => {
    const close = comparisonByTimestamp.get(data.timestamp)
    return typeof close === 'number' && Number.isFinite(close) ? { value: close * base.close / baseClose } : {}
  })
}
