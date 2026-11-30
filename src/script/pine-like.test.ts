import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  PINE_LIKE_EMA_SAMPLE,
  PINE_LIKE_FIGURE_KEY,
  PINE_LIKE_LANGUAGE_VERSION,
  PINE_LIKE_LINE_COLORS,
  PINE_LIKE_RSI_SAMPLE,
  PINE_LIKE_SAMPLE,
  PINE_LIKE_SAMPLES,
  compilePineLike,
  createPineLikeIndicatorTemplate,
  createPineLikeTemplateFromSource,
  evaluateEma,
  evaluatePineLike,
  evaluateRsi,
  evaluateSma,
  parsePineLike,
  pineLikeFunctionOf,
  tokenizePineLike
} from './pine-like'
import type { PineLikePoint } from './pine-like'
import type { PineLikePlotStatement, PineLikeProgram } from './parser'

const bars = (closes: number[]): Array<{ close: number }> => closes.map(close => ({ close }))

const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length

const first = <T,>(items: T[]): T => items[0]

/** `calc` is allowed to be async by the Core type; the prototype is always sync. */
const calcPoints = (
  template: { calc: (dataList: never, indicator: never) => PineLikePoint[] | Promise<PineLikePoint[]> },
  dataList: unknown[]
): PineLikePoint[] => template.calc(dataList as never, {} as never) as PineLikePoint[]

describe('pine-like tokenizer', () => {
  it('tokenizes the fixed sample with 1-based line/column positions', () => {
    const result = tokenizePineLike(PINE_LIKE_SAMPLE)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.tokens.map(token => [token.type, token.value])).toEqual([
      ['identifier', 'indicator'],
      ['punct', '('],
      ['string', 'SMA close'],
      ['punct', ','],
      ['identifier', 'overlay'],
      ['punct', '='],
      ['identifier', 'true'],
      ['punct', ')'],
      ['identifier', 'length'],
      ['punct', '='],
      ['number', '20'],
      ['identifier', 'plot'],
      ['punct', '('],
      ['identifier', 'sma'],
      ['punct', '('],
      ['identifier', 'close'],
      ['punct', ','],
      ['identifier', 'length'],
      ['punct', ')'],
      ['punct', ')'],
      ['eof', '']
    ])
    expect(result.tokens.map(token => [token.line, token.column])).toEqual([
      [1, 1], [1, 10], [1, 11], [1, 22], [1, 24], [1, 32], [1, 34], [1, 38],
      [2, 1], [2, 8], [2, 10],
      [3, 1], [3, 5], [3, 6], [3, 9], [3, 10], [3, 15], [3, 17], [3, 23], [3, 24],
      [4, 1]
    ])
  })

  it('drops line and block comments without shifting the line counter', () => {
    const source = [
      '// header comment',
      'indicator("SMA close" /* inline */, overlay = true)',
      '/* multi',
      '   line */',
      'length = 20',
      'plot(sma(close, length)) // trailing'
    ].join('\n')
    const result = tokenizePineLike(source)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.tokens.filter(token => token.type === 'number')).toEqual([{ type: 'number', value: '20', line: 5, column: 10 }])
    const plot = result.tokens.find(token => token.value === 'plot')
    expect(plot).toEqual({ type: 'identifier', value: 'plot', line: 6, column: 1 })
  })
})

