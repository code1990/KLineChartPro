export type PriceScaleMode = 'normal' | 'percentage' | 'logarithm'

export interface PriceScaleOptions {
  mode: PriceScaleMode
  inverted: boolean
  locked: boolean
}

const PRICE_SCALE_MODES: PriceScaleMode[] = ['normal', 'percentage', 'logarithm']

export function createPriceScale (options: Partial<PriceScaleOptions> = {}): PriceScaleOptions {
  return {
    mode: PRICE_SCALE_MODES.includes(options.mode as PriceScaleMode) ? options.mode as PriceScaleMode : 'normal',
    inverted: options.inverted === true,
    locked: options.locked === true
  }
}
