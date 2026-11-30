import { describe, expect, it } from 'vitest'
import { ChartSyncGroup } from './chart-sync-group'
import type { VisibleTimeRange } from './time-navigation'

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

interface FakeChart {
  onSymbolChange: () => () => void
  onPeriodChange: () => () => void
  onVisibleTimeRangeChange: (callback: (range: VisibleTimeRange) => void) => () => void
  onCrosshairChange: () => () => void
  onDrawingObjectsChange: () => () => void
  setSymbol: () => void
  setPeriod: () => void
  setVisibleTimeRange: (range: VisibleTimeRange) => boolean
  goToDate: () => boolean
  setCrosshair: () => boolean
  replaceDrawingObjects: () => boolean
}

interface FakeChartHandle {
  chart: FakeChart
  /** Emit a range the way the real chart does when its own viewport changes. */
  emitRange: (range: VisibleTimeRange) => void
  applied: VisibleTimeRange[]
  accept: (value: boolean) => void
}

/** A chart stub whose range acceptance is controlled by the test. */
const createFakeChart = (): FakeChartHandle => {
  const rangeListeners: Array<(range: VisibleTimeRange) => void> = []
  const applied: VisibleTimeRange[] = []
  let accepts = true
  const chart: FakeChart = {
    onSymbolChange: () => () => {},
    onPeriodChange: () => () => {},
    onVisibleTimeRangeChange: (callback) => { rangeListeners.push(callback); return () => {} },
    onCrosshairChange: () => () => {},
    onDrawingObjectsChange: () => () => {},
    setSymbol: () => {},
    setPeriod: () => {},
    setVisibleTimeRange: (range) => {
      applied.push(range)
      // A real chart emits its own range event for an accepted range, which is
      // exactly what makes the pending retry re-entrant.
      if (accepts) rangeListeners.forEach(listener => listener(range))
      return accepts
    },
    goToDate: () => false,
    setCrosshair: () => false,
    replaceDrawingObjects: () => false
  }
  return { chart, emitRange: range => rangeListeners.forEach(listener => listener(range)), applied, accept: value => { accepts = value } }
}

const range = (from: number, to: number): VisibleTimeRange => ({ from, to })

describe('range synchronization with asynchronous target data', () => {
  it('retries a rejected range once the target reports its own range, and applies only once', () => {
    const source = createFakeChart()
    const target = createFakeChart()
    target.accept(false)
    const group = new ChartSyncGroup()
    group.add(source.chart as never)
    group.add(target.chart as never)

    source.emitRange(range(1, 2))
    expect(target.applied).toEqual([range(1, 2)])
    expect(target.applied.filter(item => item.from === 1)).toHaveLength(1)

    // Data arrives: the target now accepts, so the pending range is applied.
    target.accept(true)
    target.emitRange(range(10, 20))
    expect(target.applied.at(-1)).toEqual(range(1, 2))

    // The accepted range makes the target emit its own event again; it must not
    // be re-applied forever now that nothing is pending.
    const count = target.applied.length
    target.emitRange(range(1, 2))
    expect(target.applied).toHaveLength(count)
    group.destroy()
  })

  it('keeps only the latest source range while the target is still loading', () => {
    const source = createFakeChart()
    const target = createFakeChart()
    target.accept(false)
    const group = new ChartSyncGroup()
    group.add(source.chart as never)
    group.add(target.chart as never)

    source.emitRange(range(1, 2))
    source.emitRange(range(3, 4))
    source.emitRange(range(5, 6))
    target.accept(true)
    target.emitRange(range(5, 6))
    expect(target.applied.at(-1)).toEqual(range(5, 6))
    group.destroy()
  })

  it('never forwards a target range to the source or to sibling targets', () => {
    const source = createFakeChart()
    const sibling = createFakeChart()
    const target = createFakeChart()
    const group = new ChartSyncGroup()
    group.add(source.chart as never)
    group.add(sibling.chart as never)
    group.add(target.chart as never)

    const sourceCount = source.applied.length
    const siblingCount = sibling.applied.length
    // A user zoom on the target, with no pending range waiting for it.
    target.emitRange(range(7, 8))
    expect(target.applied).toHaveLength(0)
    expect(source.applied).toHaveLength(sourceCount)
    expect(sibling.applied).toHaveLength(siblingCount)
    group.destroy()
  })

  it('does not let a permanently rejecting target affect the others', () => {
    const source = createFakeChart()
    const stuck = createFakeChart()
    const healthy = createFakeChart()
    stuck.accept(false)
    const group = new ChartSyncGroup()
    group.add(source.chart as never)
    group.add(stuck.chart as never)
    group.add(healthy.chart as never)

    source.emitRange(range(1, 2))
    expect(healthy.applied).toEqual([range(1, 2)])
    stuck.emitRange(range(9, 9))
    expect(healthy.applied).toEqual([range(1, 2)])
    expect(source.applied).toHaveLength(0)
    group.destroy()
  })

  it('drops pending ranges when the target is removed or the group is destroyed', () => {
    const source = createFakeChart()
    const target = createFakeChart()
    target.accept(false)
    const group = new ChartSyncGroup()
    group.add(source.chart as never)
    group.add(target.chart as never)

    source.emitRange(range(1, 2))
    group.remove(target.chart as never)
    target.accept(true)
    target.emitRange(range(1, 2))
    expect(target.applied).toEqual([range(1, 2)])

    // Re-adding must not resurrect the range that was pending before removal.
    const recreated = createFakeChart()
    group.add(recreated.chart as never)
    recreated.emitRange(range(3, 4))
    expect(recreated.applied).toHaveLength(0)
    group.destroy()
  })

  it('clears pending ranges produced by a removed source before the next source takes over', () => {
    const first = createFakeChart()
    const second = createFakeChart()
    const target = createFakeChart()
    target.accept(false)
    const group = new ChartSyncGroup()
    group.add(first.chart as never)
    group.add(second.chart as never)
    group.add(target.chart as never)

    first.emitRange(range(1, 2))
    group.remove(first.chart as never)
    target.accept(true)
    target.emitRange(range(2, 3))
    // The late range from the removed source must not be replayed.
    expect(target.applied).toEqual([range(1, 2)])

    second.emitRange(range(4, 5))
    expect(target.applied.at(-1)).toEqual(range(4, 5))
    group.destroy()
  })
})