describe('pine-like parser', () => {
  it('builds the AST of the fixed sample and stamps the language version', () => {
    const result = parsePineLike(PINE_LIKE_SAMPLE)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.program).toEqual({
      kind: 'program',
      languageVersion: 1,
      statements: [
        { kind: 'indicator', title: 'SMA close', overlay: true, line: 1, column: 1 },
        { kind: 'assignment', name: 'length', value: 20, line: 2, column: 1 },
        {
          kind: 'plot',
          line: 3,
          column: 1,
          call: {
            kind: 'call',
            name: 'sma',
            line: 3,
            column: 6,
            args: [
              { kind: 'identifier', name: 'close', line: 3, column: 10 },
              { kind: 'identifier', name: 'length', line: 3, column: 17 }
            ]
          }
        }
      ]
    })
    expect(PINE_LIKE_LANGUAGE_VERSION).toBe(1)
  })

  it('keeps the SMA AST identical to v1.8.1 apart from the version stamp', () => {
    const result = parsePineLike(PINE_LIKE_SAMPLE)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const { languageVersion, ...rest } = result.program
    expect(languageVersion).toBe(1)
    expect(rest).toEqual({
      kind: 'program',
      statements: [
        { kind: 'indicator', title: 'SMA close', overlay: true, line: 1, column: 1 },
        { kind: 'assignment', name: 'length', value: 20, line: 2, column: 1 },
        {
          kind: 'plot',
          line: 3,
          column: 1,
          call: {
            kind: 'call',
            name: 'sma',
            line: 3,
            column: 6,
            args: [
              { kind: 'identifier', name: 'close', line: 3, column: 10 },
              { kind: 'identifier', name: 'length', line: 3, column: 17 }
            ]
          }
        }
      ]
    })
  })

  it('accepts the three whitelisted functions with the same AST shape', () => {
    const sources = { sma: PINE_LIKE_SAMPLE, ema: PINE_LIKE_EMA_SAMPLE, rsi: PINE_LIKE_RSI_SAMPLE }
    for (const [fn, source] of Object.entries(sources) as Array<[keyof typeof sources, string]>) {
      expect(PINE_LIKE_SAMPLES[fn]).toBe(source)
      const compiled = compilePineLike(source)
      expect(compiled.ok).toBe(true)
      if (!compiled.ok) return
      expect(compiled.program.languageVersion).toBe(1)
      expect(pineLikeFunctionOf(compiled.program)).toBe(fn)
      expect(compiled.program.statements).toHaveLength(3)
    }
  })

  it('returns a frozen program so a compiled script cannot be mutated at runtime', () => {
    const compiled = compilePineLike(PINE_LIKE_SAMPLE)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    expect(Object.isFrozen(compiled.program)).toBe(true)
    expect(Object.isFrozen(compiled.program.statements)).toBe(true)
    expect(compiled.program.statements.every(statement => Object.isFrozen(statement))).toBe(true)
    const plot = compiled.program.statements[2]
    expect(plot.kind).toBe('plot')
    if (plot.kind !== 'plot') return
    expect(Object.isFrozen(plot.call)).toBe(true)
    expect(Object.isFrozen(plot.call.args)).toBe(true)
    expect(plot.call.args.every(argument => Object.isFrozen(argument))).toBe(true)
  })

  it('compiles deterministically', () => {
    const a = compilePineLike(PINE_LIKE_SAMPLE)
    const b = compilePineLike(PINE_LIKE_SAMPLE)
    expect(a).toEqual(b)
  })

  it('produces an AST that survives a JSON round trip unchanged', () => {
    for (const source of [PINE_LIKE_SAMPLE, PINE_LIKE_EMA_SAMPLE, PINE_LIKE_RSI_SAMPLE]) {
      const compiled = compilePineLike(source)
      expect(compiled.ok).toBe(true)
      if (!compiled.ok) return
      const serialized = JSON.stringify(compiled.program)
      expect(serialized).not.toMatch(/function|=>/)
      expect(JSON.parse(serialized)).toEqual(compiled.program)
    }
  })

  const withFixed = (body: string[]): string => ['indicator("SMA close", overlay = true)', ...body].join('\n')

  /*
   * Every rejected input is asserted on `code` + `line` (and on `column` for the
   * cases whose position is the point of the test). The message is free text and
   * is deliberately not asserted.
   */
  const rejected: Array<[string, string, string, number, number | null]> = [
    ['an empty script', '', 'E_EMPTY_SCRIPT', 1, 1],
    ['whitespace only', '   \n  ', 'E_EMPTY_SCRIPT', 2, 3],
    ['comment only', '// nothing here', 'E_EMPTY_SCRIPT', 1, 16],
    ['an unterminated block comment', '/* open', 'E_UNTERMINATED_COMMENT', 1, 1],
    ['an unterminated string', 'indicator("SMA', 'E_UNTERMINATED_STRING', 1, 11],
    ['single quoted strings', "indicator('x')", 'E_UNEXPECTED_CHAR', 1, 11],
    ['an unknown character', 'indicator("x") @', 'E_UNEXPECTED_CHAR', 1, 16],
    ['a study() declaration', 'study("x")', 'E_UNSUPPORTED_FEATURE', 1, 1],
    ['a strategy() declaration', 'strategy("x")', 'E_UNSUPPORTED_FEATURE', 1, 1],
    ['plot before indicator', 'plot(sma(close, length))', 'E_INDICATOR_REQUIRED', 1, 1],
    ['a constant before indicator', 'length = 20\nplot(sma(close, length))', 'E_INDICATOR_REQUIRED', 1, 1],
    ['no plot at all', withFixed(['length = 20']), 'E_PLOT_REQUIRED', 2, null],
    ['no constant declaration', withFixed(['plot(sma(close, length))']), 'E_CONSTANT_REQUIRED', 2, 1],
    ['a zero window', withFixed(['length = 0', 'plot(sma(close, length))']), 'E_INVALID_NUMBER', 2, 10],
    ['a negative window', withFixed(['length = -5', 'plot(sma(close, length))']), 'E_INVALID_NUMBER', 2, 10],
    ['a fractional window', withFixed(['length = 2.5', 'plot(sma(close, length))']), 'E_INVALID_NUMBER', 2, 10],
    ['a window followed by letters', withFixed(['length = 20abc', 'plot(sma(close, length))']), 'E_INVALID_NUMBER', 2, 12],
    ['a window above the guard', withFixed(['length = 6000', 'plot(sma(close, length))']), 'E_INVALID_NUMBER', 2, 10],
    ['reassigning the constant', withFixed(['length = 20', 'length = 10', 'plot(sma(close, length))']), 'E_UNSUPPORTED_STATEMENT', 3, 1],
    ['declaring the constant after plot', withFixed(['plot(sma(close, length))', 'length = 20']), 'E_CONSTANT_REQUIRED', 2, 1],
    ['two plots', withFixed(['length = 20', 'plot(sma(close, length))', 'plot(sma(close, length))']), 'E_PLOT_COUNT', 4, 1],
    ['two different plots', withFixed(['length = 20', 'plot(sma(close, length))', 'plot(rsi(close, length))']), 'E_PLOT_COUNT', 4, 1],
    ['a second statement after plot', withFixed(['length = 20', 'plot(sma(close, length))', 'other = 5']), 'E_UNSUPPORTED_STATEMENT', 4, 1],
    ['an if statement', withFixed(['length = 20', 'if close > 1', 'plot(sma(close, length))']), 'E_UNSUPPORTED_FEATURE', 3, 1],
    ['a for loop', withFixed(['length = 20', 'for i = 1 to 5', 'plot(sma(close, length))']), 'E_UNSUPPORTED_FEATURE', 3, 1],
    ['another series', withFixed(['length = 20', 'plot(sma(open, length))']), 'E_UNSUPPORTED_SERIES', 3, 10],
    ['historical indexing', withFixed(['length = 20', 'plot(close[1])']), 'E_UNSUPPORTED_FEATURE', 3, 11],
    ['historical indexing inside sma', withFixed(['length = 20', 'plot(sma(close[1], length))']), 'E_UNSUPPORTED_FEATURE', 3, 15],
    ['an unknown function', withFixed(['length = 20', 'plot(wma(close, length))']), 'E_UNKNOWN_FUNCTION', 3, 6],
    ['too few arguments', withFixed(['length = 20', 'plot(sma(close))']), 'E_ARITY', 3, 6],
    ['too many arguments', withFixed(['length = 20', 'plot(sma(close, length, 5))']), 'E_ARITY', 3, 6],
    ['a literal window', withFixed(['length = 20', 'plot(sma(close, 20))']), 'E_UNSUPPORTED_ARGUMENT', 3, 6],
    ['an undefined constant in the call', withFixed(['length = 20', 'plot(sma(close, alen))']), 'E_UNDEFINED_IDENTIFIER', 3, 17],
    ['arithmetic inside the call', withFixed(['length = 20', 'plot(sma(close, length + 1))']), 'E_UNSUPPORTED_FEATURE', 3, 24],
    ['arithmetic in the constant', withFixed(['length = 20 + 1', 'plot(sma(close, length))']), 'E_UNSUPPORTED_FEATURE', 2, 13],
    ['a comparison statement', withFixed(['length = 20', 'close > 1', 'plot(sma(close, length))']), 'E_UNSUPPORTED_FEATURE', 3, 7],
    ['a non boolean overlay', 'indicator("x", overlay = 1)', 'E_UNSUPPORTED_ARGUMENT', 1, 26],
    ['an unknown indicator argument', 'indicator("x", foo = true)', 'E_UNSUPPORTED_ARGUMENT', 1, 16],
    ['a duplicated overlay', 'indicator("x", overlay = true, overlay = false)', 'E_UNSUPPORTED_ARGUMENT', 1, 32],
    ['a duplicated false overlay', 'indicator("x", overlay = false, overlay = true)', 'E_UNSUPPORTED_ARGUMENT', 1, 33],
    ['a missing closing parenthesis', 'indicator("x"', 'E_EXPECTED_TOKEN', 1, 14],
    ['plot as a constant name', withFixed(['plot = 20', 'plot(sma(close, length))']), 'E_UNSUPPORTED_STATEMENT', 2, 1],
    ['ema as a constant name', withFixed(['ema = 20', 'plot(sma(close, ema))']), 'E_UNSUPPORTED_STATEMENT', 2, 1]
  ]

  it.each(rejected)('rejects %s', (_label, source, code, line, column) => {
    const result = compilePineLike(source)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe(code)
    expect(result.error.line).toBe(line)
    if (column !== null) {
      expect(result.error.column).toBe(column)
    } else {
      expect(result.error.column).toBeGreaterThan(0)
    }
  })

  it('never treats a string literal as code', () => {
    const compiled = compilePineLike('indicator("alert(document.cookie)", overlay = true)\nlength = 2\nplot(sma(close, length))')
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const declaration = first(compiled.program.statements)
    expect(declaration).toMatchObject({ kind: 'indicator', title: 'alert(document.cookie)' })
    // The title is data; it never becomes a call site.
    expect(createPineLikeIndicatorTemplate(compiled.program).name).toBe('Pine: alert(document.cookie)')
  })

  it('rejects a host call hidden behind a statement', () => {
    const result = compilePineLike(withFixed(['length = 20', 'alert("boom")', 'plot(sma(close, length))']))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('E_UNSUPPORTED_FEATURE')
  })
})

