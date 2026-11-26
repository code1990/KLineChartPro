import { describe, expect, it } from 'vitest'
import { ChartSyncGroup } from './chart-sync-group'

it('synchronizes without feeding target changes back', () => {
  const listeners: Array<(symbol: { ticker: string }) => void> = []
  const target = { onSymbolChange: () => () => {}, onPeriodChange: () => () => {}, onVisibleTimeRangeChange: () => () => {}, onCrosshairChange: () => () => {}, onDrawingObjectsChange: () => () => {}, setSymbol: (symbol: { ticker: string }) => expect(symbol.ticker).toBe('SYNC'), setPeriod: () => {}, setVisibleTimeRange: () => false, goToDate: () => false, setCrosshair: () => false, replaceDrawingObjects: () => false }
  const source = { onSymbolChange: (callback: (symbol: { ticker: string }) => void) => { listeners.push(callback); return () => {} }, onPeriodChange: () => () => {}, onVisibleTimeRangeChange: () => () => {}, onCrosshairChange: () => () => {}, onDrawingObjectsChange: () => () => {}, setSymbol: () => {}, setPeriod: () => {}, setVisibleTimeRange: () => false, goToDate: () => false, setCrosshair: () => false, replaceDrawingObjects: () => false }
  const group = new ChartSyncGroup(); group.add(source as never); group.add(target as never); listeners[0]({ ticker: 'SYNC' }); group.destroy()
})

describe('drawing and crosshair synchronization', () => {
  it('forwards each independently and does not feed changes back', () => {
    const crosshairListeners: Array<(crosshair: { timestamp?: number }) => void> = []
    const drawingListeners: Array<(overlays: Array<{ name: string }>) => void> = []
    const target = {
      onSymbolChange: () => () => {}, onPeriodChange: () => () => {}, onVisibleTimeRangeChange: () => () => {},
      onCrosshairChange: () => () => {}, onDrawingObjectsChange: () => () => {},
      setSymbol: () => {}, setPeriod: () => {}, setVisibleTimeRange: () => false, goToDate: () => false,
      setCrosshair: (crosshair: { timestamp?: number }) => expect(crosshair.timestamp).toBe(2),
      replaceDrawingObjects: (overlays: Array<{ name: string }>) => expect(overlays).toEqual([{ name: 'line' }])
    }
    const source = {
      onSymbolChange: () => () => {}, onPeriodChange: () => () => {}, onVisibleTimeRangeChange: () => () => {},
      onCrosshairChange: (callback: (crosshair: { timestamp?: number }) => void) => { crosshairListeners.push(callback); return () => {} },
      onDrawingObjectsChange: (callback: (overlays: Array<{ name: string }>) => void) => { drawingListeners.push(callback); return () => {} },
      setSymbol: () => {}, setPeriod: () => {}, setVisibleTimeRange: () => false, goToDate: () => false, setCrosshair: () => false, replaceDrawingObjects: () => false
    }
    const group = new ChartSyncGroup(); group.add(source as never); group.add(target as never)
    crosshairListeners[0]({ timestamp: 2 }); drawingListeners[0]([{ name: 'line' }])
    group.setCrosshairEnabled(false); group.setDrawingObjectsEnabled(false)
    crosshairListeners[0]({ timestamp: 2 }); drawingListeners[0]([{ name: 'line' }])
    group.destroy()
  })
})

it('synchronizes the range from the active source and switches after removal', () => {
  const listeners: Array<(range: { from: number, to: number }) => void> = []
  const applied: Array<{ from: number, to: number }> = []
  const chart = (listen = false) => ({
    onSymbolChange: () => () => {}, onPeriodChange: () => () => {},
    onVisibleTimeRangeChange: (callback: (range: { from: number, to: number }) => void) => { if (listen) listeners.push(callback); return () => {} },
    onCrosshairChange: () => () => {}, onDrawingObjectsChange: () => () => {},
    setSymbol: () => {}, setPeriod: () => {}, setVisibleTimeRange: (range: { from: number, to: number }) => { applied.push(range); return true },
    goToDate: () => false, setCrosshair: () => false, replaceDrawingObjects: () => false
  })
  const first = chart(true); const second = chart(true); const target = chart()
  const group = new ChartSyncGroup(); group.add(first as never); group.add(second as never); group.add(target as never)
  listeners[0]({ from: 1, to: 2 }); listeners[1]({ from: 3, to: 4 }); group.remove(first as never); listeners[1]({ from: 5, to: 6 })
  expect(applied).toEqual([{ from: 1, to: 2 }, { from: 1, to: 2 }, { from: 5, to: 6 }])
  group.destroy()
})
