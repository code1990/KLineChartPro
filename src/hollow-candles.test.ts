import { describe, expect, it } from 'vitest'

import type { DeepPartial, Styles } from 'klinecharts'

import {
  DEFAULT_CANDLE_COMPARE_RULE, HOLLOW_CANDLES_COMPARE_RULE, HOLLOW_CANDLES_CORE_TYPE,
  HOLLOW_CANDLES_PRESET_KEY, completePresetExitPatch, fromCoreChartType,
  isHollowCandlesPresetKey, resolveChartType, toCoreChartType, toCoreStylePatch
} from './chart-type'
import { isWorkspace } from './workspace'

// Mirrors the core `setStyles()` recursive deep merge. The preset patch must
// only add `compareRule` and never replace the rest of `candle.bar`.
function deepMerge (target: Record<string, any>, source: Record<string, any>): Record<string, any> {
  for (const key of Object.keys(source)) {
    const value = source[key]
    if (typeof value === 'object' && value !== null && typeof target[key] === 'object' && target[key] !== null) {
      deepMerge(target[key], value)
    } else {
      target[key] = value
    }
  }
  return target
}

function fullStyles (type: string, compareRule: string): Record<string, any> {
  return {
    candle: {
      type,
      bar: {
        compareRule,
        upColor: '#ff0000', downColor: '#00ff00', noChangeColor: '#888888',
        upBorderColor: '#aa0000', upWickColor: '#aa0000'
      },
      area: { lineSize: 2 }
    },
    grid: { show: true }
  }
}