describe('pine-like evaluator: sma', () => {
  it('leaves a null warm-up window and then matches the arithmetic mean exactly', () => {
    const closes = Array.from({ length: 25 }, (_, index) => 100 + index * 3)
    const values = evaluateSma(bars(closes), 20)
    expect(values).toHaveLength(25)
    expect(values.slice(0, 19)).toEqual(new Array(19).fill(null))
    for (let index = 19; index < 25; index++) {
      expect(values[index]).toBe(mean(closes.slice(index - 19, index + 1)))
    }
  })

  it('keeps float precision', () => {
    const closes = [0.1, 0.2, 0.3, 0.7, 1.1]
    const values = evaluateSma(bars(closes), 3)
    expect(values[2]).toBeCloseTo(mean([0.1, 0.2, 0.3]), 12)
    expect(values[4]).toBeCloseTo(mean([0.3, 0.7, 1.1]), 12)
  })

  it('returns null for every window that contains a non-finite or missing close', () => {
    const closes = [10, 12, Number.NaN, 16, 18, 20]
    const values = evaluateSma(bars(closes), 2)
    expect(values).toEqual([null, 11, null, null, 17, 19])

    const withInfinity = evaluateSma(bars([10, Number.POSITIVE_INFINITY, 14]), 2)
    expect(withInfinity).toEqual([null, null, null])

    const withHole = evaluateSma([{ close: 10 }, {}, { close: 14 }], 2)
    expect(withHole).toEqual([null, null, null])
  })

  it('returns all null when there are not enough samples', () => {
    expect(evaluateSma(bars([1, 2, 3]), 5)).toEqual([null, null, null])
    expect(evaluateSma([], 20)).toEqual([])
  })

  it('handles a window of one and a single bar', () => {
    expect(evaluateSma(bars([5, 7, 9]), 1)).toEqual([5, 7, 9])
    expect(evaluateSma(bars([42]), 1)).toEqual([42])
  })

  it('never mutates the bar list it reads', () => {
    const input = bars([1, 2, 3, 4])
    const snapshot = JSON.parse(JSON.stringify(input)) as unknown
    evaluateSma(input, 2)
    expect(input).toEqual(snapshot)
  })
})

