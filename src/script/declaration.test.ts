import { describe, expect, it } from 'vitest'

import {
  compilePineLikeDeclarations,
  fingerprintPineLikeSource,
  getPineLikeScriptName,
  toPineLikeDeclaration,
  type PineLikeScriptDeclaration
} from './declaration'
import { MAX_PINE_LIKE_SCRIPTS, MAX_PINE_LIKE_SOURCE_BYTES } from './limits'

const SMA = ['indicator("SMA close", overlay = true)', 'length = 20', 'plot(sma(close, length))', ''].join('\n')
const EMA = ['indicator("EMA close", overlay = true)', 'length = 20', 'plot(ema(close, length))', ''].join('\n')

const declaration = (overrides: Partial<PineLikeScriptDeclaration> = {}): PineLikeScriptDeclaration => ({
  id: 'sma',
  languageVersion: 1,
  source: SMA,
  visible: true,
  ...overrides
})

describe('compilePineLikeDeclarations', () => {
  it('derives the registration key from the prefix, the version, the id and the source fingerprint', () => {
    const result = compilePineLikeDeclarations([declaration()])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const [script] = result.scripts
    expect(script.name).toBe(getPineLikeScriptName('sma', fingerprintPineLikeSource(SMA)))
    expect(script.name.startsWith('__pro_pine_like_v1_sma_')).toBe(true)
    expect(script.title).toBe('SMA close')
    expect(script.fn).toBe('sma')
    expect(script.revision).toBe(fingerprintPineLikeSource(SMA))
  })

  it('keeps the parsed title out of the key and turns a changed source into a new key', () => {
    const first = compilePineLikeDeclarations([declaration()])
    const second = compilePineLikeDeclarations([declaration({ source: EMA })])
    if (!first.ok || !second.ok) throw new Error('expected both declarations to compile')
    // Same title would still be different sources.
    expect(second.scripts[0].title).toBe('EMA close')
    expect(second.scripts[0].name).not.toBe(first.scripts[0].name)
    expect(second.scripts[0].revision).not.toBe(first.scripts[0].revision)
  })

  it('accepts eight scripts and rejects the ninth', () => {
    const eight = Array.from({ length: MAX_PINE_LIKE_SCRIPTS }, (_, index) => declaration({ id: `s${index}` }))
    expect(compilePineLikeDeclarations(eight).ok).toBe(true)
    const ninth = compilePineLikeDeclarations([...eight, declaration({ id: 's9' })])
    expect(ninth.ok).toBe(false)
    if (ninth.ok) return
    expect(ninth.error.code).toBe('E_DECLARATION_LIMIT')
    expect(ninth.error.index).toBe(-1)
  })

  it('rejects ids outside the ASCII allow-list', () => {
    for (const id of ['', ' has space', 'a'.repeat(65), '中文', 'a.b', 12 as unknown as string]) {
      const result = compilePineLikeDeclarations([declaration({ id })])
      expect(result.ok).toBe(false)
      if (result.ok) continue
      expect(result.error.code).toBe('E_DECLARATION')
      expect(result.error.index).toBe(0)
    }
  })

  it('accepts the allow-listed characters and a 64 character id', () => {
    const id = 'a'.repeat(64)
    expect(compilePineLikeDeclarations([declaration({ id })]).ok).toBe(true)
    expect(compilePineLikeDeclarations([declaration({ id: 'A-z_0-9' })]).ok).toBe(true)
  })

  it('rejects duplicate ids', () => {
    const result = compilePineLikeDeclarations([declaration(), declaration({ source: EMA })])
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.message).toContain('more than once')
    expect(result.error.index).toBe(1)
  })

  it('measures the source limit in bytes, not characters', () => {
    // 8192 ASCII bytes are accepted; a multibyte source of the same length is not.
    const padded = `${SMA}${'x'.repeat(MAX_PINE_LIKE_SOURCE_BYTES - SMA.length)}`
    expect(new TextEncoder().encode(padded).length).toBe(MAX_PINE_LIKE_SOURCE_BYTES)
    // The padded text no longer parses, but the size check passes first.
    const oversized = compilePineLikeDeclarations([declaration({ source: `${SMA}${'x'.repeat(MAX_PINE_LIKE_SOURCE_BYTES)}` })])
    expect(oversized.ok).toBe(false)
    if (oversized.ok) return
    expect(oversized.error.code).toBe('E_DECLARATION_SOURCE')
    const multibyte = compilePineLikeDeclarations([declaration({ source: `${SMA}${'中'.repeat(MAX_PINE_LIKE_SOURCE_BYTES / 2)}` })])
    expect(multibyte.ok).toBe(false)
    if (multibyte.ok) return
    expect(multibyte.error.code).toBe('E_DECLARATION_SOURCE')
  })

  it('rejects an unknown language version, a bad visibility flag and a non-array input', () => {
    const version = compilePineLikeDeclarations([declaration({ languageVersion: 2 as unknown as 1 })])
    expect(version.ok).toBe(false)
    if (!version.ok) expect(version.error.message).toContain('language version 1')
    const visible = compilePineLikeDeclarations([declaration({ visible: 'yes' as unknown as boolean })])
    expect(visible.ok).toBe(false)
    const list = compilePineLikeDeclarations({ pineLikeScripts: [] })
    expect(list.ok).toBe(false)
    if (!list.ok) expect(list.error.index).toBe(-1)
  })

  it('reports the parser position of an invalid source instead of accepting a prefix', () => {
    const result = compilePineLikeDeclarations([declaration({ source: 'indicator("x")\nlength = 20\nplot(wma(close, length))' })])
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('E_DECLARATION_PARSE')
    expect(result.error.message).toContain('E_UNKNOWN_FUNCTION')
    expect(result.error.message).toContain('line 3')
  })

  it('keeps the declaration free of compiled artifacts', () => {
    const result = compilePineLikeDeclarations([declaration()])
    if (!result.ok) throw new Error('expected a compiled script')
    const copy = toPineLikeDeclaration(result.scripts[0])
    expect(Object.keys(copy).sort()).toEqual(['id', 'languageVersion', 'source', 'visible'])
    expect(JSON.parse(JSON.stringify(copy))).toEqual(copy)
  })
})

describe('fingerprintPineLikeSource', () => {
  it('is stable for equal text and changes with the text', () => {
    expect(fingerprintPineLikeSource(SMA)).toBe(fingerprintPineLikeSource(SMA))
    expect(fingerprintPineLikeSource(SMA)).not.toBe(fingerprintPineLikeSource(`${SMA}\n`))
    expect(fingerprintPineLikeSource('')).toMatch(/^[0-9a-f]{16}$/)
  })
})
