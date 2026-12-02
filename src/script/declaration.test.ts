/**
 * P6: structural declaration validation and v1 migration.
 *
 * Syntax and semantics are deliberately NOT covered here: they need the
 * interpreter, which lives in the worker, so they surface as an `error` status
 * (see `runtime.test.ts`) instead of a rejected list.
 */

import { describe, expect, test } from 'vitest'

import {
  compilePineScriptDeclarations,
  fingerprintPineScriptSource,
  getPineScriptName,
  migrateLegacyPineLikeScripts,
  utf8Length
} from './declaration'
import { MAX_PINE_SCRIPTS, MAX_PINE_SCRIPT_SOURCE_BYTES } from './limits'

function declaration (overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { id: 'a', languageVersion: 6, source: '//@version=6\nplot(close)\n', visible: true, ...overrides }
}

describe('compilePineScriptDeclarations', () => {
  test('accepts a well-formed list and derives revision and name', () => {
    const result = compilePineScriptDeclarations([declaration()])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const [script] = result.scripts
    expect(script?.id).toBe('a')
    expect(script?.languageVersion).toBe(6)
    expect(script?.revision).toBe(fingerprintPineScriptSource(script?.source ?? ''))
    expect(script?.name).toContain(script?.revision ?? '')
  })

  test('an empty list is valid', () => {
    expect(compilePineScriptDeclarations([]).ok).toBe(true)
  })

  test('rejects a non-array', () => {
    const result = compilePineScriptDeclarations({})
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('E_DECLARATION')
    expect(result.error.index).toBe(-1)
  })

  test('rejects version 1: the legacy field goes through migration instead', () => {
    const result = compilePineScriptDeclarations([declaration({ languageVersion: 1 })])
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.index).toBe(0)
  })

  test('rejects an invalid id and reports the index', () => {
    const result = compilePineScriptDeclarations([declaration(), declaration({ id: 'has space' })])
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.index).toBe(1)
  })

  test('rejects a duplicate id within one list', () => {
    const result = compilePineScriptDeclarations([declaration(), declaration()])
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.message).toContain('more than once')
  })

  test('rejects a source above the byte limit, measured in UTF-8', () => {
    const ascii = 'a'.repeat(MAX_PINE_SCRIPT_SOURCE_BYTES)
    expect(compilePineScriptDeclarations([declaration({ source: ascii })]).ok).toBe(true)
    expect(compilePineScriptDeclarations([declaration({ source: `${ascii}a` })]).ok).toBe(false)
    // 6 000 code units is 18 000 bytes: a `length` check would have let it pass.
    const wide = '中'.repeat(6000)
    expect(wide.length).toBeLessThan(MAX_PINE_SCRIPT_SOURCE_BYTES)
    const result = compilePineScriptDeclarations([declaration({ source: wide })])
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('E_DECLARATION_SOURCE')
  })

  test('rejects more scripts than the chart accepts', () => {
    const list = Array.from({ length: MAX_PINE_SCRIPTS + 1 }, (_, index) => declaration({ id: `s${index}` }))
    const result = compilePineScriptDeclarations(list)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('E_DECLARATION_LIMIT')
  })

  test('does not parse: a syntactically broken source still compiles', () => {
    const result = compilePineScriptDeclarations([declaration({ source: 'not pine at all' })])
    expect(result.ok).toBe(true)
  })
})

describe('derived keys', () => {
  test('a changed source changes the registration key', () => {
    const one = compilePineScriptDeclarations([declaration({ source: '//@version=6\nplot(close)\n' })])
    const two = compilePineScriptDeclarations([declaration({ source: '//@version=6\nplot(open)\n' })])
    expect(one.ok && two.ok).toBe(true)
    if (!one.ok || !two.ok) return
    expect(one.scripts[0]?.name).not.toBe(two.scripts[0]?.name)
  })

  test('the name carries id and revision', () => {
    expect(getPineScriptName('abc', 'deadbeef')).toContain('abc')
    expect(getPineScriptName('abc', 'deadbeef')).toContain('deadbeef')
  })

  test('utf8Length counts bytes, not code units', () => {
    expect(utf8Length('abc')).toBe(3)
    expect(utf8Length('中')).toBe(3)
    expect('中'.length).toBe(1)
  })
})

describe('migrateLegacyPineLikeScripts', () => {
  const legacy = (source: string, id = 'old'): Record<string, unknown> => ({ id, languageVersion: 1, source, visible: true })

  test('rewrites sma and ema into the approved whitelist', () => {
    const sma = migrateLegacyPineLikeScripts([legacy('indicator("SMA close", overlay = true)\nlength = 20\nplot(sma(close, length))\n')])
    expect(sma.migrated).toBe(1)
    expect(sma.rejected).toBe(0)
    expect(sma.declarations[0]?.source).toContain('//@version=6')
    expect(sma.declarations[0]?.source).toContain('plot(ta.sma(close, length))')
    expect(sma.declarations[0]?.languageVersion).toBe(6)

    const ema = migrateLegacyPineLikeScripts([legacy('indicator("EMA")\nlength = 9\nplot(ema(close, 9))\n')])
    expect(ema.declarations[0]?.source).toContain('plot(ta.ema(close, 9))')
  })

  test('keeps the original source when rsi has no Pine v6 equivalent', () => {
    const source = 'indicator("RSI close", overlay = true)\nlength = 20\nplot(rsi(close, length))\n'
    const migrated = migrateLegacyPineLikeScripts([legacy(source, 'rsi-1')])
    expect(migrated.migrated).toBe(0)
    expect(migrated.rejected).toBe(1)
    // The source is preserved on purpose: the worker reports a positioned
    // diagnostic instead of the script silently disappearing.
    expect(migrated.declarations[0]?.source).toBe(source)
    expect(migrated.declarations[0]?.id).toBe('rsi-1')
  })

  test('a shape the rewriter does not recognise is kept, not dropped', () => {
    const migrated = migrateLegacyPineLikeScripts([legacy('plot(1)\n', 'odd')])
    expect(migrated.declarations).toHaveLength(1)
    expect(migrated.rejected).toBe(1)
  })

  test('a non-array migrates to an empty list', () => {
    expect(migrateLegacyPineLikeScripts(null).declarations).toEqual([])
    expect(migrateLegacyPineLikeScripts([null, 1, 'x']).declarations).toEqual([])
  })
})