describe('pine-like evaluator: ema', () => {
  it('seeds with the SMA of the first full window and then recurses with alpha = 2/(n+1)', () => {
    const closes = [10, 11, 12, 13, 14, 15]
    const values = evaluateEma(bars(closes), 3)
    // alpha = 0.5; seed = mean(10, 11, 12) = 11.
    expect(values).toEqual([null, null, 11, 12, 13, 14])
  })

  it('matches an independent recursion for a 20-bar window', () => {
    const closes = Array.from({ length: 30 }, (_, index) => 100 + (index % 2 === 0 ? 5 : -5) + index * 3)
    const values = evaluateEma(bars(closes), 20)
    const alpha = 2 / 21
    let expected = mean(closes.slice(0, 20))
    expect(values[19]).toBeCloseTo(expected, 10)
    for (let index = 20; index < 30; index++) {
      expected = alpha * closes[index] + (1 - alpha) * expected
      expect(values[index]).toBeCloseTo(expected, 10)
    }
    expect(values.slice(0, 19)).toEqual(new Array(19).fill(null))
  })

  it('drops the carried value on a non-finite close and re-warms a full window', () => {
    const closes = [10, 11, 12, 13, Number.NaN, 15, 16, 17]
    const values = evaluateEma(bars(closes), 3)
    expect(values).toEqual([null, null, 11, 12, null, null, null, 16])

    // Infinity, then two valid closes: the run restarts at 14 and seeds at 15.
    expect(evaluateEma(bars([10, Number.POSITIVE_INFINITY, 14, 15]), 2)).toEqual([null, null, null, 14.5])
    expect(evaluateEma([{ close: 10 }, {}, { close: 12 }], 2)).toEqual([null, null, null])
  })

  it('handles a window of one as the close series itself', () => {
    expect(evaluateEma(bars([5, 7, 9]), 1)).toEqual([5, 7, 9])
    expect(evaluateEma([], 20)).toEqual([])
    expect(evaluateEma(bars([1, 2]), 5)).toEqual([null, null])
  })

  it('never mutates the bar list it reads', () => {
    const input = bars([1, 2, 3, 4, 5, 6])
    const snapshot = JSON.parse(JSON.stringify(input)) as unknown
    evaluateEma(input, 3)
    expect(input).toEqual(snapshot)
  })
})

