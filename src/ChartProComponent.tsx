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

import { createSignal, createEffect, onMount, Show, onCleanup, startTransition, Component } from 'solid-js'

import {
  init, dispose, utils, type Nullable, type Chart, type OverlayMode, type Styles, type DeepPartial,
  registerIndicator, type Crosshair, type DataLoader, type Indicator, type IndicatorTemplate as CoreIndicatorTemplate, type KLineData, type LegendToggleActionPayload, type OverlayCreate, type OverlayEvent
} from 'klinecharts'

import lodashSet from 'lodash/set'
import lodashClone from 'lodash/cloneDeep'

import { SelectDataSourceItem, Loading } from './component'

import {
  PeriodBar, DrawingBar, IndicatorModal, TimezoneModal, SettingModal,
  ScreenshotModal, IndicatorSettingModal, SymbolSearchModal, DrawingObjectModal, DrawingContextMenu, DateRangeModal, ReplayModal,
  PineScriptPanel, MtfScanner, StructureEventList
} from './widget'

import type { MtfScannerLayout } from './widget/mtf-scanner'

import { translateTimezone } from './widget/timezone-modal/data'

import { SymbolInfo, Period, ChartProOptions, ChartPro, ProCssVariables, type ChartOption, type SetChartOptionOptions } from './types'
import { createIndicatorTemplate, downgradeIndicatorStyles, isIndicatorTemplate, type IndicatorTemplate } from './indicator-template'
import { hasSeriesStyleEdit, normalizeSeriesStyle, pickValidSeriesStyle, readIndicatorStyleEdit, readOverlayStyleEdit, toIndicatorStylePatch, toOverlayStylePatch, type SeriesStyleEdit } from './series-style'
import { createDrawingObject, isDrawingObjectId, type DrawingObject } from './drawing-object'
import { mergeProCssVariables, PRO_CSS_VARIABLE_NAMES } from './pro-css-variables'
import { createWorkspaceOverlay, filterManagedWorkspaceOverlays, getManagedAnnotationGroups, isValidWorkspaceAnnotation, isWorkspace, type Workspace, type WorkspaceOverlay } from './workspace'
import { createComparisonSeries, createComparisonValues, MAX_COMPARISON_SERIES, type ComparisonSeries, type ComparisonSeriesOptions, type ComparisonValue } from './comparison-series'
import { getComparisonTickerByLegendId, mergeComparisonLegendData, stripComparisonLegendData } from './financial-legend'
import { createVisibleTimeRange, getBarCountdown, isDateRange, type DateRange, type VisibleTimeRange } from './time-navigation'
import { DEFAULT_CANDLE_COMPARE_RULE, completePresetExitPatch, normalizeCoreCandleType, resolveChartType, toCoreStylePatch, type ChartType } from './chart-type'
import { createAxisPriceScale, createPriceScale, type AxisPriceScale, type PriceScaleOptions } from './price-scale'
import { createChartEvents, type ChartEvent, type ChartEventClickCallback } from './chart-event'
import {
  createStructureEventOverlayStyles, createStructureEvents, getStructureEventLabel, readStructureEvent,
  registerStructureEventOverlay, STRUCTURE_EVENT_GROUP_ID, STRUCTURE_EVENT_OVERLAY_NAME,
  type StructureEvent, type StructureEventClickCallback
} from './structure-event'
import {
  createStructureEventFilter, getStructureEventListLayout, getStructureEventVisualState,
  type StructureEventFilter, type StructureEventFilterToggle
} from './structure-event-list'
import { createMtfScanResultSnapshot, createMtfScanResults, isMtfScannerCompact, type MtfScanResult, type MtfScanResultClickCallback } from './mtf-scan'
import { createAlertRules, createReplayConfig, createReplayData, getAlertEvents, getReplayCursor, type AlertEvent, type AlertRule, type ReplayConfig, type ReplayState } from './replay-alert'
import { migrateLegacyPineLikeScripts } from './script/declaration'
import type { PineScriptCompiled, PineScriptDeclaration } from './script/declaration'
import { readPineScriptMarketData, type PineScriptMarketDataInput } from './script/market-data'
import { createPineScriptRuntime, type PineScriptHandle, type PineScriptRuntime, type PineScriptStatus } from './script/runtime'
import { createPineScriptWorker } from './script/worker'
import type { PineScriptVisual } from './script/protocol'
import { createPineVisualOverlays, isPineVisualGroup, registerPineVisualOverlay, withoutPineVisuals } from './script/visual'

export interface ChartProComponentProps extends Required<Omit<ChartProOptions, 'container' | 'pineScriptMarketData'>> {
  /**
   * Optional so "no market data" stays a missing prop rather than a required
   * `undefined`: `Required<>` would otherwise turn every chart into one that
   * must say so explicitly. The value is already validated and frozen by the
   * constructor; nothing here re-reads the host's raw object.
   */
  pineScriptMarketData?: PineScriptMarketDataInput
  ref: (chart: Omit<ChartPro, 'destroy'>) => void
}

type CoreOptionApi = Pick<ChartPro, 'setOption' | 'getOption'> & {
  subscribeAction: (type: 'onLegendToggle' | 'onVisibleRangeChange', callback: (data?: unknown) => void) => void
  unsubscribeAction: (type: 'onLegendToggle' | 'onVisibleRangeChange', callback?: (data?: unknown) => void) => void
}

function createTooltipFeature (id: string, code: string, marginLeft: number, color: string) {
  return {
    id,
    position: 'middle' as const,
    marginLeft,
    marginTop: 7,
    marginRight: 0,
    marginBottom: 0,
    paddingLeft: 0,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    borderRadius: 0,
    type: 'icon_font' as const,
    content: { code, family: 'icomoon' },
    size: 14,
    color,
    activeColor: color,
    backgroundColor: 'transparent',
    activeBackgroundColor: 'rgba(22, 119, 255, 0.15)'
  }
}

export function isIndicatorTooltipFeatureEvent (data: unknown): data is { paneId: string, indicator: Indicator, feature: { id: string } } {
  if (typeof data !== 'object' || data === null) {
    return false
  }
  const event = data as { paneId?: unknown, indicator?: unknown, feature?: unknown }
  return typeof event.paneId === 'string' && typeof event.indicator === 'object' && event.indicator !== null &&
    typeof event.feature === 'object' && event.feature !== null && typeof (event.feature as { id?: unknown }).id === 'string'
}

/**
 * A `Datafeed` may keep calling the callback it was handed by `subscribe` after
 * `unsubscribe`, or deliver once more while the chart has already moved to
 * another symbol/period. The loader therefore binds every realtime callback to
 * a monotonic generation: only the newest generation forwards data (and alert
 * evaluation) to the chart, and `unsubscribeBar` / destroy invalidate it.
 * This is internal plumbing, not a public cancellation token.
 */
export interface LiveSubscriptionGate {
  begin: () => number
  invalidate: () => void
  accepts: (generation: number) => boolean
}

export function createLiveSubscriptionGate (): LiveSubscriptionGate {
  let generation = 0
  return {
    begin: () => ++generation,
    invalidate: () => { ++generation },
    accepts: (value: number) => value === generation && value > 0
  }
}

