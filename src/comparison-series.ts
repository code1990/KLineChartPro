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

export interface ComparisonValue {
  value?: number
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
