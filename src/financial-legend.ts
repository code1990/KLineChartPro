import type { ChartLegendOptionItem } from './types'
import type { SymbolInfo } from './types'

/**
 * Comparison indicators are created by Pro with the symbol display name as
 * their shortName, so the legend targets them by that name rather than by a
 * Core-private identifier.
 */
export function getComparisonLegendName (symbol: SymbolInfo): string {
  return symbol.shortName || symbol.name || symbol.ticker
}

function stripItem (item: ChartLegendOptionItem): ChartLegendOptionItem {
  return {
    type: item.type,
    ...(item.id === undefined ? {} : { id: item.id }),
    ...(item.name === undefined ? {} : { name: item.name })
  }
}

function isDerived (item: ChartLegendOptionItem, ids: Set<string>): boolean {
  return item.type === 'indicator' && typeof item.id === 'string' && ids.has(item.id)
}

/** Merge derived comparison items behind user-configured legend items. */
export function mergeComparisonLegendData (data: ChartLegendOptionItem[] | undefined, ids: string[]): ChartLegendOptionItem[] {
  const derivedIds = new Set(ids)
  const userItems = (data ?? []).filter(item => !isDerived(item, derivedIds)).map(stripItem)
  return [...userItems, ...ids.map(id => ({ type: 'indicator' as const, id }))]
}

/** Remove derived comparison items before saving the user option to Workspace. */
export function stripComparisonLegendData (data: ChartLegendOptionItem[] | undefined, ids: string[]): ChartLegendOptionItem[] {
  const derivedIds = new Set(ids)
  return (data ?? []).filter(item => !isDerived(item, derivedIds)).map(stripItem)
}

/** Resolve a unique Core indicator id back to its comparison ticker. */
export function getComparisonTickerByLegendId (ids: Map<string, string>, id: string): string | null {
  for (const [ticker, indicatorId] of ids) {
    if (indicatorId === id) return ticker
  }
  return null
}
