import { describe, expect, it } from 'vitest'

import { mergeProCssVariables } from './pro-css-variables'

describe('Pro CSS variables', () => {
  it('merges supported variables and removes a null override', () => {
    expect(mergeProCssVariables(
      { '--klinecharts-pro-primary-color': '#1677ff' },
      { '--klinecharts-pro-primary-color': null, '--klinecharts-pro-background-color': '#101010', '--klinecharts-pro-font-family': 'monospace' }
    )).toEqual({ '--klinecharts-pro-background-color': '#101010', '--klinecharts-pro-font-family': 'monospace' })
  })
})
