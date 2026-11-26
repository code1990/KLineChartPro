import { describe, expect, it } from 'vitest'

import { createIndicatorTemplate, isIndicatorTemplate } from './indicator-template'

describe('indicator templates', () => {
  it('exports the serializable settings of a main indicator', () => {
    const template = createIndicatorTemplate({
      name: 'MA',
      calcParams: [5, 10, 30],
      visible: true,
      paneId: 'candle_pane'
    } as never)

    expect(template).toEqual({ name: 'MA', calcParams: [5, 10, 30], visible: true, isMain: true, paneId: 'candle_pane' })
    expect(isIndicatorTemplate(template)).toBe(true)
  })

  it('rejects incomplete template data', () => {
    expect(isIndicatorTemplate({ name: 'MA', calcParams: [5] })).toBe(false)
  })
})
