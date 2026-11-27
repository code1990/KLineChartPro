import { describe, expect, it } from 'vitest'

import type { ChartOption, ChartToolboxOption } from './types'

describe('toolbox option mirror', () => {
  it('keeps the toolbox option a serializable subset of the core contract', () => {
    const toolbox: ChartToolboxOption = {
      show: true,
      orient: 'vertical',
      itemGap: 12,
      textStyle: { fontSize: 14, color: '#333333' },
      feature: { saveAsImage: { title: '导出' }, zoomIn: {}, clearOverlays: { show: false } }
    }
    const option: ChartOption = { toolbox }
    const roundTrip = JSON.parse(JSON.stringify(option)) as ChartOption
    expect(roundTrip.toolbox).toEqual(toolbox)
    expect(Object.keys(roundTrip.toolbox?.feature ?? {})).toEqual(['saveAsImage', 'zoomIn', 'clearOverlays'])
  })

  it('survives a Workspace option round-trip together with comparison legend data', () => {
    const workspaceOption: ChartOption = {
      legend: { show: true, data: [{ type: 'indicator', id: 'ma' }] },
      toolbox: { show: true, feature: { zoomOut: {} } }
    }
    const cloned = JSON.parse(JSON.stringify(workspaceOption)) as ChartOption
    expect(cloned.legend?.data?.[0].id).toBe('ma')
    expect(cloned.toolbox?.feature?.zoomOut).toEqual({})
    expect(cloned.toolbox?.show).toBe(true)
  })

  it('does not require any icon or script fields', () => {
    const toolbox: ChartToolboxOption = { show: true, feature: { restore: {} } }
    expect(Object.keys(toolbox.feature?.restore ?? {})).toEqual([])
  })
})
