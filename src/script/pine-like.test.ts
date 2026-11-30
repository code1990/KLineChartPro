import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  PINE_LIKE_FIGURE_KEY,
  PINE_LIKE_LINE_COLOR,
  PINE_LIKE_SAMPLE,
  compilePineLike,
  createPineLikeIndicatorTemplate,
  createPineLikeTemplateFromSource,
  evaluatePineLike,
  evaluateSma,
  parsePineLike,
  tokenizePineLike
} from './pine-like'
import type { PineLikePoint } from './pine-like'
import type { PineLikeProgram } from './parser'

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
  it('builds the AST of the fixed sample', () => {
    const result = parsePineLike(PINE_LIKE_SAMPLE)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.program).toEqual({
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

  it('returns a frozen program so a compiled script cannot be mutated at runtime', () => {
    const compiled = compilePineLike(PINE_LIKE_SAMPLE)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    expect(Object.isFrozen(compiled.program)).toBe(true)
    expect(compiled.program.statements.every(statement => Object.isFrozen(statement))).toBe(true)
    const plot = compiled.program.statements[2]
    expect(plot.kind).toBe('plot')
    if (plot.kind !== 'plot') return
    expect(Object.isFrozen(plot.call)).toBe(true)
    expect(plot.call.args.every(argument => Object.isFrozen(argument))).toBe(true)
  })

  it('compiles deterministically', () => {
    const a = compilePineLike(PINE_LIKE_SAMPLE)
    const b = compilePineLike(PINE_LIKE_SAMPLE)
    expect(a).toEqual(b)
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
    ['a second statement after plot', withFixed(['length = 20', 'plot(sma(close, length))', 'other = 5']), 'E_UNSUPPORTED_STATEMENT', 4, 1],
    ['an if statement', withFixed(['length = 20', 'if close > 1', 'plot(sma(close, length))']), 'E_UNSUPPORTED_FEATURE', 3, 1],
    ['a for loop', withFixed(['length = 20', 'for i = 1 to 5', 'plot(sma(close, length))']), 'E_UNSUPPORTED_FEATURE', 3, 1],
    ['another series', withFixed(['length = 20', 'plot(sma(open, length))']), 'E_UNSUPPORTED_SERIES', 3, 10],
    ['historical indexing', withFixed(['length = 20', 'plot(close[1])']), 'E_UNSUPPORTED_FEATURE', 3, 11],
    ['historical indexing inside sma', withFixed(['length = 20', 'plot(sma(close[1], length))']), 'E_UNSUPPORTED_FEATURE', 3, 15],
    ['an unknown function', withFixed(['length = 20', 'plot(ema(close, length))']), 'E_UNKNOWN_FUNCTION', 3, 6],
    ['too few arguments', withFixed(['length = 20', 'plot(sma(close))']), 'E_ARITY', 3, 6],
    ['too many arguments', withFixed(['length = 20', 'plot(sma(close, length, 5))']), 'E_ARITY', 3, 6],
    ['a literal window', withFixed(['length = 20', 'plot(sma(close, 20))']), 'E_UNSUPPORTED_ARGUMENT', 3, 6],
    ['an undefined constant in the call', withFixed(['length = 20', 'plot(sma(close, alen))']), 'E_UNDEFINED_IDENTIFIER', 3, 17],
    ['a non boolean overlay', 'indicator("x", overlay = 1)', 'E_UNSUPPORTED_ARGUMENT', 1, 26],
    ['an unknown indicator argument', 'indicator("x", foo = true)', 'E_UNSUPPORTED_ARGUMENT', 1, 16],
    ['a duplicated overlay', 'indicator("x", overlay = true, overlay = false)', 'E_UNSUPPORTED_ARGUMENT', 1, 32],
    ['a duplicated false overlay', 'indicator("x", overlay = false, overlay = true)', 'E_UNSUPPORTED_ARGUMENT', 1, 33],
    ['a missing closing parenthesis', 'indicator("x"', 'E_EXPECTED_TOKEN', 1, 14],
    ['plot as a constant name', withFixed(['plot = 20', 'plot(sma(close, length))']), 'E_UNSUPPORTED_STATEMENT', 2, 1]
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

describe('pine-like evaluator', () => {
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
    const broken = { kind: 'program', statements: [] } as unknown as PineLikeProgram
    const result = evaluatePineLike(broken, bars([1, 2, 3]))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('E_RUNTIME')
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
    expect(template.styles?.lines?.[0]?.color).toBe(PINE_LIKE_LINE_COLOR)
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
    const ok = createPineLikeTemplateFromSource(PINE_LIKE_SAMPLE)
    expect(ok.ok).toBe(true)
    if (!ok.ok) return
    expect(ok.template.name).toBe('Pine: SMA close')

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
