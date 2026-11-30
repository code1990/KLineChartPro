import type { ChartPro } from './types'
import type { VisibleTimeRange } from './time-navigation'

export class ChartSyncGroup {
  private readonly _charts = new Map<ChartPro, Array<() => void>>()
  /**
   * The last range a target could not accept yet. A target may legitimately
   * reject a range while its asynchronous data has not arrived, but the core
   * only accepts exact timestamps, so the attempt has to be repeated once the
   * target reports a new visible range instead of being dropped.
   */
  private readonly _pendingRanges = new Map<ChartPro, VisibleTimeRange>()
  /** Guards re-entrancy: applying a range makes the target emit its own range event. */
  private readonly _applyingRanges = new Set<ChartPro>()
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
        if (chart === this._rangeSource) {
          sync(target => { this._applyRange(target, range) })
          return
        }
        // A target that was waiting for data now reports its own range: this is
        // the convergence point for the latest source range, and nothing is
        // forwarded to the other charts.
        const pending = this._pendingRanges.get(chart)
        if (pending !== undefined) this._applyRange(chart, pending)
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
    this._pendingRanges.delete(chart)
    if (this._rangeSource === chart) {
      // Ranges produced by the removed source must not be replayed on later
      // data events; the next source only publishes its own ranges.
      this._pendingRanges.clear()
      this._rangeSource = this._charts.keys().next().value ?? null
    }
  }

  destroy (): void {
    this._charts.forEach(unsubscribers => unsubscribers.forEach(unsubscribe => unsubscribe()))
    this._charts.clear()
    this._pendingRanges.clear()
    this._rangeSource = null
  }

  private _applyRange (target: ChartPro, range: VisibleTimeRange): boolean {
    // Keep the latest range only: an older pending value is overwritten before
    // the retry, so "latest source range wins".
    this._pendingRanges.set(target, range)
    if (this._applyingRanges.has(target)) return false
    this._applyingRanges.add(target)
    let applied = false
    try {
      applied = target.setVisibleTimeRange(range)
    } finally {
      this._applyingRanges.delete(target)
    }
    if (applied) this._pendingRanges.delete(target)
    return applied
  }
}
