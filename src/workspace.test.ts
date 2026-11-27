import { describe, expect, it } from 'vitest'

import { createWorkspaceOverlay, isWorkspace } from './workspace'

describe('workspace', () => {
  it('exports completed overlays only', () => {
    expect(createWorkspaceOverlay({ currentStep: -1, name: 'segment', groupId: 'drawing_tools', paneId: 'candle_pane', points: [], visible: true, lock: false, mode: 'normal', styles: null, extendData: null } as never)?.name).toBe('segment')
    expect(createWorkspaceOverlay({ currentStep: 1 } as never)).toBeNull()
  })

  it('requires the v1 workspace shape', () => {
    const workspace = { version: 1 as const, symbol: {}, period: {}, theme: 'dark', locale: 'en-US', timezone: 'Etc/UTC', styles: {}, cssVariables: {}, indicators: [], overlays: [] }
    expect(isWorkspace(workspace)).toBe(true)
    expect(isWorkspace({ ...workspace, theme: undefined })).toBe(false)
    expect(isWorkspace({ version: 2, indicators: [], overlays: [] })).toBe(false)
    expect(isWorkspace({ ...workspace, comparisons: [{ symbol: { ticker: 'ETH' }, color: '#fff', visible: true }] })).toBe(true)
    expect(isWorkspace({ ...workspace, option: { title: { show: true, text: 'BTC' }, dataZoom: { from: 1, to: 3 }, tooltip: { show: false }, axisPointer: { horizontal: false } } })).toBe(true)
  })
})
