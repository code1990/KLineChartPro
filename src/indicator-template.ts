import type { Indicator } from 'klinecharts'

import { pickValidSeriesStyle, type SeriesStyleEdit } from './series-style'

export interface IndicatorTemplate {
  name: string
  calcParams: unknown[]
  visible: boolean
  isMain: boolean
  paneId?: string
  yAxisId?: string
  /** Restricted, JSON-serializable style edit saved with the Workspace. */
  styles?: SeriesStyleEdit
}

export function createIndicatorTemplate (indicator: Indicator, styles?: SeriesStyleEdit): IndicatorTemplate {
  return {
    name: indicator.name,
    calcParams: [...indicator.calcParams],
    visible: indicator.visible,
    isMain: indicator.paneId === 'candle_pane',
    ...(typeof indicator.paneId === 'string' ? { paneId: indicator.paneId } : {}),
    ...(typeof indicator.yAxisId === 'string' ? { yAxisId: indicator.yAxisId } : {}),
    ...(styles === undefined ? {} : { styles: { ...styles } })
  }
}

export function isIndicatorTemplate (value: unknown): value is IndicatorTemplate {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const template = value as Partial<IndicatorTemplate>
  return typeof template.name === 'string' && template.name.length > 0 &&
    Array.isArray(template.calcParams) && typeof template.visible === 'boolean' && typeof template.isMain === 'boolean'
    && (template.paneId === undefined || typeof template.paneId === 'string')
    && (template.yAxisId === undefined || typeof template.yAxisId === 'string')
  // `styles` is deliberately not part of the shape check: invalid style fields
  // are downgraded by pickValidSeriesStyle on import, never rejecting the whole
  // indicator template or breaking Workspace restore.
}

export function downgradeIndicatorStyles (template: IndicatorTemplate): SeriesStyleEdit | undefined {
  if (template.styles === undefined) return undefined
  const edit = pickValidSeriesStyle(template.styles)
  return Object.keys(edit).length === 0 ? undefined : edit
}
