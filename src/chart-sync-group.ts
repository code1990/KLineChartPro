import type { ChartPro } from './types'

export class ChartSyncGroup {
  private readonly _charts = new Map<ChartPro, Array<() => void>>()
  private _rangeSource: ChartPro | null = null
  private _syncing = false

  add (chart: ChartPro): void {
    if (this._charts.has(chart)) return
    this._rangeSource ??= chart
    const sync = (apply: (target: ChartPro) => void) => {
      if (this._syncing) return
      this._syncing = true
      this._charts.forEach((_unsubscribers, target) => { if (target !== chart) apply(target) })
      this._syncing = false
    }
    this._charts.set(chart, [
      chart.onSymbolChange(symbol => sync(target => target.setSymbol(symbol))),
      chart.onPeriodChange(period => sync(target => target.setPeriod(period))),
      chart.onVisibleTimeRangeChange(range => {
        if (chart !== this._rangeSource) return
        sync(target => target.goToDate(range.from))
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
