import type { ProCssVariables } from './types'

export const PRO_CSS_VARIABLE_NAMES = [
  '--klinecharts-pro-primary-color',
  '--klinecharts-pro-hover-background-color',
  '--klinecharts-pro-background-color',
  '--klinecharts-pro-popover-background-color',
  '--klinecharts-pro-text-color',
  '--klinecharts-pro-text-second-color',
  '--klinecharts-pro-border-color',
  '--klinecharts-pro-selected-color',
  '--klinecharts-pro-font-family'
] as const

export function mergeProCssVariables (current: ProCssVariables, update: ProCssVariables): ProCssVariables {
  const next = { ...current }
  PRO_CSS_VARIABLE_NAMES.forEach(name => {
    const value = update[name]
    if (value === null) {
      delete next[name]
    } else if (typeof value === 'string') {
      next[name] = value
    }
  })
  return next
}
