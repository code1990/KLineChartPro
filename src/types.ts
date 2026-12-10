/**
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at

 * http://www.apache.org/licenses/LICENSE-2.0

 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type { Crosshair, KLineData, Styles, DeepPartial } from 'klinecharts'

import type { IndicatorTemplate } from './indicator-template'
import type { DrawingObject } from './drawing-object'
import type { Workspace, WorkspaceOverlay } from './workspace'
import type { ComparisonSeries, ComparisonSeriesOptions } from './comparison-series'
import type { DateRange, VisibleTimeRange } from './time-navigation'
import type { ChartType } from './chart-type'
import type { AxisPriceScale, PriceScaleOptions } from './price-scale'
import type { ChartEvent, ChartEventClickCallback } from './chart-event'
import type { AlertEvent, AlertRule, ReplayConfig, ReplayState } from './replay-alert'
import type { StructureEvent, StructureEventClickCallback } from './structure-event'
import type { MtfScanResult, MtfScanResultClickCallback } from './mtf-scan'
import type { PineScriptDeclaration } from './script/declaration'
import type { PineScriptMarketDataInput } from './script/market-data'
import type { PineScriptStatus } from './script/runtime'

export type ProCssVariables = Partial<Record<
  '--klinecharts-pro-primary-color' |
  '--klinecharts-pro-hover-background-color' |
  '--klinecharts-pro-background-color' |
  '--klinecharts-pro-popover-background-color' |
  '--klinecharts-pro-text-color' |
  '--klinecharts-pro-text-second-color' |
  '--klinecharts-pro-border-color' |
  '--klinecharts-pro-selected-color' |
  '--klinecharts-pro-font-family',
  string | null
>>

// shortcut: mirrors the supported core Option subset until core exposes standalone Option types.
export interface ChartTextStyle {
  color?: string
  fontStyle?: 'normal' | 'italic' | 'oblique'
  fontWeight?: 'normal' | 'bold' | 'bolder' | 'lighter' | number
  fontFamily?: string
  fontSize?: number
  lineHeight?: number
  align?: 'left' | 'center' | 'right'
  verticalAlign?: 'top' | 'middle' | 'bottom'
}

export interface ChartTitleOption {
  show?: boolean
  left?: number | string
  top?: number | string
  right?: number | string
  bottom?: number | string
  zlevel?: number
  z?: number
  text?: string
  subtext?: string
  textAlign?: 'left' | 'center' | 'right'
  textVerticalAlign?: 'top' | 'middle' | 'bottom'
  padding?: number | [number] | [number, number] | [number, number, number, number]
  itemGap?: number
  textStyle?: ChartTextStyle
  subtextStyle?: ChartTextStyle
}

export interface ChartDataZoomOption {
  from?: number
  to?: number
}

export interface ChartTooltipOption {
  show?: boolean
}

export interface ChartAxisPointerOption {
  show?: boolean
  horizontal?: boolean
  vertical?: boolean
}

export type ChartLegendTargetType = 'indicator' | 'overlay'

export interface ChartLegendOptionItem {
  type: ChartLegendTargetType
  id?: string
  name?: string
  selected?: boolean
}

export interface ChartLegendOption {
  show?: boolean
  left?: number | string
  top?: number | string
  right?: number | string
  bottom?: number | string
  zlevel?: number
  z?: number
  data?: ChartLegendOptionItem[]
}

// mirrors the core toolbox allow-list; no custom script or icon fields.
export type ChartToolboxFeatureName = 'saveAsImage' | 'restore' | 'zoomIn' | 'zoomOut' | 'clearOverlays'

export interface ChartToolboxFeatureItem {
  show?: boolean
  title?: string
}

export interface ChartToolboxOption {
  show?: boolean
  left?: number | string
  top?: number | string
  right?: number | string
  bottom?: number | string
  zlevel?: number
  z?: number
  orient?: 'horizontal' | 'vertical'
  itemGap?: number
  textStyle?: ChartTextStyle
  feature?: Partial<Record<ChartToolboxFeatureName, ChartToolboxFeatureItem>>
}

// serializable mirror of the core annotation projection; no styles, lock,
// zLevel, callbacks or statistic marker fields.
export type ChartAnnotationPoint = { timestamp: number, value: number } | { dataIndex: number, value: number }
export type ChartAnnotationItemType = 'priceLine' | 'horizontalSegment' | 'simpleTag' | 'simpleAnnotation'

export interface ChartAnnotationItem {
  type: ChartAnnotationItemType
  id?: string
  points: ChartAnnotationPoint[]
  text?: string
  visible?: boolean
  paneId?: string
}

export interface ChartAnnotationOption {
  show?: boolean
  group?: string
  data?: ChartAnnotationItem[]
}

export interface ChartOption {
  textStyle?: ChartTextStyle
  title?: ChartTitleOption
  legend?: ChartLegendOption
  toolbox?: ChartToolboxOption
  annotation?: ChartAnnotationOption
  dataZoom?: ChartDataZoomOption
  tooltip?: ChartTooltipOption
  axisPointer?: ChartAxisPointerOption
}

export interface SetChartOptionOptions {
  notMerge?: boolean
  replaceMerge?: Array<keyof ChartOption>
}

export interface SymbolInfo {
  ticker: string
  name?: string
  shortName?: string
  exchange?: string
  market?: string
  pricePrecision?: number
  volumePrecision?: number
  priceCurrency?: string
  type?: string
  logo?: string
}

export interface Period {
  multiplier: number
  timespan: string
  text: string
}

export type DatafeedSubscribeCallback = (data: KLineData) => void

export interface Datafeed {
  searchSymbols (search?: string): Promise<SymbolInfo[]>
  getHistoryKLineData (symbol: SymbolInfo, period: Period, from: number, to: number): Promise<KLineData[]>
  subscribe (symbol: SymbolInfo, period: Period, callback: DatafeedSubscribeCallback): void
  unsubscribe (symbol: SymbolInfo, period: Period): void
  getBarCloseTime? (symbol: SymbolInfo, period: Period): Promise<number | null>
}

export interface ChartProOptions {
  container: string | HTMLElement
  option?: ChartOption
  styles?: DeepPartial<Styles>
  chartType?: ChartType
  priceScale?: Partial<PriceScaleOptions>
  chartEvents?: ChartEvent[]
  cssVariables?: ProCssVariables
  watermark?: string | Node
  theme?: string
  locale?: string
  drawingBarVisible?: boolean
  symbol: SymbolInfo
  period: Period
  periods?: Period[]
  timezone?: string
  mainIndicators?: string[]
  subIndicators?: string[]
  datafeed: Datafeed
  /**
   * Host-declared BoS/ChoCH facts to draw as a read-only structure layer.
   * Validated as a whole: an invalid list is rejected (the constructor throws,
   * `setStructureEvents` returns `false`) instead of drawing the valid part.
   */
  structureEvents?: StructureEvent[]
  /**
   * Host-completed multi-timeframe scan rows to show in the read-only scanner.
   * Validated as a whole: an invalid list is rejected (the constructor throws,
   * `setMtfScanResults` returns `false`) instead of showing a partial scan.
   */
  mtfScanResults?: MtfScanResult[]
  /**
   * Pine v6 scripts to draw. Structurally validated as a whole: an
   * invalid list is rejected (the constructor throws, `setPineScripts`
   * returns `false`) instead of applying the valid part.
   */
  pineScripts?: PineScriptDeclaration[]
  /**
   * Chart-wide offline data for `request.security` in a Pine v6 script.
   *
   * Raw JSON, not `createMarketDataBundle()`/`readDailyBundle()` output: the
   * contract factories add derived fields (`timeframeMs`, `barCount`, `hash`, …)
   * that their own readers refuse on the way back in. Passing factory output is
   * rejected at construction with `E_MARKET_DATA_RAW`.
   *
   * One input per chart, because one chart has one primary symbol. It is not
   * persisted in the Workspace and not attached to any declaration: after an
   * import the host must supply it again, or a script that calls
   * `request.security` shows an `error` status instead of a silently empty line.
   */
  pineScriptMarketData?: PineScriptMarketDataInput
}

