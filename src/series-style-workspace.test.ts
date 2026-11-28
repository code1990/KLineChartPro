import { describe, expect, it } from 'vitest'

import { createIndicatorTemplate, downgradeIndicatorStyles, isIndicatorTemplate } from './indicator-template'
import { pickValidSeriesStyle } from './series-style'
import { createWorkspaceOverlay, type WorkspaceOverlay } from './workspace'

const indicator = (styles?: unknown) => ({
  id: 'indicator_1', name: 'MA', shortName: 'MA', calcParams: [5], visible: true,
  paneId: 'candle_pane', yAxisId: 'candle_pane_y_axis', styles, figures: [{ key: 'ma1', type: 'line' }]
})

describe('indicator template style serialization', () => {
  it('keeps only the restricted edit in the template', () => {
    const template = createIndicatorTemplate(indicator() as never, { color: '#ff0000', size: 2, style: 'dashed', visible: false })
    expect(template.styles).toEqual({ color: '#ff0000', size: 2, style: 'dashed', visible: false })
    const roundTrip = JSON.parse(JSON.stringify(template))
    expect(isIndicatorTemplate(roundTrip)).toBe(true)
    expect(roundTrip.styles.color).toBe('#ff0000')
  })

  it('omits styles when no edit was made', () => {
    expect(createIndicatorTemplate(indicator() as never).styles).toBeUndefined()
  })

  it('keeps templates with invalid styles and downgrades only the bad fields', () => {
    const base = createIndicatorTemplate(indicator() as never)
    expect(isIndicatorTemplate({ ...base, styles: { color: 'url(x)' } })).toBe(true)
    expect(downgradeIndicatorStyles({ ...base, styles: { color: 'url(x)', size: 2 } })).toEqual({ size: 2 })
    expect(downgradeIndicatorStyles({ ...base, styles: { gradient: {} } as never })).toBeUndefined()
    expect(isIndicatorTemplate({ ...base, styles: { color: '#fff', visible: true } })).toBe(true)
  })
})

describe('workspace style downgrade', () => {
  it('keeps valid fields and skips invalid ones without failing the whole workspace', () => {
    const overlayStyle = { color: '#123456', size: 3, style: 'dotted', visible: true, onclick: () => {} }
    const edit = pickValidSeriesStyle(overlayStyle)
    expect(edit).toEqual({ color: '#123456', size: 3, visible: true })
    const overlay: WorkspaceOverlay = {
      name: 'segment', groupId: 'drawing_tools', paneId: 'candle_pane',
      points: [{ timestamp: 1600000000000, value: 100 }], visible: true, lock: false,
      mode: 'normal', styles: edit as WorkspaceOverlay['styles'], extendData: undefined
    }
    expect(JSON.parse(JSON.stringify(overlay)).styles).toEqual(edit)
  })

  it('downgrades a fully invalid style to an empty edit', () => {
    const edit = pickValidSeriesStyle({ color: '#ggg', size: -1, style: 'dotted', visible: 1, callback: () => {} })
    expect(edit).toEqual({})
  })

  it('preserves unrelated overlay styles during Workspace serialization', () => {
    const styles = { line: { color: '#123456', size: 3, style: 'dashed', smooth: true, lineCap: 'round' }, text: { color: '#fff', size: 12 } }
    const overlay = createWorkspaceOverlay({
      id: 'overlay_1', name: 'segment', groupId: 'drawing_tools', paneId: 'candle_pane',
      points: [{ timestamp: 1600000000000, value: 100 }], visible: true, lock: false,
      mode: 'normal', currentStep: -1, styles, extendData: undefined
    } as never)
    expect(overlay?.styles).toEqual(styles)
    expect(JSON.parse(JSON.stringify(overlay)).styles).toEqual(styles)
  })
})