describe('pine-like evaluator: rsi', () => {
  it('needs window + 1 closes and starts from the mean gain/loss of the first window', () => {
    const values = evaluateRsi(bars([10, 12, 11, 10]), 2)
    // Changes +2, -1: avgGain 1, avgLoss 0.5 -> 100 - 100/(1 + 2) = 66.666...
    expect(values[0]).toBeNull()
    expect(values[1]).toBeNull()
    expect(values[2]).toBeCloseTo(200 / 3, 10)
    // Wilder update with change -1: avgGain 0.5, avgLoss 0.75 -> 40.
    expect(values[3]).toBeCloseTo(40, 10)
  })

  it('resolves the flat, all-up and all-down boundaries explicitly', () => {
    expect(evaluateRsi(bars([5, 5, 5, 5]), 2)).toEqual([null, null, 50, 50])
    expect(evaluateRsi(bars([1, 2, 3, 4]), 2)).toEqual([null, null, 100, 100])
    expect(evaluateRsi(bars([4, 3, 2, 1]), 2)).toEqual([null, null, 0, 0])
  })

  it('handles a window of one over a single change', () => {
    expect(evaluateRsi(bars([10, 12, 11]), 1)).toEqual([null, 100, 0])
    expect(evaluateRsi(bars([10]), 1)).toEqual([null])
    expect(evaluateRsi([], 20)).toEqual([])
  })

  it('stays inside 0..100 for a mixed series and matches the Wilder recursion', () => {
    const closes = Array.from({ length: 30 }, (_, index) => 100 + (index % 2 === 0 ? 5 : -5) + index * 3)
    const values = evaluateRsi(bars(closes), 20)
    expect(values.slice(0, 20)).toEqual(new Array(20).fill(null))

    let gains = 0
    let losses = 0
    for (let index = 1; index <= 20; index++) {
      const change = closes[index] - closes[index - 1]
      gains += Math.max(change, 0)
      losses += Math.max(-change, 0)
    }
    let averageGain = gains / 20
    let averageLoss = losses / 20
    const expectedFirst = 100 - 100 / (1 + averageGain / averageLoss)
    expect(values[20]).toBeCloseTo(expectedFirst, 10)

    for (let index = 21; index < 30; index++) {
      const change = closes[index] - closes[index - 1]
      averageGain = (averageGain * 19 + Math.max(change, 0)) / 20
      averageLoss = (averageLoss * 19 + Math.max(-change, 0)) / 20
      const expected = 100 - 100 / (1 + averageGain / averageLoss)
      expect(values[index]).toBeCloseTo(expected, 10)
    }
    for (const value of values) {
      if (value === null) continue
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThanOrEqual(100)
    }
  })

  it('interrupts on a non-finite close and re-warms the full window', () => {
    const values = evaluateRsi(bars([10, 11, 12, Number.NaN, 20, 21, 22]), 2)
    expect(values).toEqual([null, null, 100, null, null, null, 100])

    expect(evaluateRsi([{ close: 10 }, { close: 11 }, {}, { close: 13 }, { close: 14 }], 2))
      .toEqual([null, null, null, null, null])
  })

  it('never mutates the bar list it reads', () => {
    const input = bars([10, 12, 11, 13, 12, 15])
    const snapshot = JSON.parse(JSON.stringify(input)) as unknown
    evaluateRsi(input, 2)
    expect(input).toEqual(snapshot)
  })
})