describe('hollow candles preset', () => {
  it('is a named Pro type that maps to two precise core style fields', () => {
    expect(isHollowCandlesPresetKey(HOLLOW_CANDLES_PRESET_KEY)).toBe(true)
    expect(isHollowCandlesPresetKey('candle_up_stroke')).toBe(false)
    expect(isHollowCandlesPresetKey(undefined)).toBe(false)
    expect(toCoreChartType('hollow_candles')).toBe(HOLLOW_CANDLES_CORE_TYPE)
    expect(HOLLOW_CANDLES_COMPARE_RULE).toBe('previous_close')
    expect(DEFAULT_CANDLE_COMPARE_RULE).toBe('current_open')
    const patch = toCoreStylePatch('hollow_candles')
    expect(patch.candle.type).toBe('candle_up_stroke')
    expect(patch.candle.bar?.compareRule).toBe('previous_close')
    // Only the two preset fields are written; other bar colors are untouched.
    expect(Object.keys(patch.candle.bar ?? {})).toEqual(['compareRule'])
  })

  it('applies the preset through deep merge without losing other bar colors', () => {
    const styles = fullStyles('candle_solid', 'current_open')
    const merged = deepMerge(styles, toCoreStylePatch('hollow_candles') as unknown as Record<string, any>)
    expect(merged.candle.type).toBe('candle_up_stroke')
    expect(merged.candle.bar.compareRule).toBe('previous_close')
    expect(merged.candle.bar.upColor).toBe('#ff0000')
    expect(merged.candle.bar.downColor).toBe('#00ff00')
    expect(merged.candle.bar.upBorderColor).toBe('#aa0000')
    expect(merged.candle.area.lineSize).toBe(2)
    expect(merged.grid.show).toBe(true)
  })

  it('resolves the preset exactly from complete core styles', () => {
    const styles = fullStyles('candle_up_stroke', 'previous_close')
    expect(resolveChartType(styles)).toBe('hollow_candles')
    expect(JSON.parse(JSON.stringify(styles)).candle.bar.compareRule).toBe('previous_close')
  })

  it('downgrades when only one of the two fields is changed', () => {
    // type changed back to a solid candle, compareRule still previous_close
    const halfType = fullStyles('candle_solid', 'previous_close')
    expect(resolveChartType(halfType)).toBe('candlestick')
    // compareRule changed back to current_open, type still candle_up_stroke
    const halfRule = fullStyles('candle_up_stroke', 'current_open')
    expect(resolveChartType(halfRule)).toBe('candlestick')
    // an ordinary line type with a leftover compareRule is still a line
    expect(resolveChartType(fullStyles('line', 'previous_close'))).toBe('line')
  })

  it('never misreports a plain candle_up_stroke as the preset', () => {
    expect(resolveChartType(fullStyles('candle_up_stroke', 'current_open'))).toBe('candlestick')
    expect(fromCoreChartType('candle_up_stroke')).toBe('candlestick')
    expect(resolveChartType(fullStyles('candle_down_stroke', 'previous_close'))).toBe('candlestick')
    expect(resolveChartType(fullStyles('candle_stroke', 'previous_close'))).toBe('candlestick')
  })

  it('falls back safely for unknown and malformed styles', () => {
    expect(resolveChartType(undefined)).toBe('candlestick')
    expect(resolveChartType(null)).toBe('candlestick')
    expect(resolveChartType('hollow_candles')).toBe('candlestick')
    expect(resolveChartType({})).toBe('candlestick')
    expect(resolveChartType({ candle: null })).toBe('candlestick')
    expect(resolveChartType({ candle: { type: 'unknown', bar: { compareRule: 'previous_close' } } })).toBe('candlestick')
    expect(resolveChartType({ candle: { type: 'candle_up_stroke', bar: { compareRule: 'bogus' } } })).toBe('candlestick')
    expect(resolveChartType({ candle: { type: 'candle_up_stroke', bar: () => '#fff' } })).toBe('candlestick')
    expect(resolveChartType({ candle: { type: 'area', bar: undefined } })).toBe('area')
  })

  it('roundtrips the complete preset through a workspace without a new field', () => {
    const exported = {
      version: 1 as const,
      symbol: { ticker: 'TEST' }, period: {}, theme: 'light', locale: 'en-US', timezone: 'Etc/UTC',
      styles: fullStyles('candle_up_stroke', 'previous_close'),
      cssVariables: {}, indicators: [], overlays: []
    }
    expect(isWorkspace(exported)).toBe(true)
    const wire = JSON.parse(JSON.stringify(exported))
    expect(isWorkspace(wire)).toBe(true)
    expect(resolveChartType(wire.styles)).toBe('hollow_candles')
    expect(wire.styles.candle.type).toBe('candle_up_stroke')
    expect(wire.styles.candle.bar.compareRule).toBe('previous_close')
    // Workspace must not carry a Pro-only marker for the preset.
    expect(JSON.stringify(wire)).not.toContain('hollow_candles')
    // Import normalizes only an unknown candle.type and keeps the complete styles.
    const restoredType = resolveChartType(wire.styles)
    expect(toCoreChartType(restoredType)).toBe('candle_up_stroke')
    expect(wire.styles.candle.bar.upColor).toBe('#ff0000')
  })

  it('normalizes an unknown workspace candle.type without dropping other styles', () => {
    const wire = JSON.parse(JSON.stringify({
      version: 1, symbol: {}, period: {}, theme: 'light', locale: 'en-US', timezone: 'Etc/UTC',
      styles: fullStyles('hollow_candles', 'previous_close'), cssVariables: {}, indicators: [], overlays: []
    }))
    expect(resolveChartType(wire.styles)).toBe('candlestick')
    expect(toCoreChartType(resolveChartType(wire.styles))).toBe('candle_solid')
    expect(wire.styles.candle.bar.compareRule).toBe('previous_close')
  })

  it('atomically restores the default compare rule when leaving the preset', () => {
    const patch = { candle: { type: 'candle_solid' } } as unknown as DeepPartial<Styles>
    const completed = completePresetExitPatch('hollow_candles', patch) as any
    expect(completed.candle.type).toBe('candle_solid')
    expect(completed.candle.bar.compareRule).toBe(DEFAULT_CANDLE_COMPARE_RULE)
    // The restored styles can no longer be resolved as the preset.
    const styles = deepMerge(fullStyles('candle_up_stroke', 'previous_close'), completed)
    expect(resolveChartType(styles)).toBe('candlestick')
  })

  it('restores the compare rule on every exit path that changes candle.type', () => {
    for (const type of ['candle_solid', 'line', 'area', 'step_line', 'column', 'ohlc']) {
      const patch = { candle: { type } } as unknown as DeepPartial<Styles>
      const completed = completePresetExitPatch('hollow_candles', patch) as any
      expect(completed.candle.bar.compareRule).toBe(DEFAULT_CANDLE_COMPARE_RULE)
    }
    // A custom default compare rule is honored.
    const completed = completePresetExitPatch('hollow_candles', { candle: { type: 'line' } } as unknown as DeepPartial<Styles>, 'previous_close') as any
    expect(completed.candle.bar.compareRule).toBe('previous_close')
  })

  it('never overwrites a host-provided compare rule or a color callback', () => {
    const explicit = { candle: { type: 'candle_solid', bar: { compareRule: 'previous_close' } } } as unknown as DeepPartial<Styles>
    expect(completePresetExitPatch('hollow_candles', explicit)).toBe(explicit)
    const callback = () => ({ color: '#fff', borderColor: '#fff', wickColor: '#fff' })
    const withCallback = { candle: { type: 'candle_solid', bar: callback } } as unknown as DeepPartial<Styles>
    expect(completePresetExitPatch('hollow_candles', withCallback)).toBe(withCallback)
  })

  it('does not alter patches when the current type is not the preset', () => {
    const patch = { candle: { type: 'line' }, grid: { show: false } } as unknown as DeepPartial<Styles>
    expect(completePresetExitPatch('candlestick', patch)).toBe(patch)
    expect(completePresetExitPatch('line', patch)).toBe(patch)
    // Re-applying the preset itself must stay a two-field patch.
    const presetPatch = toCoreStylePatch('hollow_candles') as unknown as DeepPartial<Styles>
    expect(completePresetExitPatch('hollow_candles', presetPatch)).toBe(presetPatch)
    // A patch that does not touch candle.type is left alone.
    const other = { grid: { show: false } } as unknown as DeepPartial<Styles>
    expect(completePresetExitPatch('hollow_candles', other)).toBe(other)
  })
})
