/**
 * P6: the local limits must never drift from the interpreter's.
 *
 * The runtime keeps its own copy so the main-thread bundle carries no
 * interpreter code, which is only safe while a test proves the numbers are the
 * same ones the worker enforces.
 */

import { describe, expect, test } from 'vitest'

import { WORKER_LIMITS } from 'pine-script-ts'

import {
  MAX_PINE_SCRIPT_BARS,
  MAX_PINE_SCRIPT_PLOTS,
  MAX_PINE_SCRIPT_SOURCE_BYTES,
  MAX_PINE_SCRIPT_STATEMENTS,
  MAX_PINE_SCRIPTS,
  PINE_SCRIPT_LANGUAGE_VERSION,
  PINE_SCRIPT_TIMEOUT_MS,
  plotColor,
  plotFigureKey
} from './limits'

describe('limits mirror pine-script-ts', () => {
  test('every enforceable limit is the interpreter value', () => {
    expect(MAX_PINE_SCRIPT_SOURCE_BYTES).toBe(WORKER_LIMITS.sourceBytes)
    expect(MAX_PINE_SCRIPT_BARS).toBe(WORKER_LIMITS.bars)
    expect(MAX_PINE_SCRIPT_STATEMENTS).toBe(WORKER_LIMITS.statements)
    expect(MAX_PINE_SCRIPT_PLOTS).toBe(WORKER_LIMITS.plots)
    expect(PINE_SCRIPT_TIMEOUT_MS).toBe(WORKER_LIMITS.timeoutMs)
  })

  test('the language version is the one the interpreter implements', () => {
    expect(PINE_SCRIPT_LANGUAGE_VERSION).toBe(6)
  })

  test('scripts per chart stays at four so plots stay readable', () => {
    expect(MAX_PINE_SCRIPTS).toBe(4)
    expect(MAX_PINE_SCRIPTS * MAX_PINE_SCRIPT_PLOTS).toBe(128)
  })
})

describe('plot slots', () => {
  test('figure keys are stable and distinct', () => {
    expect(plotFigureKey(0)).toBe('plot0')
    expect(plotFigureKey(3)).toBe('plot3')
  })

  test('colours wrap instead of returning undefined', () => {
    expect(plotColor(0)).toMatch(/^#[0-9A-F]{6}$/i)
    expect(plotColor(8)).toBe(plotColor(0))
    expect(plotColor(1001)).toMatch(/^#[0-9A-F]{6}$/i)
  })
})
