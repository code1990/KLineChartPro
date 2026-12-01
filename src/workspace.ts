import { DEFAULT_ANNOTATION_GROUP, isAnnotationOption, type DeepPartial, type Overlay, type Point, type Styles } from 'klinecharts'

import type { IndicatorTemplate } from './indicator-template'
import type { ChartOption, Period, ProCssVariables, SymbolInfo } from './types'
import type { AxisPriceScale, PriceScaleOptions } from './price-scale'
import type { ChartEvent } from './chart-event'
import type { AlertRule, ReplayConfig } from './replay-alert'
import type { ComparisonSeries } from './comparison-series'
import type { StructureEvent } from './structure-event'
import type { PineLikeScriptDeclaration } from './script/declaration'

export interface WorkspaceOverlay {
  name: string
  groupId: string
  paneId: string
  points: Array<Partial<Point>>
  visible: boolean
  lock: boolean
  mode: Overlay['mode']
  styles: Overlay['styles']
  extendData: unknown
}

export interface Workspace {
  version: 1
  symbol: SymbolInfo
  period: Period
  theme: string
  locale: string
  timezone: string
  styles: DeepPartial<Styles>
  cssVariables: ProCssVariables
  indicators: IndicatorTemplate[]
  overlays: WorkspaceOverlay[]
  priceScale?: PriceScaleOptions
  priceScales?: AxisPriceScale[]
  chartEvents?: ChartEvent[]
  replay?: ReplayConfig
  alerts?: AlertRule[]
  comparisons?: ComparisonSeries[]
  option?: ChartOption
  /**
   * Restricted Pine-like declarations. The field is optional so exports from
   * before v1.8.3 keep importing; when present it is validated as a whole before
   * the chart is touched. It contains source text, which is user-visible
   * configuration data and must not be copied into logs, events or screenshots.
   */
  pineLikeScripts?: PineLikeScriptDeclaration[]
  /**
   * Host-provided BoS/ChoCH facts. Optional so a workspace saved before v1.9
   * keeps importing; when present the whole list is validated before the chart
   * is touched. The layer is rebuilt from these facts, never from `overlays`.
   */
  structureEvents?: StructureEvent[]
}

export function createWorkspaceOverlay (overlay: Overlay): WorkspaceOverlay | null {
  if (overlay.currentStep !== -1) return null
  return {
    name: overlay.name, groupId: overlay.groupId, paneId: overlay.paneId,
    points: overlay.points.map(point => ({ ...point })), visible: overlay.visible, lock: overlay.lock,
    mode: overlay.mode, styles: overlay.styles, extendData: overlay.extendData
  }
}

/**
 * Managed annotation groups declared by a workspace option. Overlays in these
 * groups are created by `option.annotation` on import; they must be removed
 * from the serialized `overlays` list so each item is established only once.
 */
export function getManagedAnnotationGroups (option: ChartOption | undefined): string[] {
  if (option?.annotation === undefined) return []
  return [option.annotation.group ?? DEFAULT_ANNOTATION_GROUP]
}

export function isValidWorkspaceAnnotation (option: ChartOption | undefined): boolean {
  return option?.annotation === undefined || isAnnotationOption(option.annotation)
}

export function filterManagedWorkspaceOverlays (overlays: WorkspaceOverlay[], managedGroups: string[]): WorkspaceOverlay[] {
  if (managedGroups.length === 0) return overlays
  const managed = new Set(managedGroups)
  return overlays.filter(overlay => !managed.has(overlay.groupId))
}

export function isWorkspace (value: unknown): value is Workspace {
  if (typeof value !== 'object' || value === null) return false
  const workspace = value as Partial<Workspace>
  return workspace.version === 1 && typeof workspace.symbol === 'object' && workspace.symbol !== null &&
    typeof workspace.period === 'object' && workspace.period !== null && typeof workspace.theme === 'string' &&
    typeof workspace.locale === 'string' && typeof workspace.timezone === 'string' &&
    typeof workspace.styles === 'object' && workspace.styles !== null && typeof workspace.cssVariables === 'object' &&
    workspace.cssVariables !== null && Array.isArray(workspace.indicators) && Array.isArray(workspace.overlays)
}
