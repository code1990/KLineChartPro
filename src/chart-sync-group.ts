import type { ChartPro } from './types'

export class ChartSyncGroup {
  private readonly _charts = new Map<ChartPro, Array<() => void>>()
  private _rangeSource: ChartPro | null = null
  private _syncing = false
  private _crosshairEnabled = true
  private _drawingObjectsEnabled = true

  setCrosshairEnabled (enabled: boolean): void {
    this._crosshairEnabled = enabled
  }

  setDrawingObjectsEnabled (enabled: boolean): void {
    this._drawingObjectsEnabled = enabled
  }

  add (chart: ChartPro): void {
    if (this._charts.has(chart)) return
    this._rangeSource ??= chart
    const sync = (apply: (target: ChartPro) => void) => {
      if (this._syncing) return
      this._syncing = true
      try {
        this._charts.forEach((_unsubscribers, target) => { if (target !== chart) apply(target) })
      } finally {
        this._syncing = false
      }
    }
    this._charts.set(chart, [
      chart.onSymbolChange(symbol => sync(target => target.setSymbol(symbol))),
      chart.onPeriodChange(period => sync(target => target.setPeriod(period))),
      chart.onVisibleTimeRangeChange(range => {
        if (chart !== this._rangeSource) return
        sync(target => target.setVisibleTimeRange(range))
      }),
      chart.onCrosshairChange(crosshair => {
        if (this._crosshairEnabled && typeof crosshair.timestamp === 'number') sync(target => target.setCrosshair({ timestamp: crosshair.timestamp }))
      }),
      chart.onDrawingObjectsChange(overlays => {
        if (this._drawingObjectsEnabled) sync(target => target.replaceDrawingObjects(overlays))
      })
    ])
  }

  remove (chart: ChartPro): void {
    this._charts.get(chart)?.forEach(unsubscribe => unsubscribe())
    this._charts.delete(chart)
    if (this._rangeSource === chart) this._rangeSource = this._charts.keys().next().value ?? null
  }

  destroy (): void {
    this._charts.forEach(unsubscribers => unsubscribers.forEach(unsubscribe => unsubscribe()))
    this._charts.clear()
    this._rangeSource = null
  }
}
