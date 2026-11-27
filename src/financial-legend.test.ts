import { describe, expect, it } from 'vitest'

import { getComparisonLegendName, getComparisonTickerByLegendId, mergeComparisonLegendData, stripComparisonLegendData } from './financial-legend'
import type { ChartLegendOptionItem } from './types'

describe('financial legend Pro adaptation', () => {
  it('uses the comparison display name as the legend target', () => {
    expect(getComparisonLegendName({ ticker: 'ETH', shortName: 'Ethereum' })).toBe('Ethereum')
    expect(getComparisonLegendName({ ticker: 'ETH', name: 'Ether' })).toBe('Ether')
    expect(getComparisonLegendName({ ticker: 'ETH', shortName: '' })).toBe('ETH')
    expect(getComparisonLegendName({ ticker: 'ETH' })).toBe('ETH')
  })

  it('merges derived comparison items and preserves user items', () => {
    const data: ChartLegendOptionItem[] = [
      { type: 'indicator', id: 'ma', name: 'MA5', selected: true },
      { type: 'indicator', id: 'old-comparison' }
    ]
    expect(mergeComparisonLegendData(data, ['comparison-id'])).toEqual([
      { type: 'indicator', id: 'ma', name: 'MA5' },
      { type: 'indicator', id: 'old-comparison' },
      { type: 'indicator', id: 'comparison-id' }
    ])
  })

  it('keeps comparisons distinct when their display names collide', () => {
    expect(mergeComparisonLegendData([{ type: 'indicator', name: 'Ethereum' }], ['comparison-eth-usd', 'comparison-eth-eur'])).toEqual([
      { type: 'indicator', name: 'Ethereum' },
      { type: 'indicator', id: 'comparison-eth-usd' },
      { type: 'indicator', id: 'comparison-eth-eur' }
    ])
  })

  it('strips derived items and read-only selected before Workspace export', () => {
    const data: ChartLegendOptionItem[] = [
      { type: 'indicator', name: 'MA5', selected: true },
      { type: 'indicator', id: 'comparison-id', selected: false }
    ]
    expect(stripComparisonLegendData(data, ['comparison-id'])).toEqual([
      { type: 'indicator', name: 'MA5' }
    ])
  })

  it('resolves toggle payload ids back to comparison tickers', () => {
    const ids = new Map([['ETH', 'comparison-eth'], ['SOL', 'comparison-sol']])
    expect(getComparisonTickerByLegendId(ids, 'comparison-eth')).toBe('ETH')
    expect(getComparisonTickerByLegendId(ids, 'comparison-btc')).toBeNull()
  })
})
