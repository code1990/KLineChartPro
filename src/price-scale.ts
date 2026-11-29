export type PriceScaleMode = 'normal' | 'percentage' | 'logarithm' | 'indexed'

export interface PriceScaleOptions {
  mode: PriceScaleMode
  inverted: boolean
  locked: boolean
}

export interface AxisPriceScale extends PriceScaleOptions {
  paneId: string
  axisId: string
}

const PRICE_SCALE_MODES: PriceScaleMode[] = ['normal', 'percentage', 'logarithm', 'indexed']

export function createPriceScale (options: Partial<PriceScaleOptions> = {}): PriceScaleOptions {
  return {
    mode: PRICE_SCALE_MODES.includes(options.mode as PriceScaleMode) ? options.mode as PriceScaleMode : 'normal',
    inverted: options.inverted === true,
    locked: options.locked === true
  }
}

export function createAxisPriceScale (value: unknown): AxisPriceScale | null {
  if (typeof value !== 'object' || value === null) return null
  const scale = value as Partial<AxisPriceScale>
  if (typeof scale.paneId !== 'string' || scale.paneId.length === 0 || typeof scale.axisId !== 'string' || scale.axisId.length === 0) return null
  return { paneId: scale.paneId, axisId: scale.axisId, ...createPriceScale(scale) }
}
