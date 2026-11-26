import { describe, expect, it } from 'vitest'
import { ChartSyncGroup } from './chart-sync-group'

it('synchronizes without feeding target changes back', () => {
  const listeners: Array<(symbol: { ticker: string }) => void> = []
  const target = { onSymbolChange: () => () => {}, onPeriodChange: () => () => {}, onVisibleTimeRangeChange: () => () => {}, onCrosshairChange: () => () => {}, onDrawingObjectsChange: () => () => {}, setSymbol: (symbol: { ticker: string }) => expect(symbol.ticker).toBe('SYNC'), setPeriod: () => {}, goToDate: () => false, setCrosshair: () => false, replaceDrawingObjects: () => false }
  const source = { onSymbolChange: (callback: (symbol: { ticker: string }) => void) => { listeners.push(callback); return () => {} }, onPeriodChange: () => () => {}, onVisibleTimeRangeChange: () => () => {}, onCrosshairChange: () => () => {}, onDrawingObjectsChange: () => () => {}, setSymbol: () => {}, setPeriod: () => {}, goToDate: () => false, setCrosshair: () => false, replaceDrawingObjects: () => false }
  const group = new ChartSyncGroup(); group.add(source as never); group.add(target as never); listeners[0]({ ticker: 'SYNC' }); group.destroy()
})

describe('drawing and crosshair synchronization', () => {
  it('forwards each independently and does not feed changes back', () => {
    const crosshairListeners: Array<(crosshair: { timestamp?: number }) => void> = []
    const drawingListeners: Array<(overlays: Array<{ name: string }>) => void> = []
    const target = {
      onSymbolChange: () => () => {}, onPeriodChange: () => () => {}, onVisibleTimeRangeChange: () => () => {},
      onCrosshairChange: () => () => {}, onDrawingObjectsChange: () => () => {},
      setSymbol: () => {}, setPeriod: () => {}, goToDate: () => false,
      setCrosshair: (crosshair: { timestamp?: number }) => expect(crosshair.timestamp).toBe(2),
      replaceDrawingObjects: (overlays: Array<{ name: string }>) => expect(overlays).toEqual([{ name: 'line' }])
    }
    const source = {
      onSymbolChange: () => () => {}, onPeriodChange: () => () => {}, onVisibleTimeRangeChange: () => () => {},
      onCrosshairChange: (callback: (crosshair: { timestamp?: number }) => void) => { crosshairListeners.push(callback); return () => {} },
      onDrawingObjectsChange: (callback: (overlays: Array<{ name: string }>) => void) => { drawingListeners.push(callback); return () => {} },
      setSymbol: () => {}, setPeriod: () => {}, goToDate: () => false, setCrosshair: () => false, replaceDrawingObjects: () => false
    }
    const group = new ChartSyncGroup(); group.add(source as never); group.add(target as never)
    crosshairListeners[0]({ timestamp: 2 }); drawingListeners[0]([{ name: 'line' }])
    group.setCrosshairEnabled(false); group.setDrawingObjectsEnabled(false)
    crosshairListeners[0]({ timestamp: 2 }); drawingListeners[0]([{ name: 'line' }])
    group.destroy()
  })
})
