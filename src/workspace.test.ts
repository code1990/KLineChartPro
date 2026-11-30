import { describe, expect, it } from 'vitest'

import { fromCoreChartType, normalizeCoreCandleType, resolveChartType, toCoreChartType } from './chart-type'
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

  it('roundtrips a line_with_markers chart type in a workspace', () => {
    const workspace = { version: 1 as const, symbol: {}, period: {}, theme: 'light', locale: 'en-US', timezone: 'Etc/UTC', styles: { candle: { type: 'line_with_markers' } }, cssVariables: {}, indicators: [], overlays: [] }
    expect(isWorkspace(workspace)).toBe(true)
    expect(workspace.styles.candle.type).toBe('line_with_markers')
    expect(fromCoreChartType(workspace.styles.candle.type)).toBe('line_with_markers')
  })

  it('roundtrips a step_line chart type in a workspace', () => {
    const workspace = { version: 1 as const, symbol: {}, period: {}, theme: 'light', locale: 'en-US', timezone: 'Etc/UTC', styles: { candle: { type: 'step_line' } }, cssVariables: {}, indicators: [], overlays: [] }
    expect(isWorkspace(workspace)).toBe(true)
    expect(workspace.styles.candle.type).toBe('step_line')
    expect(fromCoreChartType(workspace.styles.candle.type)).toBe('step_line')
  })

  it('roundtrips a hollow_candles preset through complete workspace styles', () => {
    const workspace = {
      version: 1 as const, symbol: {}, period: {}, theme: 'light', locale: 'en-US', timezone: 'Etc/UTC',
      styles: { candle: { type: 'candle_up_stroke', bar: { compareRule: 'previous_close' } } },
      cssVariables: {}, indicators: [], overlays: []
    }
    expect(isWorkspace(workspace)).toBe(true)
    expect(resolveChartType(workspace.styles)).toBe('hollow_candles')
    expect(toCoreChartType(resolveChartType(workspace.styles))).toBe('candle_up_stroke')
    const wire = JSON.parse(JSON.stringify(workspace))
    expect(isWorkspace(wire)).toBe(true)
    expect(resolveChartType(wire.styles)).toBe('hollow_candles')
    expect(wire.styles.candle.bar.compareRule).toBe('previous_close')
    expect(JSON.stringify(wire)).not.toContain('hollow_candles')
  })

  it('roundtrips an hlc_bars chart type with a previous-close rule', () => {
    const workspace = {
      version: 1 as const, symbol: {}, period: {}, theme: 'light', locale: 'en-US', timezone: 'Etc/UTC',
      styles: { candle: { type: 'hlc', bar: { compareRule: 'previous_close' } } },
      cssVariables: {}, indicators: [], overlays: []
    }
    expect(isWorkspace(workspace)).toBe(true)
    expect(fromCoreChartType(workspace.styles.candle.type)).toBe('hlc_bars')
    const wire = JSON.parse(JSON.stringify(workspace))
    expect(isWorkspace(wire)).toBe(true)
    expect(normalizeCoreCandleType(wire.styles.candle.type)).toBe('hlc')
    expect(fromCoreChartType(wire.styles.candle.type)).toBe('hlc_bars')
    expect(wire.styles.candle.bar.compareRule).toBe('previous_close')
  })

  it('roundtrips an hlc_area chart type with its two range colours', () => {
    const workspace = {
      version: 1 as const, symbol: {}, period: {}, theme: 'light', locale: 'en-US', timezone: 'Etc/UTC',
      styles: { candle: { type: 'hlc_area', hlcArea: { rangeColor: '#1677FF', rangeFillColor: 'rgba(22, 119, 255, 0.25)' } } },
      cssVariables: {}, indicators: [], overlays: []
    }
    expect(isWorkspace(workspace)).toBe(true)
    expect(fromCoreChartType(workspace.styles.candle.type)).toBe('hlc_area')
    const wire = JSON.parse(JSON.stringify(workspace))
    expect(isWorkspace(wire)).toBe(true)
    expect(normalizeCoreCandleType(wire.styles.candle.type)).toBe('hlc_area')
    expect(fromCoreChartType(wire.styles.candle.type)).toBe('hlc_area')
    expect(wire.styles.candle.hlcArea).toEqual({ rangeColor: '#1677FF', rangeFillColor: 'rgba(22, 119, 255, 0.25)' })
    // The workspace carries core fields only: no Pro-only chart type or colour key.
    expect(Object.keys(wire.styles.candle).sort()).toEqual(['hlcArea', 'type'])
  })

  it('roundtrips a high_low chart type with a previous-close rule', () => {
    const workspace = {
      version: 1 as const, symbol: {}, period: {}, theme: 'light', locale: 'en-US', timezone: 'Etc/UTC',
      styles: { candle: { type: 'high_low', bar: { compareRule: 'previous_close' } } },
      cssVariables: {}, indicators: [], overlays: []
    }
    expect(isWorkspace(workspace)).toBe(true)
    expect(fromCoreChartType(workspace.styles.candle.type)).toBe('high_low')
    const wire = JSON.parse(JSON.stringify(workspace))
    expect(isWorkspace(wire)).toBe(true)
    expect(normalizeCoreCandleType(wire.styles.candle.type)).toBe('high_low')
    expect(fromCoreChartType(wire.styles.candle.type)).toBe('high_low')
    expect(wire.styles.candle.bar.compareRule).toBe('previous_close')
  })
})