describe('pine-like evaluator: program contract', () => {
  it('rejects a non array bar list instead of throwing', () => {
    const compiled = compilePineLike(PINE_LIKE_SAMPLE)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const result = evaluatePineLike(compiled.program, 'bars' as unknown as unknown[])
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('E_RUNTIME')
  })

  it('rejects a hand built program that is missing a statement', () => {
    const broken = { kind: 'program', languageVersion: 1, statements: [] } as unknown as PineLikeProgram
    const result = evaluatePineLike(broken, bars([1, 2, 3]))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('E_RUNTIME')
  })

  it('refuses a language version it does not know', () => {
    const compiled = compilePineLike(PINE_LIKE_SAMPLE)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const future = { ...compiled.program, languageVersion: 2 } as unknown as PineLikeProgram
    const result = evaluatePineLike(future, bars([1, 2, 3]))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('E_UNSUPPORTED_FEATURE')
    expect(result.error.message).toContain('2')

    const missing = { kind: 'program', statements: compiled.program.statements } as unknown as PineLikeProgram
    const withoutVersion = evaluatePineLike(missing, bars([1, 2, 3]))
    expect(withoutVersion.ok).toBe(false)
    if (withoutVersion.ok) return
    expect(withoutVersion.error.code).toBe('E_UNSUPPORTED_FEATURE')
  })

  it('does not reinterpret a malformed AST as an SMA template', () => {
    const compiled = compilePineLike(PINE_LIKE_EMA_SAMPLE)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return

    const malformed = JSON.parse(JSON.stringify(compiled.program)) as PineLikeProgram
    const plot = malformed.statements.find(
      (statement): statement is PineLikePlotStatement => statement.kind === 'plot'
    )
    if (plot === undefined) throw new Error('expected a plot statement')
    plot.call.name = 'unknown'
    expect(() => pineLikeFunctionOf(malformed)).toThrow('unknown')
    expect(() => createPineLikeIndicatorTemplate(malformed)).toThrow('unknown')

    const future = { ...malformed, languageVersion: 2 } as unknown as PineLikeProgram
    expect(() => createPineLikeIndicatorTemplate(future)).toThrow('version 2')
  })

  it('reports the plotted function and window next to the values', () => {
    for (const [fn, source] of Object.entries(PINE_LIKE_SAMPLES) as Array<[string, string]>) {
      const compiled = compilePineLike(source)
      expect(compiled.ok).toBe(true)
      if (!compiled.ok) return
      const result = evaluatePineLike(compiled.program, bars([1, 2, 3]))
      expect(result.ok).toBe(true)
      if (!result.ok) return
      expect(result.evaluation.fn).toBe(fn)
      expect(result.evaluation.window).toBe(20)
      expect(result.evaluation.values).toHaveLength(3)
    }
  })
})