const ChartProComponent: Component<ChartProComponentProps> = props => {
  let widgetRef: HTMLDivElement | undefined = undefined
  let contentRef: HTMLDivElement | undefined = undefined
  let widget: Nullable<Chart> = null

  let priceUnitDom: HTMLElement

  const [theme, setTheme] = createSignal(props.theme)
  const [styles, setStyles] = createSignal(props.styles)
  const [chartType, setChartType] = createSignal<ChartType>(props.chartType)
  const [priceScale, setPriceScale] = createSignal<PriceScaleOptions>(createPriceScale(props.priceScale))
  // A workspace can request indexed before the async datafeed has loaded a
  // valid base bar. Keep those requests and retry once data arrives.
  const pendingIndexedScales = new Map<string, { target: Pick<AxisPriceScale, 'paneId' | 'axisId'>, options: Partial<PriceScaleOptions> }>()
  const [chartEvents, setChartEvents] = createSignal<ChartEvent[]>(createChartEvents(props.chartEvents))
  const [structureEvents, setStructureEventList] = createSignal<StructureEvent[]>([])
  const [mtfScanResults, setMtfScanResultList] = createSignal<MtfScanResult[]>([])
  const [cssVariables, setCssVariables] = createSignal<ProCssVariables>(mergeProCssVariables({}, props.cssVariables))
  const [locale, setLocale] = createSignal(props.locale)

  const [symbol, setSymbol] = createSignal(props.symbol)
  const [period, setPeriod] = createSignal(props.period)
  const symbolCallbacks = new Set<(symbol: SymbolInfo) => void>()
  const periodCallbacks = new Set<(period: Period) => void>()
  const visibleRangeCallbacks = new Set<(range: VisibleTimeRange) => void>()
  const crosshairCallbacks = new Set<(crosshair: Crosshair) => void>()
  const drawingObjectCallbacks = new Set<(overlays: WorkspaceOverlay[]) => void>()
  const [indicatorModalVisible, setIndicatorModalVisible] = createSignal(false)
  const [mainIndicators, setMainIndicators] = createSignal([...(props.mainIndicators!)])
  const [subIndicators, setSubIndicators] = createSignal({})

  const [timezoneModalVisible, setTimezoneModalVisible] = createSignal(false)
  const [timezone, setTimezone] = createSignal<SelectDataSourceItem>({ key: props.timezone, text: translateTimezone(props.timezone, props.locale) })

  const [settingModalVisible, setSettingModalVisible] = createSignal(false)
  const [widgetDefaultStyles, setWidgetDefaultStyles] = createSignal<Styles>()

  const [screenshotUrl, setScreenshotUrl] = createSignal('')

  const [drawingBarVisible, setDrawingBarVisible] = createSignal(props.drawingBarVisible)
  const [drawingObjectModalVisible, setDrawingObjectModalVisible] = createSignal(false)
  const [drawingObjects, setDrawingObjects] = createSignal<DrawingObject[]>([])
  const [drawingContextMenu, setDrawingContextMenu] = createSignal<{ object: DrawingObject, x: number, y: number } | null>(null)

  const [symbolSearchModalVisible, setSymbolSearchModalVisible] = createSignal(false)
  const [dateRangeModalVisible, setDateRangeModalVisible] = createSignal(false)
  const [replayModalVisible, setReplayModalVisible] = createSignal(false)

  const [loadingVisible, setLoadingVisible] = createSignal(false)

  // Restricted style edits keyed by runtime id. Only edited items are stored;
  // Core remains the source of truth and getIndicators()/getOverlays() read back.
  const indicatorStyleEdits = new Map<string, SeriesStyleEdit>()
  const overlayStyleEdits = new Map<string, SeriesStyleEdit>()

  // Core's public Overlay style contract is keyed by figure kind. Keep the
  // v1.4.1 editor to built-in drawings whose visible figure is a line.
  const lineStyleOverlayNames = new Set([
    'brush', 'fibonacciLine', 'horizontalRayLine', 'horizontalSegment',
    'horizontalStraightLine', 'parallelStraightLine', 'priceChannelLine',
    'priceLine', 'rayLine', 'segment', 'straightLine', 'verticalRayLine',
    'verticalSegment', 'verticalStraightLine'
  ])

  const comparisons = new Map<string, ComparisonSeries & { indicatorId: string, data: KLineData[], slot: number, name: string }>()
  let pendingComparisons: ComparisonSeries[] | null = null
  const comparisonLegendIds = new Map<string, string>()
  let syncingLegend = false
  const chartEventCallbacks = new Set<ChartEventClickCallback>()
  const chartEventGroupId = '__pro_chart_events'
  let requestedDateRange: DateRange | null = null
  let resolveDateRange: ((success: boolean) => void) | null = null
  const [replayState, setReplayState] = createSignal<ReplayState>({ status: 'idle', config: null, cursor: null })
  const [alertRules, setAlertRules] = createSignal<AlertRule[]>([])
  const alertCallbacks = new Set<(event: AlertEvent) => void>()
  const alertTriggered = new Set<string>()
  let previousAlertClose: number | null = null
  let replayData: KLineData[] | null = null
  let replayTimer: ReturnType<typeof setInterval> | null = null
  const structureEventCallbacks = new Set<StructureEventClickCallback>()
  const mtfScanCallbacks = new Set<MtfScanResultClickCallback>()
  // F4 keeps the list state private: a filter and one selected id, both
  // in-memory only. Nothing here is a public setter, a Workspace field or a
  // second copy of the facts.
  const [structureEventFilter, setStructureEventFilter] = createSignal<StructureEventFilter>(createStructureEventFilter())
  const [selectedStructureEventId, setSelectedStructureEventId] = createSignal<string | null>(null)
  const [structureEventListCollapsed, setStructureEventListCollapsed] = createSignal(false)
  // The list never floats over the chart: it takes a column, a block under the
  // chart, or a strip along that same axis, and the chart is resized to match.
  // `contentWidth` is measured on the chart container, so an embedded narrow
  // chart docks the panels even inside a wide window.
  const [contentWidth, setContentWidth] = createSignal(0)
  const structureEventListLayout = () => getStructureEventListLayout(contentWidth(), structureEventListCollapsed())
  // The scanner never floats over the chart: it takes a column, a block under
  // the chart, or only its header, and the chart is resized to match.
  const [mtfScannerCollapsed, setMtfScannerCollapsed] = createSignal(false)
  const mtfScannerLayout = (): MtfScannerLayout => mtfScannerCollapsed() ? 'strip' : (isMtfScannerCompact(contentWidth()) ? 'bottom' : 'side')
  // Event id to the overlay Core created for it: the only way to address one
  // layer style through the public `overrideOverlay` filter.
  let structureEventOverlayIds = new Map<string, string>()

  const [indicatorSettingModalParams, setIndicatorSettingModalParams] = createSignal({
    visible: false, indicatorName: '', paneId: '', calcParams: [] as Array<any>
  })

  const createIndicator = (indicatorName: string, isStack?: boolean, paneId?: string, yAxisId?: string): Nullable<string> => {
    return widget?.createIndicator({
      name: indicatorName,
      paneId,
      yAxisId,
      createTooltipDataSource: ({ indicator }) => ({
        name: indicator.shortName,
        calcParamsText: '',
        legends: [],
        features: [
          createTooltipFeature(indicator.visible ? 'invisible' : 'visible', indicator.visible ? '\ue901' : '\ue903', 8, theme() === 'dark' ? '#929AA5' : '#76808F'),
          createTooltipFeature('setting', '\ue902', 6, theme() === 'dark' ? '#929AA5' : '#76808F'),
          createTooltipFeature('close', '\ue900', 6, theme() === 'dark' ? '#929AA5' : '#76808F')
        ]
      })
    }, isStack) ?? null
  }

  /**
   * v1.8.3: host-declared Pine-like scripts.
   *
   * The runtime owns the worker, the request generations and the deadline; this
   * component owns only the indicator lifecycle and the Workspace field. Script
   * indicators are deliberately not user indicators: no Pro tooltip features,
   * no template export, no style edit, and they are re-created from the
   * declarations after an import instead of being read back from `indicators`.
   */
  const pineScriptRuntime: PineScriptRuntime = createPineScriptRuntime({
    createWorker: createPineScriptWorker,
    marketData: props.pineScriptMarketData ?? null,
    // The runtime discovers plot slots asynchronously (it needs the worker to
    // parse the source), so the indicator itself is created from this callback
    // rather than from `apply()`'s return value.
    onScriptReady: handle => { onScriptReady(handle) },
    // Visual outputs are not indicator figures, so they are drawn into a private
    // overlay layer instead. The runtime only reports them; the chart is here.
    onScriptVisuals: (handle, visuals) => { onScriptVisuals(handle, visuals) }
  })
  const pineScriptIndicators = new Map<string, string>()
  /**
   * Latest visual outputs per script, in source order.
   *
   * Kept next to the indicator map rather than inside it because a level is not
   * an indicator figure: the two are drawn by different layers and removed by
   * different calls.
   */
  const pineScriptVisuals = new Map<string, { token: string, visuals: PineScriptVisual[] }>()
  // Declaration snapshot for the read-only status panel. The runtime stays the
  // single source of truth; this signal only tells the panel that the list was
  // replaced (and therefore that polling has to re-arm).
  const [pineScriptDeclarations, setPineScriptDeclarations] = createSignal<PineScriptDeclaration[]>([])
  /**
   * The compiled list last handed to the runtime.
   *
   * Kept outside the runtime because re-applying is a component decision: the
   * runtime does not know when the chart wants new data to take effect, and a
   * second apply inside the runtime would probe twice per change.
   */
  let currentPineScripts: PineScriptCompiled[] = []

  const isPineScriptIndicator = (indicator: Indicator): boolean => [...pineScriptIndicators.values()].includes(indicator.id)

  const removePineScriptIndicators = (): void => {
    pineScriptIndicators.forEach(indicatorId => { widget?.removeIndicator({ id: indicatorId }) })
    pineScriptIndicators.clear()
    pineScriptVisuals.clear()
    removePineVisuals()
  }

  /**
   * Drops every visual of the script layer.
   *
   * The groups are private and per script, so the layer is found by prefix
   * rather than by remembering ids: a removed script, a superseded revision and
   * a chart rebuilt from a Workspace all have to leave nothing behind. Levels
   * and lines share a group, so one call clears both.
   */
  function removePineVisuals (): void {
    if (widget === null) return
    widget.getOverlays()
      .filter(overlay => isPineVisualGroup(overlay.groupId))
      .forEach(overlay => { widget?.removeOverlay({ id: overlay.id }) })
  }

  /**
   * Rebuilds the whole visual layer from the latest calculation of every script.
   *
   * Whole-layer replacement rather than a diff: a visual has no identity beyond
   * its position in one script's result, so an edit that reorders or removes one
   * is only correct if the previous layer is gone first. A `price: null` entry
   * draws nothing — it is a run with no bars, not a level at zero — and a line
   * the script deleted is simply absent from the new list.
   */
  function applyPineVisuals (): void {
    removePineVisuals()
    if (widget === null) return
    pineScriptVisuals.forEach((entry, id) => {
      // A late callback from a superseded revision must not add a line back.
      if (!pineScriptRuntime.getDeclarations().some(declaration => declaration.id === id)) return
      createPineVisualOverlays(entry.visuals, entry.token).forEach(overlay => {
        // The template is generic over its `extendData`, while the chart's
        // signature is the untyped one; the template is the only reader of it.
        widget?.createOverlay(overlay as unknown as OverlayCreate)
      })
    })
  }

  /**
   * The runtime's report of one script's visual outputs.
   *
   * Stored before it is drawn, so `getVisuals` and the chart agree even if a
   * later step throws. Nothing is drawn when the runtime has already dropped the
   * script: `onScriptReady` refuses a superseded revision for the same reason.
   */
  function onScriptVisuals (handle: PineScriptHandle, visuals: PineScriptVisual[]): void {
    if (!pineScriptRuntime.getDeclarations().some(declaration => declaration.id === handle.id)) return
    pineScriptVisuals.set(handle.id, { token: handle.token, visuals })
    applyPineVisuals()
  }

  /**
   * Creates the one Core indicator a script draws into. Called once per
   * successful revision, after the runtime has learned the plot slots.
   */
  function onScriptReady (handle: PineScriptHandle): void {
    // A late callback from a superseded revision must not add a line back after
    // the list was replaced: only the token of a live entry is accepted.
    if (!pineScriptRuntime.getDeclarations().some(declaration => declaration.id === handle.id)) return
    const indicatorId = widget?.createIndicator({
      name: handle.name,
      paneId: 'candle_pane',
      visible: handle.visible,
      extendData: handle.token
    }, true) ?? null
    if (indicatorId !== null) {
      pineScriptIndicators.set(handle.id, indicatorId)
    }
  }

  const applyPineScripts = (scripts: PineScriptCompiled[]): void => {
    // Remembered so a market-data change can re-apply the same list: the probe
    // and every later calculation read the runtime's data, so replacing it
    // without re-applying would leave the chart on the old bundle until the
    // next `setPineScripts`.
    currentPineScripts = scripts
    removePineScriptIndicators()
    // `apply` returns immediately; each script's indicator is created from
    // `onScriptReady` once its plot slots are known, which is why the caller
    // must not expect indicators to exist when this function returns.
    pineScriptRuntime.apply(scripts)
    setPineScriptDeclarations(pineScriptRuntime.getDeclarations())
  }

  /**
   * Replaces or clears the chart-wide `request.security` data.
   *
   * Invalid input is refused before anything is touched — the runtime keeps its
   * old data, the scripts keep their lines, and no worker is re-created. Valid
   * input is stored and, when scripts exist, re-applied: the same list, a fresh
   * probe, so the new bundle is what the next calculation is checked against.
   */
  const setPineScriptMarketData = (input: unknown): boolean => {
    if (input === undefined) {
      pineScriptRuntime.setMarketData(null)
      if (currentPineScripts.length > 0) applyPineScripts(currentPineScripts)
      return true
    }
    const read = readPineScriptMarketData(input)
    if (!read.ok) return false
    pineScriptRuntime.setMarketData(read.data)
    if (currentPineScripts.length > 0) applyPineScripts(currentPineScripts)
    return true
  }

  /**
   * Replaces the whole script list. Structural validation happens before any
   * mutation, so a rejected list leaves the chart, the workers and the previous
   * statuses intact. Syntax and semantics are reported per script as an `error`
   * status, because only the worker can parse them.
   */
  const setPineScripts = (declarations: unknown): boolean => {
    const compiled = pineScriptRuntime.compile(declarations)
    if (!compiled.ok) return false
    applyPineScripts(compiled.scripts)
    return true
  }

  const refreshDrawingObjects = (): DrawingObject[] => {
    // The structure layer is host data, not a user drawing: it must not appear
    // in the drawing manager or the drawing export.
    const objects = withoutPineVisuals(widget?.getOverlays() ?? [])
      .filter(overlay => overlay.groupId !== STRUCTURE_EVENT_GROUP_ID)
      .map(createDrawingObject)
    setDrawingObjects(objects)
    return objects
  }

  const getDrawingOverlays = (): WorkspaceOverlay[] => withoutPineVisuals(widget?.getOverlays() ?? [])
    .filter(overlay => overlay.groupId !== chartEventGroupId && overlay.groupId !== STRUCTURE_EVENT_GROUP_ID)
    .map(createWorkspaceOverlay)
    .filter((overlay): overlay is WorkspaceOverlay => overlay !== null) ?? []

  const emitDrawingObjectsChange = (): void => {
    const overlays = getDrawingOverlays()
    drawingObjectCallbacks.forEach(callback => callback(overlays))
  }

  const openDrawingContextMenu = (id: string, event: OverlayEvent<unknown>): void => {
    const overlay = widget?.getOverlays({ id })[0]
    const content = widgetRef?.closest('.klinecharts-pro-content')
    if (!overlay || !content || event.pageX === undefined || event.pageY === undefined) return
    event.preventDefault?.()
    const bounding = content.getBoundingClientRect()
    setDrawingContextMenu({
      object: createDrawingObject(overlay),
      x: event.pageX - bounding.left - window.scrollX,
      y: event.pageY - bounding.top - window.scrollY
    })
  }

  /**
   * Apply a restricted style edit through Core public override APIs, then read
   * the real indicator/overlay back. Unknown or invalid edits are rejected
   * before any override call. Only edited items are cached for Workspace save.
   */
  const setSeriesStyle = (target: { kind: 'indicator' | 'overlay', id?: string, name?: string }, value: unknown): boolean => {
    if (target === null || typeof target !== 'object' || (target.kind !== 'indicator' && target.kind !== 'overlay')) {
      return false
    }
    const hasId = typeof target.id === 'string' && isDrawingObjectId(target.id)
    const hasName = typeof target.name === 'string' && target.name.length > 0
    if ((!hasId && !hasName) || widget === null) {
      return false
    }
    const edit = normalizeSeriesStyle(value)
    if (edit === null) {
      return false
    }
    if (target.kind === 'indicator') {
      const matched = widget.getIndicators()
        .filter(indicator => !isComparisonIndicator(indicator))
        .filter(indicator => (hasId && indicator.id === target.id) || (hasName && (indicator.name === target.name || indicator.shortName === target.name)))
      if (matched.length !== 1 || matched[0].figures[0]?.type !== 'line') {
        return false
      }
      const indicator = matched[0]
      widget.overrideIndicator({ id: indicator.id, name: indicator.name, styles: toIndicatorStylePatch(edit, 'line'), ...(edit.visible === undefined ? {} : { visible: edit.visible }) })
      const current = widget.getIndicators({ id: indicator.id })[0]
      if (current === undefined || !hasSeriesStyleEdit(readIndicatorStyleEdit(current.styles, current.visible), edit)) {
        return false
      }
      indicatorStyleEdits.set(indicator.id, { ...edit, visible: current.visible })
      return true
    }
    const matched = widget.getOverlays().filter(overlay => (hasId && overlay.id === target.id) || (hasName && overlay.name === target.name))
    if (matched.length !== 1 || matched[0].currentStep !== -1 || !lineStyleOverlayNames.has(matched[0].name)) {
      return false
    }
    const overlay = matched[0]
    widget.overrideOverlay({ id: overlay.id, styles: toOverlayStylePatch(edit), ...(edit.visible === undefined ? {} : { visible: edit.visible }) })
    const current = widget.getOverlays({ id: overlay.id })[0]
    if (current === undefined || !hasSeriesStyleEdit(readOverlayStyleEdit(current.styles, current.visible), edit)) {
      return false
    }
    overlayStyleEdits.set(overlay.id, { ...edit, visible: current.visible })
    emitDrawingObjectsChange()
    return true
  }

  const seriesStyleTargets = (): Array<{ key: string, text: string, kind: 'indicator' | 'overlay', id: string }> => {
    const indicators = (widget?.getIndicators() ?? []).filter(indicator => !isComparisonIndicator(indicator) && !isPineScriptIndicator(indicator) && indicator.figures[0]?.type === 'line').map(indicator => ({
      key: `indicator:${indicator.id}`, text: indicator.shortName || indicator.name, kind: 'indicator' as const, id: indicator.id
    }))
    const overlays = (widget?.getOverlays() ?? []).filter(overlay => overlay.currentStep === -1 && lineStyleOverlayNames.has(overlay.name)).map(overlay => ({
      key: `overlay:${overlay.id}`, text: overlay.name, kind: 'overlay' as const, id: overlay.id
    }))
    return [...indicators, ...overlays]
  }

  const getSeriesStyleFor = (key: string): SeriesStyleEdit => {
    const separator = key.indexOf(':')
    const kind = key.slice(0, separator) as 'indicator' | 'overlay'
    const id = key.slice(separator + 1)
    const cached = kind === 'indicator' ? indicatorStyleEdits.get(id) : overlayStyleEdits.get(id)
    if (cached !== undefined) return cached
    if (kind === 'indicator') {
      const indicator = widget?.getIndicators({ id })[0]
      return indicator === undefined ? {} : readIndicatorStyleEdit(indicator.styles, indicator.visible)
    }
    const overlay = widget?.getOverlays({ id })[0]
    return overlay === undefined ? {} : readOverlayStyleEdit(overlay.styles, overlay.visible)
  }

  const changeSeriesStyle = (key: string, edit: SeriesStyleEdit): boolean => {
    const separator = key.indexOf(':')
    const kind = key.slice(0, separator) as 'indicator' | 'overlay'
    const id = key.slice(separator + 1)
    return setSeriesStyle({ kind, id }, edit)
  }

  const createDrawingOverlay = (overlay: OverlayCreate): void => {
    widget?.createOverlay({
      ...overlay,
      onRightClick: event => openDrawingContextMenu(event.overlay.id, event),
      onDrawEnd: emitDrawingObjectsChange,
      onPressedMoveEnd: emitDrawingObjectsChange,
      onRemoved: emitDrawingObjectsChange
    })
  }

  const updateDrawingObject = (id: string, update: { visible?: boolean, lock?: boolean }): boolean => {
    if (!isDrawingObjectId(id)) {
      return false
    }
    widget?.overrideOverlay({ id, ...update })
    const overlay = widget?.getOverlays({ id })[0]
    const updated = overlay !== undefined &&
      (update.visible === undefined || overlay.visible === update.visible) &&
      (update.lock === undefined || overlay.lock === update.lock)
    if (updated) emitDrawingObjectsChange()
    return updated
  }

  const applyCssVariables = (variables: ProCssVariables): void => {
    const container = widgetRef?.closest('.klinecharts-pro') as HTMLElement | null
    if (!container) {
      return
    }
    PRO_CSS_VARIABLE_NAMES.forEach(name => {
      const value = variables[name]
      if (value === null) {
        container.style.removeProperty(name)
      } else if (typeof value === 'string') {
        container.style.setProperty(name, value)
      }
    })
  }

  const updateCssVariables = (variables: ProCssVariables): void => {
    setCssVariables(current => mergeProCssVariables(current, variables))
    applyCssVariables(variables)
  }

  const removeDrawingObject = (id: string): boolean => {
    if (!isDrawingObjectId(id)) {
      return false
    }
    widget?.removeOverlay({ id })
    const removed = widget?.getOverlays({ id }).length === 0
    if (removed) emitDrawingObjectsChange()
    return removed
  }

  const replaceDrawingObjects = (overlays: WorkspaceOverlay[]): boolean => {
    if (!widget || !overlays.every(overlay => typeof overlay?.name === 'string' && Array.isArray(overlay.points))) return false
    withoutPineVisuals(widget.getOverlays()).filter(overlay => overlay.groupId !== chartEventGroupId && overlay.groupId !== STRUCTURE_EVENT_GROUP_ID).forEach(overlay => widget?.removeOverlay({ id: overlay.id }))
    overlays.forEach(createDrawingOverlay)
    const replaced = getDrawingOverlays().length === overlays.length
    refreshDrawingObjects()
    if (replaced) emitDrawingObjectsChange()
    return replaced
  }

  const setCrosshair = ({ timestamp }: Pick<Crosshair, 'timestamp'>): boolean => {
    if (!widget || typeof timestamp !== 'number') return false
    const coordinate = widget.convertToPixel({ timestamp }, { paneId: 'candle_pane' }) as { x?: number }
    if (typeof coordinate.x !== 'number') return false
    widget.executeAction('onCrosshairChange', { x: coordinate.x, paneId: 'candle_pane' })
    return true
  }

  const updateTheme = (value: string): void => {
    setTheme(value)
    widgetRef?.closest('.klinecharts-pro')?.setAttribute('data-theme', value)
  }

  const getComparisonTicker = (ticker?: string): string | null => ticker ?? comparisons.keys().next().value ?? null

  const removeComparison = (ticker?: string): boolean => {
    const comparisonTicker = getComparisonTicker(ticker)
    const comparison = comparisonTicker === null ? undefined : comparisons.get(comparisonTicker)
    if (comparison === undefined || !widget) return false
    const { symbol, indicatorId } = comparison
    widget.removeIndicator({ id: indicatorId })
    const removed = widget.getIndicators({ id: indicatorId }).length === 0
    if (removed) {
      props.datafeed.unsubscribe(symbol, period())
      comparisons.delete(comparison.symbol.ticker)
      syncComparisonLegend()
    }
    return removed
  }

  const getComparisons = (): ComparisonSeries[] => {
    const chart = widget
    if (chart) {
      comparisons.forEach(comparison => {
        const indicator = chart.getIndicators({ id: comparison.indicatorId })[0]
        if (indicator !== undefined && indicator.visible !== comparison.visible) {
          comparison.visible = indicator.visible
        }
      })
    }
    return [...comparisons.values()].map(comparison => ({ symbol: { ...comparison.symbol }, color: comparison.color, visible: comparison.visible }))
  }

  const getComparison = (): ComparisonSeries | null => getComparisons()[0] ?? null

  const setComparisonVisible = (tickerOrVisible: string | boolean, value?: boolean): boolean => {
    const comparisonTicker = typeof tickerOrVisible === 'string' ? tickerOrVisible : getComparisonTicker() ?? ''
    const visible = typeof tickerOrVisible === 'boolean' ? tickerOrVisible : value
    const comparison = comparisons.get(comparisonTicker)
    if (comparison === undefined || !widget || typeof visible !== 'boolean') return false
    widget.overrideIndicator({ id: comparison.indicatorId, name: comparison.name, visible })
    const indicator = widget.getIndicators({ id: comparison.indicatorId })[0]
    if (indicator?.visible !== visible) return false
    comparison.visible = visible
    return true
  }

  const syncComparisonLegend = (): void => {
    if (syncingLegend || !widget) return
    const optionApi = widget as unknown as CoreOptionApi
    const option = optionApi.getOption()
    const legend = option.legend ?? {}
    const ids = [...comparisons.values()].map(comparison => comparison.indicatorId)
    const stripped = stripComparisonLegendData(legend.data, [...comparisonLegendIds.values()])
    const nextData = mergeComparisonLegendData(stripped, ids)
    comparisonLegendIds.clear()
    comparisons.forEach(comparison => comparisonLegendIds.set(comparison.symbol.ticker, comparison.indicatorId))
    const previous = stripComparisonLegendData(legend.data, [])
    if (JSON.stringify(nextData) === JSON.stringify(previous)) return
    syncingLegend = true
    try {
      optionApi.setOption({ legend: { ...legend, data: nextData } })
    } finally {
      syncingLegend = false
    }
  }

  const handleLegendToggle = (data?: unknown): void => {
    const payload = data as LegendToggleActionPayload | undefined
    if (payload === undefined || payload.type !== 'indicator' || typeof payload.id !== 'string' || typeof payload.selected !== 'boolean') return
    const ticker = getComparisonTickerByLegendId(comparisonLegendIds, payload.id)
    if (ticker === null || !comparisons.has(ticker)) return
    setComparisonVisible(ticker, payload.selected)
  }

  const addComparison = async (comparisonSymbol: SymbolInfo, options: ComparisonSeriesOptions = {}): Promise<boolean> => {
    if (!widget || comparisons.size >= MAX_COMPARISON_SERIES || comparisonSymbol.ticker.length === 0 || comparisonSymbol.ticker === symbol().ticker || comparisons.has(comparisonSymbol.ticker)) return false
    const primary = widget.getDataList()
    if (primary.length === 0) return false
    let comparisonData: KLineData[]
    try {
      comparisonData = await props.datafeed.getHistoryKLineData(comparisonSymbol, period(), primary[0].timestamp, primary[primary.length - 1].timestamp)
    } catch (_) {
      return false
    }
    if (createComparisonValues(primary, comparisonData) === null) return false
    const color = options.color ?? '#2962ff'
    const slot = Array.from({ length: MAX_COMPARISON_SERIES }, (_, index) => index).find(index => ![...comparisons.values()].some(comparison => comparison.slot === index))
    if (slot === undefined) return false
    const name = `__pro_comparison_line_${slot}`
    const template: CoreIndicatorTemplate<ComparisonValue, unknown, KLineData[]> = {
      name, shortName: comparisonSymbol.shortName ?? comparisonSymbol.name ?? comparisonSymbol.ticker,
      series: 'price', precision: comparisonSymbol.pricePrecision ?? 2,
      figures: [{ key: 'value', title: `${comparisonSymbol.ticker}: `, type: 'line', styles: () => ({ color }) }],
      shouldUpdate: (previous, current) => ({ calc: previous.extendData !== current.extendData, draw: true }),
      calc: (data, indicator) => createComparisonValues(data, indicator.extendData) ?? data.map(() => ({}))
    }
    registerIndicator(template)
    const indicatorId = widget.createIndicator({ name: template.name, paneId: 'candle_pane', extendData: comparisonData }, true)
    if (indicatorId === null) return false
    const comparison = { symbol: { ...comparisonSymbol }, color, visible: true, indicatorId, data: comparisonData, slot, name }
    comparisons.set(comparisonSymbol.ticker, comparison)
    props.datafeed.subscribe(comparisonSymbol, period(), data => {
      if (comparisons.get(comparisonSymbol.ticker) !== comparison) return
      const index = comparison.data.findIndex(item => item.timestamp === data.timestamp)
      const nextData = [...comparison.data]
      if (index === -1) nextData.push(data)
      else nextData[index] = data
      nextData.sort((left, right) => left.timestamp - right.timestamp)
      comparison.data = nextData
      widget?.overrideIndicator({ id: comparison.indicatorId, name, extendData: nextData })
    })
    syncComparisonLegend()
    return true
  }

  const clearComparisons = (): void => { [...comparisons.keys()].forEach(ticker => { removeComparison(ticker) }) }

  const restoreComparisons = (): void => {
    const saved = pendingComparisons
    pendingComparisons = null
    saved?.forEach(comparison => {
      void addComparison(comparison.symbol, { color: comparison.color }).then(added => {
        if (added && !comparison.visible) setComparisonVisible(comparison.symbol.ticker, false)
      })
    })
  }

  const getVisibleTimeRange = (): VisibleTimeRange | null => widget === null ? null : createVisibleTimeRange(widget.getDataList(), widget.getVisibleRange())

  const setVisibleTimeRange = (range: VisibleTimeRange): boolean => {
    if (!widget || !Number.isFinite(range.from) || !Number.isFinite(range.to)) return false
    const data = widget.getDataList()
    const from = data.findIndex(item => item.timestamp === range.from)
    const to = data.findIndex(item => item.timestamp === range.to)
    return from >= 0 && to > from && widget.setVisibleRange({ from, to: to + 1 })
  }

  const updateSymbol = (value: SymbolInfo): void => { clearComparisons(); setSymbol(value); symbolCallbacks.forEach(callback => callback(value)) }
  const updatePeriod = (value: Period): void => { clearComparisons(); setPeriod(value); periodCallbacks.forEach(callback => callback(value)) }

  const goToDate = (timestamp: number): boolean => {
    if (!Number.isFinite(timestamp) || !widget || widget.getDataList().length === 0) return false
    widget.scrollToTimestamp(timestamp)
    return true
  }

  const clearReplayTimer = (): void => {
    if (replayTimer !== null) clearInterval(replayTimer)
    replayTimer = null
  }

  const evaluateAlerts = (data: KLineData): void => {
    const events = getAlertEvents(alertRules(), previousAlertClose, data, alertTriggered)
    if (Number.isFinite(data.close)) previousAlertClose = data.close
    events.forEach(event => alertCallbacks.forEach(callback => callback(event)))
  }

  const stopReplay = (): void => {
    clearReplayTimer()
    replayData = null
    previousAlertClose = null
    setReplayState({ status: 'idle', config: null, cursor: null })
    widget?.resetData()
  }

  const pauseReplay = (): boolean => {
    if (replayState().status !== 'playing') return false
    clearReplayTimer()
    setReplayState(state => ({ ...state, status: 'paused' }))
    return true
  }

  const advanceReplay = (): void => {
    if (replayData === null) return
    const state = replayState()
    const next = (state.cursor ?? 0) + 1
    if (next >= replayData.length) {
      clearReplayTimer()
      setReplayState(current => ({ ...current, status: 'ended' }))
      return
    }
    evaluateAlerts(replayData[next])
    setReplayState(current => ({ ...current, cursor: next }))
    widget?.resetData()
    if (next === replayData.length - 1) {
      clearReplayTimer()
      setReplayState(current => ({ ...current, status: 'ended' }))
    }
  }

  const playReplay = (): boolean => {
    const state = replayState()
    if (replayData === null || state.status !== 'paused' || state.config === null) return false
    setReplayState(current => ({ ...current, status: 'playing' }))
    replayTimer = setInterval(advanceReplay, Math.max(50, 1000 / (state.config.speed ?? 1)))
    return true
  }

  const seekReplay = (timestamp: number): boolean => {
    const state = replayState()
    if (!widget || replayData === null || state.config === null || !['paused', 'ended'].includes(state.status)) return false
    const cursor = getReplayCursor(replayData, timestamp)
    if (cursor === -1) return false
    clearReplayTimer()
    previousAlertClose = replayData[cursor]?.close ?? null
    setReplayState(current => ({ ...current, status: 'paused', cursor }))
    widget.resetData()
    return true
  }

  const startReplay = async (value: ReplayConfig): Promise<boolean> => {
    const config = createReplayConfig(value)
    if (config === null || !widget) return false
    clearReplayTimer()
    try {
      const data = createReplayData(await props.datafeed.getHistoryKLineData(symbol(), period(), config.from, config.to)).filter(item => item.timestamp >= config.from && item.timestamp <= config.to)
      if (data.length === 0) return false
      replayData = data
      const requestedCursor = config.cursor
      const foundCursor = requestedCursor === undefined ? 0 : getReplayCursor(data, requestedCursor)
      const cursor = foundCursor === -1 ? data.length - 1 : foundCursor
      previousAlertClose = data[cursor]?.close ?? null
      setReplayState({ status: 'paused', config: { ...config, cursor: data[cursor]!.timestamp }, cursor })
      widget.resetData()
      return true
    } catch (_) {
      setReplayState({ status: 'error', config, cursor: null })
      return false
    }
  }

  const setDateRange = (range: DateRange): Promise<boolean> => {
    if (!isDateRange(range) || !widget) return Promise.resolve(false)
    const data = widget.getDataList()
    if (data.length > 0 && data[0].timestamp <= range.from && data[data.length - 1].timestamp >= range.to) {
      widget.scrollToTimestamp(range.from)
      return Promise.resolve(true)
    }
    resolveDateRange?.(false)
    requestedDateRange = { ...range }
    return new Promise(resolve => {
      resolveDateRange = resolve
      widget?.resetData()
    })
  }

  const getCurrentBarCountdown = async (): Promise<number | null> => {
    try {
      const closeTime = await props.datafeed.getBarCloseTime?.(symbol(), period())
      return getBarCountdown(closeTime ?? null)
    } catch (_) {
      return null
    }
  }

  // The complete core styles are the single source of truth for the public
  // ChartType. A preset is only reported when both of its fields were really
  // accepted by core, so a half-preset or a direct setStyles() call can never
  // leave getChartType() claiming a state the chart does not show.
  const syncChartTypeFromCore = (): void => {
    if (widget === null) return
    const resolved = resolveChartType(widget.getStyles())
    if (resolved !== chartType()) setChartType(resolved)
  }

  // The core default (`current_open`) is a fixed contract value. Reading it
  // back from widgetDefaultStyles() is unsafe because that signal is refreshed
  // from the *current* styles and can already contain the preset's rule.
  const applyStylePatch = (patch: DeepPartial<Styles>): void => {
    widget?.setStyles(completePresetExitPatch(chartType(), patch, DEFAULT_CANDLE_COMPARE_RULE))
    syncChartTypeFromCore()
  }

  const updateChartType = (value: ChartType): void => {
    widget?.setStyles(completePresetExitPatch(chartType(), toCoreStylePatch(value), DEFAULT_CANDLE_COMPARE_RULE))
    syncChartTypeFromCore()
  }

  const updatePriceScale = (options: Partial<PriceScaleOptions>): void => {
    const next = createPriceScale({ ...priceScale(), ...options })
    const axis = widget?.getYAxes({ paneId: 'candle_pane' }).find(item => item.id === 'candle_pane_y_axis')
    const applied = axis
      ? updateAxisPriceScale({ paneId: axis.paneId, axisId: axis.id }, next)
      : widget?.overrideYAxis({ paneId: 'candle_pane', name: next.mode, reverse: next.inverted, scrollZoomEnabled: !next.locked }) === true
    // Keep the Pro state aligned with the axis core actually accepted. An
    // indexed mode without a valid visible base is rejected atomically.
    if (applied) setPriceScale(next)
  }

  const getPriceScales = (): AxisPriceScale[] => widget?.getYAxes({}).map(axis => ({
    paneId: axis.paneId,
    axisId: axis.id,
    ...createPriceScale({ mode: axis.name as PriceScaleOptions['mode'], inverted: axis.reverse, locked: !axis.scrollZoomEnabled })
  })) ?? []

  const axisScaleKey = (target: Pick<AxisPriceScale, 'paneId' | 'axisId'>): string => `${target.paneId}:${target.axisId}`

  const updateAxisPriceScale = (target: Pick<AxisPriceScale, 'paneId' | 'axisId'>, options: Partial<PriceScaleOptions>): boolean => {
    const axis = widget?.getYAxes(target)[0]
    if (!axis) return false
    const key = axisScaleKey(target)
    const next = createPriceScale({ mode: axis.name as PriceScaleOptions['mode'], inverted: axis.reverse, locked: !axis.scrollZoomEnabled, ...options })
    const applied = widget?.overrideYAxis({ paneId: target.paneId, id: target.axisId, name: next.mode, reverse: next.inverted, scrollZoomEnabled: !next.locked }) === true
    const updated = widget?.getYAxes(target)[0]
    const accepted = applied && updated?.name === next.mode && updated.reverse === next.inverted && updated.scrollZoomEnabled === !next.locked
    if (accepted) {
      pendingIndexedScales.delete(key)
      if (target.paneId === 'candle_pane' && target.axisId === 'candle_pane_y_axis') setPriceScale(next)
    } else if (next.mode === 'indexed') {
      // Keep the request alive until a valid visible base exists.
      pendingIndexedScales.set(key, { target, options: { ...options, mode: next.mode } })
    } else if (options.mode !== undefined) {
      // An explicit non-indexed change cancels any pending indexed retry.
      pendingIndexedScales.delete(key)
    }
    return accepted === true
  }

  const applyPendingIndexedScales = (): void => {
    for (const [key, pending] of pendingIndexedScales) {
      if (updateAxisPriceScale(pending.target, pending.options)) {
        pendingIndexedScales.delete(key)
      }
    }
  }

  let pendingRetryScheduled = false
  const handleVisibleRangeChange = () => {
    if (pendingRetryScheduled || pendingIndexedScales.size === 0) return
    pendingRetryScheduled = true
    setTimeout(() => {
      pendingRetryScheduled = false
      applyPendingIndexedScales()
    }, 0)
  }

  const updateChartEvents = (events: unknown): void => {
    const next = createChartEvents(events)
    setChartEvents(next)
    widget?.removeOverlay({ groupId: chartEventGroupId })
    next.forEach(event => {
      widget?.createOverlay({ name: 'eventMarker', groupId: chartEventGroupId, paneId: 'candle_pane', lock: true, points: [{ timestamp: event.timestamp }], extendData: { text: event.title, color: event.color }, onClick: () => { chartEventCallbacks.forEach(callback => callback(event)) } })
    })
  }

  /**
   * v1.9: host-declared BoS/ChoCH facts.
   *
   * One private overlay per event: a horizontal line from the broken swing
   * point to the break timestamp plus a fixed tag. The layer is always rebuilt
   * as a whole and is excluded from drawing-object and Workspace overlays, so
   * the same fact cannot be restored twice or edited as a user drawing.
   */
  const removeStructureEventOverlays = (): void => {
    widget?.removeOverlay({ groupId: STRUCTURE_EVENT_GROUP_ID })
    structureEventOverlayIds = new Map()
  }

  /**
   * Writes the temporary layer style of every fact: the selected one is drawn
   * a little heavier, the ones the filter hides fade out. Both are plain style
   * overrides on the private group, so nothing is deleted, recomputed or
   * rewritten, and passing `normal` restores the fixed projection exactly.
   */
  const applyStructureEventStyles = (): void => {
    const selection = selectedStructureEventId()
    const filter = structureEventFilter()
    structureEvents().forEach(event => {
      const overlayId = structureEventOverlayIds.get(event.id)
      if (overlayId === undefined) return
      widget?.overrideOverlay({
        id: overlayId,
        styles: createStructureEventOverlayStyles(event, getStructureEventVisualState(event, filter, selection))
      })
    })
  }

  const applyStructureEvents = (events: StructureEvent[]): void => {
    removeStructureEventOverlays()
    events.forEach(event => {
      const overlayId = widget?.createOverlay({
        name: STRUCTURE_EVENT_OVERLAY_NAME,
        groupId: STRUCTURE_EVENT_GROUP_ID,
        paneId: 'candle_pane',
        lock: true,
        points: [
          { timestamp: event.pivotTimestamp, value: event.level },
          { timestamp: event.timestamp, value: event.level }
        ],
        styles: createStructureEventOverlayStyles(event),
        extendData: { label: getStructureEventLabel(event), event: { ...event } },
        onClick: ({ overlay }) => {
          const clicked = readStructureEvent(overlay.extendData)
          if (clicked === null) return
          // Selection first, the host callback second: the list and the layer
          // agree before an application code path can run.
          setSelectedStructureEventId(clicked.id)
          applyStructureEventStyles()
          structureEventCallbacks.forEach(callback => callback(clicked))
        }
      })
      if (typeof overlayId === 'string') structureEventOverlayIds.set(event.id, overlayId)
    })
    // A selection only survives a replacement if the fact itself survived.
    const ids = new Set(events.map(event => event.id))
    const selection = selectedStructureEventId()
    if (selection !== null && !ids.has(selection)) setSelectedStructureEventId(null)
    setStructureEventList(events.map(event => ({ ...event })))
    applyStructureEventStyles()
  }

  /**
   * Replaces the whole structure layer. Validation runs before any mutation, so
   * a rejected list leaves the previous layer, the drawing objects and the
   * workspace state untouched.
   */
  const setStructureEvents = (value: unknown): boolean => {
    const compiled = createStructureEvents(value)
    if (!compiled.ok) return false
    applyStructureEvents(compiled.events)
    return true
  }

  /**
   * A filter chip only changes what is visible and how loud it is drawn. The
   * facts, their Workspace representation and the host callback payload are
   * untouched, so turning a chip back on restores the previous layer exactly.
   */
  const toggleStructureEventFilter = (toggle: StructureEventFilterToggle): void => {
    setStructureEventFilter(filter => {
      const values = filter[toggle.group] as string[]
      const next = values.includes(toggle.value) ? values.filter(item => item !== toggle.value) : [...values, toggle.value]
      return { ...filter, [toggle.group]: next }
    })
    applyStructureEventStyles()
  }

  /**
   * A row click selects the fact and asks the chart to look at it. `goToDate` is
   * the public navigation path: a timestamp that is not loaded simply cannot be
   * found, so the selection is kept and no error is raised.
   */
  const goToStructureEvent = (event: StructureEvent): void => {
    setSelectedStructureEventId(event.id)
    applyStructureEventStyles()
    goToDate(event.timestamp)
  }

  /**
   * v1.10: host-completed MTF scan rows.
   *
   * The scanner is a pure projection of this list plus a click callback: there
   * is nothing to schedule, fetch or infer. The list is replaced as a whole and
   * a rejected list keeps whatever the panel is already showing.
   */
  const setMtfScanResults = (value: unknown): boolean => {
    const compiled = createMtfScanResults(value)
    if (!compiled.ok) return false
    setMtfScanResultList(compiled.results)
    return true
  }

  const isComparisonIndicator = (indicator: Indicator): boolean => [...comparisons.values()].some(comparison => indicator.id === comparison.indicatorId)

  const exportWorkspace = (): Workspace => {
    const chartStyles = (widget?.getStyles() ?? {}) as Styles
    // The exported candle styles are the complete core styles, including
    // `candle.bar.compareRule`. The preset is recovered from those two fields
    // on import, so no dedicated workspace field is needed.
    const state = replayState()
    const replay = state.config === null ? undefined : { ...state.config, ...(state.cursor === null || replayData === null ? {} : { cursor: replayData[state.cursor]?.timestamp }) }
    const option = { ...((widget as unknown as CoreOptionApi | null)?.getOption() ?? {}) }
    if (option.legend?.data !== undefined) {
      option.legend = {
        ...option.legend,
        data: stripComparisonLegendData(option.legend.data, [...comparisonLegendIds.values()])
      }
    }
    const managedGroups = getManagedAnnotationGroups(option)
    const managed = new Set(managedGroups)
    const overlays = withoutPineVisuals(widget?.getOverlays() ?? [])
      .filter(overlay => overlay.groupId !== chartEventGroupId && overlay.groupId !== STRUCTURE_EVENT_GROUP_ID && !managed.has(overlay.groupId))
      .map(overlay => {
        const serialized = createWorkspaceOverlay(overlay)
        if (serialized === null) return null
        return serialized
      })
      .filter((overlay): overlay is WorkspaceOverlay => overlay !== null)
    const indicators = widget?.getIndicators().filter(indicator => !isComparisonIndicator(indicator) && !isPineScriptIndicator(indicator)).map(indicator => createIndicatorTemplate(indicator, indicatorStyleEdits.get(indicator.id))) ?? []
    // Source text is exported only as part of this field, and only when the host
    // declared scripts: a chart without scripts keeps an unchanged workspace.
    const pineScripts = pineScriptRuntime.getDeclarations()
    // The structure layer is saved as facts, not as overlays: the group is
    // excluded above so the same event cannot come back twice.
    const savedStructureEvents = structureEvents()
    return { version: 1, symbol: symbol(), period: period(), theme: theme(), locale: locale(), timezone: timezone().key, styles: { ...chartStyles, candle: { ...chartStyles.candle, type: normalizeCoreCandleType(chartStyles.candle.type) } }, cssVariables: { ...cssVariables() }, indicators, overlays, priceScale: { ...priceScale() }, priceScales: getPriceScales(), chartEvents: chartEvents().map(event => ({ ...event })), comparisons: getComparisons(), ...(Object.keys(option).length === 0 ? {} : { option }), ...(replay === undefined ? {} : { replay }), alerts: alertRules().map(rule => ({ ...rule })), ...(pineScripts.length === 0 ? {} : { pineScripts }), ...(savedStructureEvents.length === 0 ? {} : { structureEvents: savedStructureEvents.map(event => ({ ...event })) }) }
  }

  const importWorkspace = (workspace: unknown): boolean => {
    if (!isWorkspace(workspace) || !widget) return false
    // The script field is validated first: an invalid declaration must not
    // remove a single indicator or overlay, and must not stop a replay either.
    let importedScripts: PineScriptCompiled[] = []
    // v1.8.3 workspaces carry the old field name and the v1 language. It is
    // rewritten into Pine v6 here, once, so the export side only ever writes
    // `pineScripts`; a form with no equivalent keeps its source and surfaces as
    // an error status instead of disappearing.
    const legacyScripts = (workspace as { pineLikeScripts?: unknown }).pineLikeScripts
    const workspaceScripts = workspace.pineScripts ?? (legacyScripts === undefined ? undefined : migrateLegacyPineLikeScripts(legacyScripts).declarations)
    if (workspaceScripts !== undefined) {
      const compiled = pineScriptRuntime.compile(workspaceScripts)
      if (!compiled.ok) return false
      importedScripts = compiled.scripts
    }
    // Same rule for the structure layer: reject the whole import before any
    // indicator, overlay or replay state is touched.
    let importedStructureEvents: StructureEvent[] = []
    if (workspace.structureEvents !== undefined) {
      const compiled = createStructureEvents(workspace.structureEvents)
      if (!compiled.ok) return false
      importedStructureEvents = compiled.events
    }
    const rawOption = workspace.option ?? {}
    if (!isValidWorkspaceAnnotation(rawOption)) return false
    pendingComparisons = (workspace.comparisons ?? []).flatMap(value => {
      const comparison = createComparisonSeries(value)
      return comparison === null || comparison.symbol.ticker === workspace.symbol.ticker ? [] : [comparison]
    }).filter((comparison, index, values) => index === values.findIndex(item => item.symbol.ticker === comparison.symbol.ticker)).slice(0, MAX_COMPARISON_SERIES)
    clearComparisons(); stopReplay(); setAlertRules(createAlertRules(workspace.alerts)); const replay = createReplayConfig(workspace.replay); if (replay !== null) setReplayState({ status: 'paused', config: replay, cursor: null }); updateTheme(workspace.theme); setLocale(workspace.locale); setTimezone({ key: workspace.timezone, text: translateTimezone(workspace.timezone, workspace.locale) })
    // Apply the complete workspace styles unchanged (including a possibly
    // custom compareRule), only normalizing an unknown candle.type. The preset
    // is then recovered by reading the full core styles, never from a single
    // field or from a Pro-only state flag.
    const restoredStyles = { ...workspace.styles, candle: { ...workspace.styles.candle, type: normalizeCoreCandleType(workspace.styles.candle?.type) } }
    setStyles(restoredStyles); widget?.setStyles(restoredStyles); syncChartTypeFromCore(); updateChartEvents(workspace.chartEvents ?? []); updateCssVariables(workspace.cssVariables); updateSymbol(workspace.symbol); updatePeriod(workspace.period)
    const optionApi = widget as unknown as CoreOptionApi
    const workspaceOption = { ...rawOption }
    const annotationOption = workspaceOption.annotation
    delete workspaceOption.annotation
    const managedGroups = getManagedAnnotationGroups(rawOption)
    if (!optionApi.setOption(workspaceOption, { notMerge: true })) optionApi.setOption({}, { notMerge: true })
    widget.removeIndicator(); widget.removeOverlay()
    indicatorStyleEdits.clear()
    overlayStyleEdits.clear()
    workspace.indicators.forEach(template => {
      if (!isIndicatorTemplate(template)) return
      const indicatorId = createIndicator(template.name, true, template.paneId ?? (template.isMain ? 'candle_pane' : undefined), template.yAxisId)
      const indicator = indicatorId ? widget?.getIndicators({ id: indicatorId })[0] : undefined
      if (!indicator) return
      const edit = downgradeIndicatorStyles(template) ?? {}
      const supportsLineStyle = indicator.figures[0]?.type === 'line'
      widget?.overrideIndicator({
        id: indicator.id,
        name: indicator.name,
        calcParams: template.calcParams,
        visible: template.visible,
        ...(Object.keys(edit).length === 0 || !supportsLineStyle ? {} : { styles: toIndicatorStylePatch(edit, 'line') })
      })
      if (Object.keys(edit).length > 0 && supportsLineStyle) indicatorStyleEdits.set(indicator.id, edit)
    })
    const indicators = widget.getIndicators()
    setMainIndicators(indicators.filter(indicator => indicator.paneId === 'candle_pane').map(indicator => indicator.name))
    setSubIndicators(Object.fromEntries(indicators.filter(indicator => indicator.paneId !== 'candle_pane').map(indicator => [indicator.name, indicator.paneId])))
    updatePriceScale(workspace.priceScale ?? {})
    const mainScaleTarget = { paneId: 'candle_pane', axisId: 'candle_pane_y_axis' }
    if (workspace.priceScale?.mode === 'indexed' && getPriceScales().find(scale => scale.paneId === mainScaleTarget.paneId && scale.axisId === mainScaleTarget.axisId)?.mode !== 'indexed') {
      pendingIndexedScales.set(axisScaleKey(mainScaleTarget), { target: mainScaleTarget, options: workspace.priceScale })
    }
    workspace.priceScales?.forEach(scale => {
      const target = createAxisPriceScale(scale)
      if (!target) return
      if (!updateAxisPriceScale(target, target) && target.mode === 'indexed') {
        pendingIndexedScales.set(axisScaleKey(target), { target, options: target })
      }
    })
    const reservedAnnotationIds = new Set(annotationOption?.data?.flatMap(item => item.id === undefined ? [] : [item.id]) ?? [])
    filterManagedWorkspaceOverlays(workspace.overlays, managedGroups).forEach((overlay, index) => {
      if (typeof overlay?.name !== 'string' || !Array.isArray(overlay.points)) return
      let id = `__klinecharts_workspace_overlay_${index}`
      while (reservedAnnotationIds.has(id)) id += '_'
      createDrawingOverlay({ ...overlay, id })
      const restored = widget?.getOverlays({ id })[0]
      const edit = restored === undefined ? {} : pickValidSeriesStyle(readOverlayStyleEdit(restored.styles, restored.visible))
      if (Object.keys(edit).length > 0) overlayStyleEdits.set(id, edit)
    })
    if (annotationOption !== undefined) {
      if (!optionApi.setOption({ annotation: annotationOption })) return false
    }
    // `widget.removeIndicator()` above dropped the previous script lines, so the
    // imported declarations are applied last: the chart ends in the same state a
    // fresh `pineScripts` option would produce.
    applyPineScripts(importedScripts)
    // `widget.removeOverlay()` during the import already dropped the previous
    // structure layer, so the imported facts are applied last, in one pass.
    applyStructureEvents(importedStructureEvents)
    refreshDrawingObjects()
    return true
  }

  props.ref({
    setOption: (option: ChartOption, options?: SetChartOptionOptions): boolean => {
      const optionApi = widget as unknown as CoreOptionApi | null
      if (optionApi === null) return false
      const updated = optionApi.setOption(option, options)
      if (updated) syncComparisonLegend()
      return updated
    },
    getOption: (): ChartOption => (widget as unknown as CoreOptionApi | null)?.getOption() ?? {},
    setTheme: updateTheme,
    getTheme: () => theme(),
    // A direct host setStyles() call may change candle.type or the compare
    // rule, so the public ChartType must be re-resolved from the full styles.
    setStyles: (value: DeepPartial<Styles>) => {
      setStyles(value)
      widget?.setStyles(completePresetExitPatch(chartType(), value, DEFAULT_CANDLE_COMPARE_RULE))
      syncChartTypeFromCore()
    },
    getStyles: () => widget!.getStyles(),
    setCssVariables: updateCssVariables,
    getCssVariables: () => ({ ...cssVariables() }),
    setLocale,
    getLocale: () => locale(),
    setTimezone: (timezone: string) => { setTimezone({ key: timezone, text: translateTimezone(props.timezone, locale()) }) },
    getTimezone: () => timezone().key,
    setSymbol: updateSymbol,
    getSymbol: () => symbol(),
    setPeriod: updatePeriod,
    getPeriod: () => period(),
    exportIndicatorTemplates: (): IndicatorTemplate[] => widget?.getIndicators().filter(indicator => !isComparisonIndicator(indicator) && !isPineScriptIndicator(indicator)).map(indicator => createIndicatorTemplate(indicator, indicatorStyleEdits.get(indicator.id))) ?? [],
    applyIndicatorTemplate: (template: IndicatorTemplate): boolean => {
      if (!isIndicatorTemplate(template)) {
        return false
      }
      const indicator = widget?.getIndicators().find(item => item.name === template.name && (item.paneId === 'candle_pane') === template.isMain)
      if (indicator === undefined || indicator.figures[0]?.type !== 'line') return false
      const edit = downgradeIndicatorStyles(template)
      const applied = widget?.overrideIndicator({
        id: indicator.id,
        name: indicator.name,
        calcParams: template.calcParams,
        visible: template.visible,
        ...(edit === undefined ? {} : { styles: toIndicatorStylePatch(edit, 'line') })
      }) === true
      const current = widget?.getIndicators({ id: indicator.id })[0]
      if (!applied || current === undefined || (edit !== undefined && !hasSeriesStyleEdit(readIndicatorStyleEdit(current.styles, current.visible), edit))) return false
      if (edit !== undefined) indicatorStyleEdits.set(indicator.id, { ...edit, visible: current.visible })
      return true
    },
    getDrawingObjects: (): DrawingObject[] => refreshDrawingObjects(),
    setSeriesStyle,
    setDrawingObjectVisible: (id: string, visible: boolean): boolean => updateDrawingObject(id, { visible }),
    setDrawingObjectLocked: (id: string, lock: boolean): boolean => updateDrawingObject(id, { lock }),
    removeDrawingObject,
    exportDrawingObjects: getDrawingOverlays,
    replaceDrawingObjects,
    onDrawingObjectsChange: callback => {
      drawingObjectCallbacks.add(callback)
      return () => { drawingObjectCallbacks.delete(callback) }
    },
    setCrosshair,
    onCrosshairChange: callback => {
      crosshairCallbacks.add(callback)
      return () => { crosshairCallbacks.delete(callback) }
    },
    exportWorkspace,
    importWorkspace,
    addComparison,
    getComparison,
    getComparisons,
    setComparisonVisible,
    removeComparison,
    getVisibleTimeRange,
    setVisibleTimeRange,
    goToDate,
    setDateRange,
    startReplay,
    playReplay,
    pauseReplay,
    seekReplay,
    stopReplay,
    getReplayState: () => {
      const state = replayState()
      return { status: state.status, cursor: state.cursor, config: state.config === null ? null : { ...state.config } }
    },
    setAlertRules: rules => { alertTriggered.clear(); previousAlertClose = null; setAlertRules(createAlertRules(rules)) },
    getAlertRules: () => alertRules().map(rule => ({ ...rule })),
    onAlert: callback => { alertCallbacks.add(callback); return () => { alertCallbacks.delete(callback) } },
    getBarCountdown: getCurrentBarCountdown,
    setChartType: updateChartType,
    getChartType: () => chartType(),
    setPriceScale: updatePriceScale,
    getPriceScale: () => ({ ...priceScale() }),
    getPriceScales,
    setAxisPriceScale: updateAxisPriceScale,
    setPineScripts: (declarations: PineScriptDeclaration[]) => setPineScripts(declarations),
    getPineScripts: () => pineScriptRuntime.getDeclarations(),
    getPineScriptStatuses: (): PineScriptStatus[] => pineScriptRuntime.getStatuses(),
    setPineScriptMarketData: (input: PineScriptMarketDataInput | undefined) => setPineScriptMarketData(input),
    setStructureEvents,
    getStructureEvents: () => structureEvents().map(event => ({ ...event })),
    onStructureEventClick: callback => {
      structureEventCallbacks.add(callback)
      return () => { structureEventCallbacks.delete(callback) }
    },
    setMtfScanResults,
    getMtfScanResults: () => mtfScanResults().map(result => ({ ...result })),
    onMtfScanResultClick: callback => {
      mtfScanCallbacks.add(callback)
      return () => { mtfScanCallbacks.delete(callback) }
    },
    setChartEvents: updateChartEvents,
    getChartEvents: () => chartEvents().map(event => ({ ...event })),
    onChartEventClick: callback => {
      chartEventCallbacks.add(callback)
      return () => { chartEventCallbacks.delete(callback) }
    },
    onSymbolChange: callback => { symbolCallbacks.add(callback); return () => { symbolCallbacks.delete(callback) } },
    onPeriodChange: callback => { periodCallbacks.add(callback); return () => { periodCallbacks.delete(callback) } },
    onVisibleTimeRangeChange: callback => { visibleRangeCallbacks.add(callback); return () => { visibleRangeCallbacks.delete(callback) } }
  })

  const documentResize = () => {
    widget?.resize()
  }

  const adjustFromTo = (period: Period, toTimestamp: number, count: number): [number, number] => {
    let to = toTimestamp
    let from = to
    switch (period.timespan) {
      case 'minute': {
        to = to - (to % (60 * 1000))
        from = to - count * period.multiplier * 60 * 1000
        break
      }
      case 'hour': {
        to = to - (to % (60 * 60 * 1000))
        from = to - count * period.multiplier * 60 * 60 * 1000
        break
      }
      case 'day': {
        to = to - (to % (60 * 60 * 1000))
        from = to - count * period.multiplier * 24 * 60 * 60 * 1000
        break
      }
      case 'week': {
        const date = new Date(to)
        const week = date.getDay()
        const dif = week === 0 ? 6 : week - 1
        to = to - dif * 60 * 60 * 24
        const newDate = new Date(to)
        to = new Date(`${newDate.getFullYear()}-${newDate.getMonth() + 1}-${newDate.getDate()}`).getTime()
        from = count * period.multiplier * 7 * 24 * 60 * 60 * 1000
        break
      }
      case 'month': {
        const date = new Date(to)
        const year = date.getFullYear()
        const month = date.getMonth() + 1
        to = new Date(`${year}-${month}-01`).getTime()
        from = count * period.multiplier * 30 * 24 * 60 * 60 * 1000
        const fromDate = new Date(from)
        from = new Date(`${fromDate.getFullYear()}-${fromDate.getMonth() + 1}-01`).getTime()
        break
      }
      case 'year': {
        const date = new Date(to)
        const year = date.getFullYear()
        to = new Date(`${year}-01-01`).getTime()
        from = count * period.multiplier * 365 * 24 * 60 * 60 * 1000
        const fromDate = new Date(from)
        from = new Date(`${fromDate.getFullYear()}-01-01`).getTime()
        break
      }
    }
    return [from, to]
  }

  const toChartSymbol = (symbol: SymbolInfo) => ({
    ...symbol,
    pricePrecision: symbol.pricePrecision ?? 2,
    volumePrecision: symbol.volumePrecision ?? 0
  })

  const toChartPeriod = (period: Period) => ({
    type: period.timespan as 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year',
    span: period.multiplier
  })

  const toDatafeedPeriod = (period: { type: string, span: number }): Period => ({
    timespan: period.type,
    multiplier: period.span,
    text: ''
  })

  onMount(() => {
    applyCssVariables(cssVariables())
    window.addEventListener('resize', documentResize)
    // The template lives in Pro, so it is registered on the core module that
    // `init()` below uses, right before the first chart is created.
    registerStructureEventOverlay()
    registerPineVisualOverlay()
    widget = init(widgetRef!, {
      formatter: {
        formatDate: ({ dateTimeFormat, timestamp, type }) => {
          const p = period()
          switch (p.timespan) {
            case 'minute': {
              if (type === 'xAxis') {
                return utils.formatDate(dateTimeFormat, timestamp, 'HH:mm')
              }
              return utils.formatDate(dateTimeFormat, timestamp, 'YYYY-MM-DD HH:mm')
            }
            case 'hour': {
              if (type === 'xAxis') {
                return utils.formatDate(dateTimeFormat, timestamp, 'MM-DD HH:mm')
              }
              return utils.formatDate(dateTimeFormat, timestamp, 'YYYY-MM-DD HH:mm')
            }
            case 'day':
            case 'week': return utils.formatDate(dateTimeFormat, timestamp, 'YYYY-MM-DD')
            case 'month': {
              if (type === 'xAxis') {
                return utils.formatDate(dateTimeFormat, timestamp, 'YYYY-MM')
              }
              return utils.formatDate(dateTimeFormat, timestamp, 'YYYY-MM-DD')
            }
            case 'year': {
              if (type === 'xAxis') {
                return utils.formatDate(dateTimeFormat, timestamp, 'YYYY')
              }
              return utils.formatDate(dateTimeFormat, timestamp, 'YYYY-MM-DD')
            }
          }
          return utils.formatDate(dateTimeFormat, timestamp, 'YYYY-MM-DD HH:mm')
        }
      }
    })
    ;(widget as unknown as CoreOptionApi).subscribeAction('onLegendToggle', handleLegendToggle)
    ;(widget as unknown as CoreOptionApi).subscribeAction('onVisibleRangeChange', handleVisibleRangeChange)

    if (widget) {
      ;(widget as unknown as CoreOptionApi).setOption(props.option, { notMerge: true })
      updateChartType(chartType())
      updatePriceScale(priceScale())
      updateChartEvents(chartEvents())
      const watermarkContainer = widget.getDom('candle_pane', 'main')
      if (watermarkContainer) {
        let watermark = document.createElement('div')
        watermark.className = 'klinecharts-pro-watermark'
        if (utils.isString(props.watermark)) {
          const str = (props.watermark as string).replace(/(^\s*)|(\s*$)/g, '')
          watermark.innerHTML = str
        } else {
          watermark.appendChild(props.watermark as Node)
        }
        watermarkContainer.appendChild(watermark)
      }

      const priceUnitContainer = widget.getDom('candle_pane', 'yAxis')
      priceUnitDom = document.createElement('span')
      priceUnitDom.className = 'klinecharts-pro-price-unit'
      priceUnitContainer?.appendChild(priceUnitDom)

      let dataRequestId = 0
      let liveSubscribed = false
      const liveGate = createLiveSubscriptionGate()
      const dataLoader: DataLoader = {
        getBars: async ({ type, timestamp, symbol, period, callback }) => {
          const requestId = ++dataRequestId
          const dateRangeRequest = type === 'init' && requestedDateRange !== null
          const replayRequest = type === 'init' && replayData !== null
          if (type === 'init') {
            setLoadingVisible(true)
          }
          try {
            if (replayRequest && replayData !== null) {
              callback(replayData.slice(0, (replayState().cursor ?? 0) + 1), { forward: false, backward: false })
              return
            }
            let from: number
            let to: number
            if (type === 'init' && requestedDateRange !== null) {
              from = requestedDateRange.from
              to = requestedDateRange.to
            } else if (type === 'forward' && timestamp !== null) {
              const [previousTo] = adjustFromTo(toDatafeedPeriod(period), timestamp, 1)
              const [previousFrom] = adjustFromTo(toDatafeedPeriod(period), previousTo, 500)
              to = previousTo
              from = previousFrom
            } else {
              [from, to] = adjustFromTo(toDatafeedPeriod(period), new Date().getTime(), 500)
            }
            const data = await props.datafeed.getHistoryKLineData(symbol as unknown as SymbolInfo, toDatafeedPeriod(period), from, to)
            if (requestId === dataRequestId) {
              callback(data, { forward: !dateRangeRequest && type !== 'backward' && data.length > 0, backward: false })
              if (type === 'init' && pendingComparisons !== null) restoreComparisons()
              if (type === 'init' && requestedDateRange !== null) {
                const request = requestedDateRange
                requestedDateRange = null
                if (data.length > 0) widget?.scrollToTimestamp(request.from)
                resolveDateRange?.(data.length > 0)
                resolveDateRange = null
              }
            }
          } catch (_) {
            if (requestId === dataRequestId) {
              callback([], { forward: false, backward: false })
              if (type === 'init' && requestedDateRange !== null) {
                requestedDateRange = null
                resolveDateRange?.(false)
                resolveDateRange = null
              }
            }
          } finally {
            if (requestId === dataRequestId) {
              if (type === 'init') setLoadingVisible(false)
              // A narrow viewport may already cover the whole loaded range, so
              // onVisibleRangeChange never fires after the base bar arrives.
              applyPendingIndexedScales()
            }
          }
        },
        subscribeBar: ({ symbol, period, callback }) => {
          if (replayData === null) {
            liveSubscribed = true
            const generation = liveGate.begin()
            props.datafeed.subscribe(symbol as unknown as SymbolInfo, toDatafeedPeriod(period), data => {
              // Late or orphaned delivery: the subscription that was handed this
              // callback has been released, replaced or the chart destroyed.
              if (!liveGate.accepts(generation)) return
              evaluateAlerts(data)
              callback(data)
            })
          }
        },
        unsubscribeBar: ({ symbol, period }) => {
          ++dataRequestId
          liveGate.invalidate()
          if (liveSubscribed) {
            liveSubscribed = false
            props.datafeed.unsubscribe(symbol as unknown as SymbolInfo, toDatafeedPeriod(period))
          }
        }
      }
      widget.setDataLoader(dataLoader)
      widget.subscribeAction('onVisibleRangeChange', () => {
        const range = getVisibleTimeRange()
        if (range) visibleRangeCallbacks.forEach(callback => callback(range))
      })
      widget.subscribeAction('onCrosshairChange', data => {
        if (typeof data === 'object' && data !== null) {
          const crosshair = data as Crosshair
          const point = typeof crosshair.x === 'number'
            ? (widget?.convertFromPixel([{ x: crosshair.x }], { paneId: 'candle_pane' }) as Array<{ timestamp?: number }> | undefined)?.[0]
            : undefined
          const timestamp = crosshair.timestamp ?? point?.timestamp
          if (typeof timestamp === 'number') crosshairCallbacks.forEach(callback => callback({ ...crosshair, timestamp }))
        }
      })
    }

    mainIndicators().forEach(indicator => {
      createIndicator(indicator, true, 'candle_pane')
    })
    const subIndicatorMap = {}
    props.subIndicators!.forEach(indicator => {
      const paneId = createIndicator(indicator, true)
      if (paneId) {
        // @ts-expect-error
        subIndicatorMap[indicator] = paneId
      }
    })
    setSubIndicators(subIndicatorMap)
    if (props.pineScripts.length > 0) {
      // The list was already validated when the option object was built; a
      // rejected list cannot reach this point (the constructor throws first).
      setPineScripts(props.pineScripts)
    }
    if (props.structureEvents.length > 0) {
      // Same contract: the constructor validated the list, and the setter
      // validates again before touching the chart.
      setStructureEvents(props.structureEvents)
    }
    if (props.mtfScanResults.length > 0) {
      setMtfScanResults(props.mtfScanResults)
    }
    widget?.subscribeAction('onIndicatorTooltipFeatureClick', (data) => {
      if (isIndicatorTooltipFeatureEvent(data)) {
        const { paneId, indicator, feature } = data
        switch (feature.id) {
          case 'visible': {
            widget?.overrideIndicator({ id: indicator.id, name: indicator.name, visible: true })
            break
          }
          case 'invisible': {
            widget?.overrideIndicator({ id: indicator.id, name: indicator.name, visible: false })
            break
          }
          case 'setting': {
            setIndicatorSettingModalParams({
              visible: true, indicatorName: indicator.name, paneId, calcParams: indicator.calcParams
            })
            break
          }
          case 'close': {
            if (paneId === 'candle_pane') {
              const newMainIndicators = [...mainIndicators()]
              widget?.removeIndicator({ id: indicator.id })
              newMainIndicators.splice(newMainIndicators.indexOf(indicator.name), 1)
              setMainIndicators(newMainIndicators)
            } else {
              const newIndicators = { ...subIndicators() }
              widget?.removeIndicator({ id: indicator.id })
              // @ts-expect-error
              delete newIndicators[indicator.name]
              setSubIndicators(newIndicators)
            }
          }
        }
      }
    })

    // Both panels take real space from the chart instead of covering it, so the
    // chart has to re-measure when the container crosses their thresholds. The
    // width is measured on the container: an embedded narrow chart decides for
    // itself, regardless of the window size.
    if (typeof ResizeObserver !== 'undefined' && contentRef !== undefined) {
      const observer = new ResizeObserver(entries => {
        const width = entries.length === 0 ? 0 : entries[entries.length - 1].contentRect.width
        setContentWidth(width)
      })
      observer.observe(contentRef)
      onCleanup(() => { observer.disconnect() })
    }
  })

  onCleanup(() => {
    // Terminating the worker settles every pending calculation, so no Promise
    // outlives the chart and no late answer can reach a disposed indicator.
    pineScriptRuntime.dispose()
    clearReplayTimer()
    ;(widget as unknown as CoreOptionApi | null)?.unsubscribeAction('onLegendToggle', handleLegendToggle)
    ;(widget as unknown as CoreOptionApi | null)?.unsubscribeAction('onVisibleRangeChange', handleVisibleRangeChange)
    clearComparisons()
    window.removeEventListener('resize', documentResize)
    dispose(widgetRef!)
  })

  createEffect(() => {
    const s = symbol()
    if (s?.priceCurrency) {
      priceUnitDom.innerHTML = s?.priceCurrency.toLocaleUpperCase()
      priceUnitDom.style.display = 'flex'
    } else {
      priceUnitDom.style.display = 'none'
    }
    widget?.setSymbol(toChartSymbol(s))
  })

  // The panels change the chart box without a window resize: appearing,
  // collapsing or docking under the chart all change its size, so the canvas
  // is re-measured here instead of waiting for the next browser resize.
  let panelBoxKey = ''
  createEffect(() => {
    const key = `${mtfScanResults().length > 0}|${mtfScannerLayout()}|${structureEvents().length > 0}|${structureEventListLayout()}`
    if (key === panelBoxKey) return
    panelBoxKey = key
    widget?.resize()
  })

  createEffect(() => {
    widget?.setPeriod(toChartPeriod(period()))
  })

  createEffect(() => {
    const t = theme()
    widget?.setStyles(t)
  })

  createEffect(() => {
    widget?.setLocale(locale())
  })

  createEffect(() => {
    widget?.setTimezone(timezone().key)
  })

  createEffect(() => {
    if (styles()) {
      widget?.setStyles(styles())
      setWidgetDefaultStyles(lodashClone(widget!.getStyles()))
    }
  })

  return (
    <>
      <i class="icon-close klinecharts-pro-load-icon"/>
      <Show when={symbolSearchModalVisible()}>
        <SymbolSearchModal
          locale={props.locale}
          datafeed={props.datafeed}
          onSymbolSelected={updateSymbol}
          onClose={() => { setSymbolSearchModalVisible(false) }}/>
      </Show>
      <Show when={dateRangeModalVisible()}>
        <DateRangeModal
          locale={props.locale}
          visibleRange={getVisibleTimeRange()}
          onClose={() => { setDateRangeModalVisible(false) }}
          onSubmit={setDateRange}/>
      </Show>
      <Show when={replayModalVisible()}>
        <ReplayModal onClose={() => { setReplayModalVisible(false) }} onStart={startReplay} onPlay={playReplay} onPause={pauseReplay} onSeek={seekReplay} onStop={stopReplay} getState={() => { const state = replayState(); return { status: state.status, cursor: state.cursor, config: state.config === null ? null : { ...state.config } } }}/>
      </Show>
      <Show when={indicatorModalVisible()}>
        <IndicatorModal
          locale={props.locale}
          mainIndicators={mainIndicators()}
          subIndicators={subIndicators()}
          onClose={() => { setIndicatorModalVisible(false) }}
          onMainIndicatorChange={data => {
            const newMainIndicators = [...mainIndicators()]
            if (data.added) {
              createIndicator(data.name, true, 'candle_pane')
              newMainIndicators.push(data.name)
            } else {
              widget?.removeIndicator({ paneId: 'candle_pane', name: data.name })
              newMainIndicators.splice(newMainIndicators.indexOf(data.name), 1)
            }
            setMainIndicators(newMainIndicators)
          }}
          onSubIndicatorChange={data => {
            const newSubIndicators = { ...subIndicators() }
            if (data.added) {
              const paneId = createIndicator(data.name)
              if (paneId) {
                // @ts-expect-error
                newSubIndicators[data.name] = paneId
              }
            } else {
              if (data.paneId) {
                widget?.removeIndicator({ paneId: data.paneId, name: data.name })
                // @ts-expect-error
                delete newSubIndicators[data.name]
              }
            }
            setSubIndicators(newSubIndicators)
          }}/>
      </Show>
      <Show when={timezoneModalVisible()}>
        <TimezoneModal
          locale={props.locale}
          timezone={timezone()}
          onClose={() => { setTimezoneModalVisible(false) }}
          onConfirm={setTimezone}
        />
      </Show>
      <Show when={settingModalVisible()}>
        <SettingModal
          locale={props.locale}
          chartType={chartType()}
          currentStyles={utils.clone(widget!.getStyles())}
          priceScales={getPriceScales()}
          onClose={() => { setSettingModalVisible(false) }}
          onChange={style => { applyStylePatch(style) }}
          onPriceScaleChange={updateAxisPriceScale}
          seriesTargets={seriesStyleTargets()}
          getSeriesStyle={getSeriesStyleFor}
          onSeriesStyleChange={changeSeriesStyle}
          onRestoreDefault={(options: SelectDataSourceItem[]) => {
            const style = {}
            options.forEach(option => {
              const key = option.key
              if (key === 'yAxis.type' || key === 'yAxis.reverse' || key === 'yAxis.locked') {
                getPriceScales().forEach(scale => { updateAxisPriceScale(scale, { mode: 'normal', inverted: false, locked: false }) })
              } else {
                lodashSet(style, key, utils.formatValue(widgetDefaultStyles(), key))
              }
            })
            applyStylePatch(style as DeepPartial<Styles>)
          }}
        />
      </Show>
      <Show when={screenshotUrl().length > 0}>
        <ScreenshotModal
          locale={props.locale}
          url={screenshotUrl()}
          onClose={() => { setScreenshotUrl('') }}
        />
      </Show>
      <Show when={indicatorSettingModalParams().visible}>
        <IndicatorSettingModal
          locale={props.locale}
          params={indicatorSettingModalParams()}
          onClose={() => { setIndicatorSettingModalParams({ visible: false, indicatorName: '', paneId: '', calcParams: [] }) }}
          onConfirm={(params)=> {
            const modalParams = indicatorSettingModalParams()
            widget?.overrideIndicator({ paneId: modalParams.paneId, name: modalParams.indicatorName, calcParams: params })
          }}
        />
      </Show>
      <PeriodBar
        locale={props.locale}
        symbol={symbol()}
        spread={drawingBarVisible()}
        period={period()}
        periods={props.periods}
        onMenuClick={async () => {
          try {
            await startTransition(() => setDrawingBarVisible(!drawingBarVisible()))
            widget?.resize()
          } catch (e) {}    
        }}
        onSymbolClick={() => { setSymbolSearchModalVisible(!symbolSearchModalVisible()) }}
        onPeriodChange={updatePeriod}
        onDateRangeClick={() => { setDateRangeModalVisible(true) }}
        onReplayClick={() => { setReplayModalVisible(true) }}
        onIndicatorClick={() => { setIndicatorModalVisible((visible => !visible)) }}
        onTimezoneClick={() => { setTimezoneModalVisible((visible => !visible)) }}
        onSettingClick={() => { setSettingModalVisible((visible => !visible)) }}
        onScreenshotClick={() => {
          if (widget) {
            const url = widget.getConvertPictureUrl(true, 'jpeg', props.theme === 'dark' ? '#151517' : '#ffffff')
            setScreenshotUrl(url)
          }
        }}
      />
      <div
        ref={contentRef}
        class="klinecharts-pro-content"
        data-mtf-scanner={mtfScanResults().length > 0 ? mtfScannerLayout() : undefined}
        data-structure-list={structureEvents().length > 0 ? structureEventListLayout() : undefined}
        data-drawing-bar-visible={drawingBarVisible()}>
        <Show when={loadingVisible()}>
          <Loading/>
        </Show>
        <Show when={drawingBarVisible()}>
          <DrawingBar
            locale={props.locale}
            onDrawingItemClick={createDrawingOverlay}
            onModeChange={mode => { widget?.overrideOverlay({ mode: mode as OverlayMode }); emitDrawingObjectsChange() }}
            onLockChange={lock => { widget?.overrideOverlay({ lock }); emitDrawingObjectsChange() }}
            onVisibleChange={visible => { widget?.overrideOverlay({ visible }); emitDrawingObjectsChange() }}
            onRemoveClick={(groupId) => { widget?.removeOverlay({ groupId }); emitDrawingObjectsChange() }}
            onManageClick={() => {
              refreshDrawingObjects()
              setDrawingObjectModalVisible(true)
            }}/>
        </Show>
        <Show when={drawingObjectModalVisible()}>
          <DrawingObjectModal
            locale={props.locale}
            objects={drawingObjects()}
            onClose={() => { setDrawingObjectModalVisible(false) }}
            onVisibleChange={(id, visible) => {
              if (updateDrawingObject(id, { visible })) refreshDrawingObjects()
            }}
            onLockChange={(id, lock) => {
              if (updateDrawingObject(id, { lock })) refreshDrawingObjects()
            }}
            onRemove={(id) => {
              if (removeDrawingObject(id)) refreshDrawingObjects()
            }}/>
        </Show>
        <Show when={drawingContextMenu()} keyed>
          {menu => (
            <DrawingContextMenu
              locale={props.locale}
              object={menu.object}
              x={menu.x}
              y={menu.y}
              onClose={() => setDrawingContextMenu(null)}
              onVisibleChange={visible => {
                if (updateDrawingObject(menu.object.id, { visible })) refreshDrawingObjects()
              }}
              onLockChange={lock => {
                if (updateDrawingObject(menu.object.id, { lock })) refreshDrawingObjects()
              }}
              onRemove={() => {
                if (removeDrawingObject(menu.object.id)) refreshDrawingObjects()
              }}/>
          )}
        </Show>
        <div
          ref={widgetRef}
          class='klinecharts-pro-widget'
          data-drawing-bar-visible={drawingBarVisible()}/>
        <PineScriptPanel
          scripts={pineScriptDeclarations()}
          getStatuses={() => pineScriptRuntime.getStatuses()}/>
        <StructureEventList
          locale={props.locale}
          events={structureEvents()}
          filter={structureEventFilter()}
          selectedId={selectedStructureEventId()}
          layout={structureEventListLayout()}
          pricePrecision={symbol()?.pricePrecision ?? 2}
          onToggleFilter={toggleStructureEventFilter}
          onToggleCollapse={() => { setStructureEventListCollapsed(collapsed => !collapsed) }}
          onSelect={goToStructureEvent}/>
        <MtfScanner
          locale={props.locale}
          results={mtfScanResults()}
          layout={mtfScannerLayout()}
          onToggleCollapse={() => { setMtfScannerCollapsed(collapsed => !collapsed) }}
          onSelect={result => {
            const snapshot = createMtfScanResultSnapshot(result)
            mtfScanCallbacks.forEach(callback => callback(snapshot))
          }}/>
      </div>
    </>
  )
}

export default ChartProComponent
