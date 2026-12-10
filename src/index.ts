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

import { registerOverlay } from 'klinecharts'

import overlays from './extension'

import DefaultDatafeed from './DefaultDatafeed'
import KLineChartPro from './KLineChartPro'

import { load } from './i18n'

import { Datafeed, SymbolInfo, Period, DatafeedSubscribeCallback, ChartProOptions, ChartPro, ProCssVariables, ChartAnnotationItem, ChartAnnotationItemType, ChartAnnotationOption, ChartAnnotationPoint, ChartAxisPointerOption, ChartDataZoomOption, ChartLegendOption, ChartLegendOptionItem, ChartLegendTargetType, ChartOption, ChartTextStyle, ChartTitleOption, ChartToolboxFeatureItem, ChartToolboxFeatureName, ChartToolboxOption, ChartTooltipOption, SetChartOptionOptions } from './types'
import { IndicatorTemplate } from './indicator-template'
import { DrawingObject } from './drawing-object'
import { Workspace } from './workspace'
import { ComparisonSeries, ComparisonSeriesOptions } from './comparison-series'
import { DateRange, VisibleTimeRange } from './time-navigation'
import { ChartType } from './chart-type'
import { PriceScaleMode, PriceScaleOptions } from './price-scale'
import { ChartEvent, ChartEventClickCallback, ChartEventType } from './chart-event'
import { ChartSyncGroup } from './chart-sync-group'
import { AlertEvent, AlertRule, ReplayConfig, ReplayState, ReplayStatus } from './replay-alert'
import { StructureEvent, StructureEventClickCallback, StructureEventDirection, StructureEventKind } from './structure-event'
import { MtfScanResult, MtfScanResultClickCallback, MtfScanStatus, MtfScanTrend } from './mtf-scan'
import { PineScriptDeclaration } from './script/declaration'
import { PineScriptMarketDataInput } from './script/market-data'
import { PineScriptStatus } from './script/runtime'

import './index.less'

overlays.forEach(o => { registerOverlay(o) })

export {
  DefaultDatafeed,
  KLineChartPro,
  ChartSyncGroup,
  load as loadLocales
}

export type {
  Datafeed, SymbolInfo, Period, DatafeedSubscribeCallback, ChartProOptions, ChartPro, IndicatorTemplate, DrawingObject, ProCssVariables, ChartAnnotationItem, ChartAnnotationItemType, ChartAnnotationOption, ChartAnnotationPoint, ChartAxisPointerOption, ChartDataZoomOption, ChartLegendOption, ChartLegendOptionItem, ChartLegendTargetType, ChartOption, ChartTextStyle, ChartTitleOption, ChartToolboxFeatureItem, ChartToolboxFeatureName, ChartToolboxOption, ChartTooltipOption, SetChartOptionOptions, Workspace, ComparisonSeries, ComparisonSeriesOptions, DateRange, VisibleTimeRange, ChartType, PriceScaleMode, PriceScaleOptions, ChartEvent, ChartEventClickCallback, ChartEventType, AlertEvent, AlertRule, ReplayConfig, ReplayState, ReplayStatus, StructureEvent, StructureEventClickCallback, StructureEventDirection, StructureEventKind, MtfScanResult, MtfScanResultClickCallback, MtfScanStatus, MtfScanTrend, PineScriptDeclaration, PineScriptMarketDataInput, PineScriptStatus
}