describe('pine-like indicator template', () => {
  it('describes the prototype line without touching the chart', () => {
    const compiled = compilePineLike(PINE_LIKE_SAMPLE)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const template = createPineLikeIndicatorTemplate(compiled.program)
    expect(template.name).toBe('Pine: SMA close')
    expect(template.shortName).toBe('Pine: SMA close')
    expect(template.series).toBe('price')
    expect(template.calcParams).toEqual([20])
    expect(template.precision).toBe(2)
    expect(template.figures).toEqual([{ key: PINE_LIKE_FIGURE_KEY, title: 'Pine: ', type: 'line' }])
    expect(template.styles?.lines?.[0]?.color).toBe(PINE_LIKE_LINE_COLORS.sma)
  })

  it('gives every whitelisted function its own name and measurable colour', () => {
    const expected: Array<[string, string, string]> = [
      [PINE_LIKE_SAMPLE, 'Pine: SMA close', PINE_LIKE_LINE_COLORS.sma],
      [PINE_LIKE_EMA_SAMPLE, 'Pine: EMA close', PINE_LIKE_LINE_COLORS.ema],
      [PINE_LIKE_RSI_SAMPLE, 'Pine: RSI close', PINE_LIKE_LINE_COLORS.rsi]
    ]
    const colors = new Set<string>()
    for (const [source, name, color] of expected) {
      const compiled = compilePineLike(source)
      expect(compiled.ok).toBe(true)
      if (!compiled.ok) return
      const template = createPineLikeIndicatorTemplate(compiled.program)
      expect(template.name).toBe(name)
      expect(template.styles?.lines?.[0]?.color).toBe(color)
      expect(template.figures).toHaveLength(1)
      colors.add(color)
    }
    // Distinct colours are what lets the browser acceptance measure each line.
    expect(colors.size).toBe(3)
    expect(new Set([PINE_LIKE_LINE_COLORS.sma, PINE_LIKE_LINE_COLORS.ema, PINE_LIKE_LINE_COLORS.rsi]).size).toBe(3)
  })

  it('plots one value per bar and nothing during the warm-up', () => {
    const compiled = compilePineLike(PINE_LIKE_SAMPLE)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const template = createPineLikeIndicatorTemplate(compiled.program)
    const closes = Array.from({ length: 30 }, (_, index) => 10 + index)
    const result = calcPoints(template, bars(closes))
    expect(result).toHaveLength(30)
    expect(result.slice(0, 19).every(point => point.value === undefined)).toBe(true)
    expect(result[19].value).toBe(mean(closes.slice(0, 20)))
    expect(result[29].value).toBe(mean(closes.slice(10, 30)))
  })

  it('plots the ema and rsi samples from their own warm-up bar', () => {
    const rsiCompiled = compilePineLike(PINE_LIKE_RSI_SAMPLE)
    expect(rsiCompiled.ok).toBe(true)
    if (!rsiCompiled.ok) return
    const rsiTemplate = createPineLikeIndicatorTemplate(rsiCompiled.program)
    const closes = Array.from({ length: 30 }, (_, index) => 10 + index)
    const rsiPoints = calcPoints(rsiTemplate, bars(closes))
    expect(rsiPoints).toHaveLength(30)
    // RSI needs window + 1 closes, one bar later than the average based lines.
    expect(rsiPoints.slice(0, 20).every(point => point.value === undefined)).toBe(true)
    expect(rsiPoints[20].value).toBe(100)

    const emaCompiled = compilePineLike(PINE_LIKE_EMA_SAMPLE)
    expect(emaCompiled.ok).toBe(true)
    if (!emaCompiled.ok) return
    const emaPoints = calcPoints(createPineLikeIndicatorTemplate(emaCompiled.program), bars(closes))
    expect(emaPoints.slice(0, 19).every(point => point.value === undefined)).toBe(true)
    expect(emaPoints[19].value).toBe(mean(closes.slice(0, 20)))
    expect(emaPoints[29].value as number).not.toBe(rsiPoints[29].value)
  })

  it('drops only the windows that contain a bad close and never truncates the result', () => {
    const compiled = compilePineLike(PINE_LIKE_SAMPLE)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const template = createPineLikeIndicatorTemplate(compiled.program)
    const closes: number[] = Array.from({ length: 30 }, (_, index) => 10 + index)
    closes[24] = Number.NaN
    const result = calcPoints(template, bars(closes))
    expect(result).toHaveLength(30)
    // Bars 24 (the hole) and 25..29 (windows that include it) lose their point.
    expect(result.slice(24).every(point => point.value === undefined)).toBe(true)
    expect(result[23].value).toBe(mean(closes.slice(4, 24)))
  })

  it('returns an all-empty series when evaluation fails, never a partial line', () => {
    const compiled = compilePineLike(PINE_LIKE_SAMPLE)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const template = createPineLikeIndicatorTemplate(compiled.program)
    const result = calcPoints(template, {} as unknown[])
    // A non-array input cannot be indexed; the guard returns an empty array
    // instead of throwing inside Core's calc loop.
    expect(Array.isArray(result)).toBe(true)
    expect(result).toHaveLength(0)
  })

  it('exposes a one step helper that fails atomically', () => {
    const ok = createPineLikeTemplateFromSource(PINE_LIKE_EMA_SAMPLE)
    expect(ok.ok).toBe(true)
    if (!ok.ok) return
    expect(ok.template.name).toBe('Pine: EMA close')

    const failed = createPineLikeTemplateFromSource('indicator("x")\nlength = 0\nplot(sma(close, length))')
    expect(failed.ok).toBe(false)
    if (failed.ok) return
    expect(failed.error.code).toBe('E_INVALID_NUMBER')
    expect(failed.error.line).toBe(2)
  })
})

describe('pine-like safety surface', () => {
  const read = (file: string): string => readFileSync(resolve(__dirname, file), 'utf-8')

  it('never builds code dynamically', () => {
    for (const file of ['tokens.ts', 'parser.ts', 'evaluate.ts', 'pine-like.ts', 'index.ts']) {
      const source = read(file)
      expect(source).not.toMatch(/\beval\s*\(/)
      expect(source).not.toMatch(/new\s+Function\s*\(/)
      expect(source).not.toMatch(/setTimeout\s*\(\s*["'`]/)
    }
  })

  it('does not reach outside the module graph', () => {
    for (const file of ['tokens.ts', 'parser.ts', 'evaluate.ts', 'pine-like.ts']) {
      const source = read(file)
      const imports = [...source.matchAll(/^import\s.+from\s+'([^']+)'/gm)].map(match => match[1])
      expect(imports.every(specifier => specifier.startsWith('./') || specifier === 'klinecharts')).toBe(true)
    }
    // Only a type import may reference Core, so the prototype has no runtime
    // dependency on the chart at all.
    expect(read('pine-like.ts')).toMatch(/^import type \{ IndicatorTemplate as CoreIndicatorTemplate \} from 'klinecharts'$/m)
  })
})