export interface ChartPro {
  destroy(): void
  setOption(option: ChartOption, options?: SetChartOptionOptions): boolean
  getOption(): ChartOption
  setTheme(theme: string): void
  getTheme(): string
  setStyles(styles: DeepPartial<Styles>): void
  getStyles(): Styles
  setCssVariables(variables: ProCssVariables): void
  getCssVariables(): ProCssVariables
  setLocale(locale: string): void
  getLocale(): string
  setTimezone(timezone: string): void
  getTimezone(): string
  setSymbol(symbol: SymbolInfo): void
  getSymbol(): SymbolInfo
  setPeriod(period: Period): void
  getPeriod(): Period
  exportIndicatorTemplates(): IndicatorTemplate[]
  applyIndicatorTemplate(template: IndicatorTemplate): boolean
  getDrawingObjects(): DrawingObject[]
  setSeriesStyle(target: { kind: 'indicator' | 'overlay', id?: string, name?: string }, style: unknown): boolean
  setDrawingObjectVisible(id: string, visible: boolean): boolean
  setDrawingObjectLocked(id: string, lock: boolean): boolean
  removeDrawingObject(id: string): boolean
  exportDrawingObjects(): WorkspaceOverlay[]
  replaceDrawingObjects(overlays: WorkspaceOverlay[]): boolean
  onDrawingObjectsChange(callback: (overlays: WorkspaceOverlay[]) => void): () => void
  setCrosshair(crosshair: Pick<Crosshair, 'timestamp'>): boolean
  onCrosshairChange(callback: (crosshair: Crosshair) => void): () => void
  exportWorkspace(): Workspace
  importWorkspace(workspace: unknown): boolean
  addComparison(symbol: SymbolInfo, options?: ComparisonSeriesOptions): Promise<boolean>
  getComparison(): ComparisonSeries | null
  getComparisons(): ComparisonSeries[]
  setComparisonVisible(tickerOrVisible: string | boolean, visible?: boolean): boolean
  removeComparison(ticker?: string): boolean
  getVisibleTimeRange(): VisibleTimeRange | null
  setVisibleTimeRange(range: VisibleTimeRange): boolean
  goToDate(timestamp: number): boolean
  setDateRange(range: DateRange): Promise<boolean>
  startReplay(config: ReplayConfig): Promise<boolean>
  playReplay(): boolean
  pauseReplay(): boolean
  seekReplay(timestamp: number): boolean
  stopReplay(): void
  getReplayState(): ReplayState
  setAlertRules(rules: AlertRule[]): void
  getAlertRules(): AlertRule[]
  onAlert(callback: (event: AlertEvent) => void): () => void
  getBarCountdown(): Promise<number | null>
  setChartType(type: ChartType): void
  getChartType(): ChartType
  setPriceScale(options: Partial<PriceScaleOptions>): void
  getPriceScale(): PriceScaleOptions
  getPriceScales(): AxisPriceScale[]
  setAxisPriceScale(target: Pick<AxisPriceScale, 'paneId' | 'axisId'>, options: Partial<PriceScaleOptions>): boolean
  setPineScripts(declarations: PineScriptDeclaration[]): boolean
  getPineScripts(): PineScriptDeclaration[]
  getPineScriptStatuses(): PineScriptStatus[]
  /**
   * Replaces the chart-wide `request.security` data, or clears it with
   * `undefined`.
   *
   * Returns `false` and changes nothing when the input is invalid. A valid input
   * re-applies the current scripts even when it equals the previous one, so a
   * host that rebuilt its bars can refresh without tracking identity itself.
   * Clearing makes a script that calls `request.security` fail loudly
   * (`E_REQUEST_CONTEXT`) rather than keep a line computed from data the host
   * no longer vouches for.
   */
  setPineScriptMarketData(input: PineScriptMarketDataInput | undefined): boolean
  setStructureEvents(events: StructureEvent[]): boolean
  getStructureEvents(): StructureEvent[]
  onStructureEventClick(callback: StructureEventClickCallback): () => void
  setMtfScanResults(results: MtfScanResult[]): boolean
  getMtfScanResults(): MtfScanResult[]
  onMtfScanResultClick(callback: MtfScanResultClickCallback): () => void
  setChartEvents(events: ChartEvent[]): void
  getChartEvents(): ChartEvent[]
  onChartEventClick(callback: ChartEventClickCallback): () => void
  onSymbolChange(callback: (symbol: SymbolInfo) => void): () => void
  onPeriodChange(callback: (period: Period) => void): () => void
  onVisibleTimeRangeChange(callback: (range: VisibleTimeRange) => void): () => void
}
