import type { Indicator } from 'klinecharts'

export interface IndicatorTemplate {
  name: string
  calcParams: unknown[]
  visible: boolean
  isMain: boolean
  paneId?: string
  yAxisId?: string
}

export function createIndicatorTemplate (indicator: Indicator): IndicatorTemplate {
  return {
    name: indicator.name,
    calcParams: [...indicator.calcParams],
    visible: indicator.visible,
    isMain: indicator.paneId === 'candle_pane',
    ...(typeof indicator.paneId === 'string' ? { paneId: indicator.paneId } : {}),
    ...(typeof indicator.yAxisId === 'string' ? { yAxisId: indicator.yAxisId } : {})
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
}
