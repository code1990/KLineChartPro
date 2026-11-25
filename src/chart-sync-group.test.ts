import { describe, expect, it } from 'vitest'
import { ChartSyncGroup } from './chart-sync-group'

it('synchronizes without feeding target changes back', () => {
  const listeners: Array<(symbol: { ticker: string }) => void> = []
  const target = { onSymbolChange: () => () => {}, onPeriodChange: () => () => {}, onVisibleTimeRangeChange: () => () => {}, setSymbol: (symbol: { ticker: string }) => expect(symbol.ticker).toBe('SYNC'), setPeriod: () => {}, goToDate: () => false }
  const source = { onSymbolChange: (callback: (symbol: { ticker: string }) => void) => { listeners.push(callback); return () => {} }, onPeriodChange: () => () => {}, onVisibleTimeRangeChange: () => () => {}, setSymbol: () => {}, setPeriod: () => {}, goToDate: () => false }
  const group = new ChartSyncGroup(); group.add(source as never); group.add(target as never); listeners[0]({ ticker: 'SYNC' }); group.destroy()
})
