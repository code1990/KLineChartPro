/**
 * v1.8.2 Pine-like language, version 1: recursive-descent parser.
 *
 * The grammar is fixed and versioned on purpose. A script is exactly:
 *
 *     indicator("<title>", overlay = true)   // overlay is optional
 *     <constant> = <positive integer>
 *     plot(<fn>(close, <constant>))          // fn is sma, ema or rsi
 *
 * Anything beyond that shape is rejected with a deterministic error, never
 * "best effort" parsed: a half understood script must not reach the chart.
 *
 * The parser is a pure function over tokens. It keeps every identifier it sees
 * unresolved (the AST stores names, not values), so name resolution happens once
 * in the evaluator and an unknown name is reported exactly once.
 */

import { PINE_LIKE_LANGUAGE_VERSION } from './limits'
import { createPineLikeError, tokenizePineLike, type PineLikeError, type PineLikeToken } from './tokens'

export interface PineLikeIdentifier {
  kind: 'identifier'
  name: string
  line: number
  column: number
}

export interface PineLikeNumber {
  kind: 'number'
  value: number
  line: number
  column: number
}

export interface PineLikeString {
  kind: 'string'
  value: string
  line: number
  column: number
}

export interface PineLikeBoolean {
  kind: 'boolean'
  value: boolean
  line: number
  column: number
}

export type PineLikeExpression = PineLikeIdentifier | PineLikeNumber | PineLikeString | PineLikeBoolean

export interface PineLikeCall {
  kind: 'call'
  name: string
  args: PineLikeExpression[]
  line: number
  column: number
}

export interface PineLikeIndicatorStatement {
  kind: 'indicator'
  title: string
  overlay: boolean
  line: number
  column: number
}

export interface PineLikeAssignmentStatement {
  kind: 'assignment'
  name: string
  value: number
  line: number
  column: number
}

export interface PineLikePlotStatement {
  kind: 'plot'
  call: PineLikeCall
  line: number
  column: number
}

export type PineLikeStatement =
  | PineLikeIndicatorStatement
  | PineLikeAssignmentStatement
  | PineLikePlotStatement

export interface PineLikeProgram {
  kind: 'program'
  /**
   * Version of the language contract this AST was produced for. v1 is the only
   * version that exists; the evaluator refuses anything else instead of guessing
   * at semantics it does not know.
   */
  languageVersion: typeof PINE_LIKE_LANGUAGE_VERSION
  statements: PineLikeStatement[]
}

export type PineLikeParseResult =
  | { ok: true, program: PineLikeProgram }
  | { ok: false, error: PineLikeError }

/** Bumped only when the accepted grammar or the numeric semantics change. */
export { PINE_LIKE_LANGUAGE_VERSION }

/** The v1 function whitelist. Anything else is `E_UNKNOWN_FUNCTION`. */
export type PineLikeFunctionName = 'sma' | 'ema' | 'rsi'

export const SUPPORTED_FUNCTIONS: readonly PineLikeFunctionName[] = ['sma', 'ema', 'rsi']

/**
 * Only the `close` series exists in v1. Used to produce a precise error
 * (`E_UNSUPPORTED_SERIES`) instead of a generic "unsupported".
 */
export const SUPPORTED_SERIES = ['close'] as const

/** Identifiers that resolve to a known-but-unimplemented Pine concept. */
const UNSUPPORTED_KEYWORDS = new Set([
  'strategy', 'study', 'library', 'import', 'if', 'else', 'for', 'while', 'switch',
  'var', 'varip', 'type', 'method', 'export', 'input', 'plotshape', 'plotchar',
  'fill', 'bgcolor', 'barcolor', 'hline', 'request', 'alert', 'alertcondition',
  'array', 'matrix', 'map', 'na', 'int', 'float', 'bool', 'string', 'series'
])

/** Names a constant may not take, so `plot(...)` stays unambiguous. */
const RESERVED_NAMES = new Set<string>(['indicator', 'plot', ...SUPPORTED_FUNCTIONS])

/**
 * Operators are lexed (so the message can name the construct) but never parsed:
 * v1 has no arithmetic or comparison expressions.
 */
const OPERATOR_PUNCTUATION = new Set(['+', '-', '*', '/', '%', '<', '>', '!', '?', '&', '|'])

/** Resource guard: a window longer than this is rejected instead of computed. */
export const MAX_WINDOW_LENGTH = 5000

class ParseFailure extends Error {
  constructor (readonly detail: PineLikeError) {
    super(detail.message)
    this.name = 'ParseFailure'
  }
}

function fail (token: PineLikeToken, code: PineLikeError['code'], message: string): never {
  throw new ParseFailure(createPineLikeError(code, message, token.line, token.column))
}

export function parsePineLike (source: unknown): PineLikeParseResult {
  const tokenized = tokenizePineLike(source)
  if (!tokenized.ok) {
    return { ok: false, error: tokenized.error }
  }

  const tokens = tokenized.tokens
  let cursor = 0

  const peek = (offset = 0): PineLikeToken => tokens[Math.min(cursor + offset, tokens.length - 1)]
  const atEnd = (): boolean => peek().type === 'eof'
  const advance = (): PineLikeToken => {
    const token = peek()
    if (cursor < tokens.length - 1) cursor++
    return token
  }
  const isPunct = (token: PineLikeToken, value: string): boolean => token.type === 'punct' && token.value === value
  const isIdentifier = (token: PineLikeToken, value?: string): boolean =>
    token.type === 'identifier' && (value === undefined || token.value === value)

  const expectPunct = (value: string, description: string): PineLikeToken => {
    const token = peek()
    if (!isPunct(token, value)) {
      fail(token, 'E_EXPECTED_TOKEN', `Expected ${description} ("${value}").`)
    }
    return advance()
  }

  const parsePositiveInteger = (): PineLikeNumber => {
    const token = peek()
    if (isPunct(token, '-')) {
      fail(token, 'E_INVALID_NUMBER', 'Negative numbers are not supported.')
    }
    if (token.type !== 'number') {
      fail(token, 'E_EXPECTED_TOKEN', 'Expected a numeric constant.')
    }
    advance()
    const value = Number(token.value)
    if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) {
      fail(token, 'E_INVALID_NUMBER', `"${token.value}" is not a positive integer.`)
    }
    if (value > MAX_WINDOW_LENGTH) {
      fail(token, 'E_INVALID_NUMBER', `The window must not exceed ${MAX_WINDOW_LENGTH}.`)
    }
    return { kind: 'number', value, line: token.line, column: token.column }
  }

  const parseExpression = (): PineLikeExpression => {
    const token = peek()
    if (token.type === 'number') {
      advance()
      return { kind: 'number', value: Number(token.value), line: token.line, column: token.column }
    }
    if (token.type === 'string') {
      advance()
      return { kind: 'string', value: token.value, line: token.line, column: token.column }
    }
    if (token.type === 'identifier') {
      if (token.value === 'true' || token.value === 'false') {
        advance()
        return { kind: 'boolean', value: token.value === 'true', line: token.line, column: token.column }
      }
      if (UNSUPPORTED_KEYWORDS.has(token.value)) {
        fail(token, 'E_UNSUPPORTED_FEATURE', `"${token.value}" is not supported by this prototype.`)
      }
      advance()
      return { kind: 'identifier', name: token.value, line: token.line, column: token.column }
    }
    if (isPunct(token, '[')) {
      fail(token, 'E_UNSUPPORTED_FEATURE', 'Historical indexing such as `close[1]` is not supported.')
    }
    if (token.type === 'punct' && OPERATOR_PUNCTUATION.has(token.value)) {
      fail(token, 'E_UNSUPPORTED_FEATURE', `The operator "${token.value}" is not supported; v1 has no expressions.`)
    }
    return fail(token, 'E_EXPECTED_TOKEN', 'Expected an expression.')
  }

  const parseIndicator = (): PineLikeIndicatorStatement => {
    const token = advance()
    if (!isIdentifier(token, 'indicator')) {
      if (UNSUPPORTED_KEYWORDS.has(token.value)) {
        fail(token, 'E_UNSUPPORTED_FEATURE', `"${token.value}" is not supported by this prototype.`)
      }
      fail(token, 'E_INDICATOR_REQUIRED', 'The script must start with an indicator(...) declaration.')
    }
    expectPunct('(', 'an opening parenthesis')

    const titleToken = peek()
    if (titleToken.type !== 'string') {
      fail(titleToken, 'E_EXPECTED_TOKEN', 'The indicator title must be a double-quoted string.')
    }
    advance()
    if (titleToken.value.trim().length === 0) {
      fail(titleToken, 'E_UNSUPPORTED_ARGUMENT', 'The indicator title must not be empty.')
    }

    let overlay = false
    let hasOverlay = false
    while (isPunct(peek(), ',')) {
      advance()
      const nameToken = peek()
      if (nameToken.type !== 'identifier') {
        fail(nameToken, 'E_EXPECTED_TOKEN', 'Expected an argument name.')
      }
      advance()
      if (nameToken.value !== 'overlay') {
        fail(nameToken, 'E_UNSUPPORTED_ARGUMENT', `"${nameToken.value}" is not a supported indicator argument.`)
      }
      if (hasOverlay) {
        fail(nameToken, 'E_UNSUPPORTED_ARGUMENT', '"overlay" is declared more than once.')
      }
      expectPunct('=', 'an equals sign')
      const valueToken = peek()
      if (!isIdentifier(valueToken) || (valueToken.value !== 'true' && valueToken.value !== 'false')) {
        fail(valueToken, 'E_UNSUPPORTED_ARGUMENT', '"overlay" only accepts true or false.')
      }
      advance()
      overlay = valueToken.value === 'true'
      hasOverlay = true
    }

    expectPunct(')', 'a closing parenthesis')
    return { kind: 'indicator', title: titleToken.value, overlay, line: token.line, column: token.column }
  }

  const parseAssignment = (): PineLikeAssignmentStatement => {
    const nameToken = advance()
    if (RESERVED_NAMES.has(nameToken.value)) {
      fail(nameToken, 'E_UNSUPPORTED_STATEMENT', `"${nameToken.value}" cannot be used as a constant name.`)
    }
    expectPunct('=', 'an equals sign')
    const value = parsePositiveInteger()
    return { kind: 'assignment', name: nameToken.value, value: value.value, line: nameToken.line, column: nameToken.column }
  }

  const parsePlot = (): PineLikePlotStatement => {
    const token = advance()
    expectPunct('(', 'an opening parenthesis')
    if (!isIdentifier(peek())) {
      fail(peek(), 'E_EXPECTED_TOKEN', 'Expected a function call inside plot().')
    }
    const calleeToken = advance()
    // `plot(close[1])`: the bracket directly after the name is the historical
    // index operator, which the prototype rejects before arity or naming errors.
    if (isPunct(peek(), '[')) {
      fail(peek(), 'E_UNSUPPORTED_FEATURE', 'Historical indexing such as `close[1]` is not supported.')
    }
    if (!(SUPPORTED_FUNCTIONS as readonly string[]).includes(calleeToken.value)) {
      if (UNSUPPORTED_KEYWORDS.has(calleeToken.value)) {
        fail(calleeToken, 'E_UNSUPPORTED_FEATURE', `"${calleeToken.value}" is not supported by this prototype.`)
      }
      fail(
        calleeToken,
        'E_UNKNOWN_FUNCTION',
        `Unknown function "${calleeToken.value}". Allowed functions are ${SUPPORTED_FUNCTIONS.map(name => `${name}()`).join(', ')}.`
      )
    }

    expectPunct('(', 'an opening parenthesis')
    const args: PineLikeExpression[] = []
    if (!isPunct(peek(), ')')) {
      args.push(parseExpression())
      while (isPunct(peek(), ',')) {
        advance()
        args.push(parseExpression())
      }
    }
    // `close[1]` lands here: the index bracket follows the first argument.
    if (isPunct(peek(), '[')) {
      fail(peek(), 'E_UNSUPPORTED_FEATURE', 'Historical indexing such as `close[1]` is not supported.')
    }
    // `length + 1` lands here too: the argument itself parsed, the operator did not.
    if (peek().type === 'punct' && OPERATOR_PUNCTUATION.has(peek().value)) {
      fail(peek(), 'E_UNSUPPORTED_FEATURE', `The operator "${peek().value}" is not supported; v1 has no expressions.`)
    }
    expectPunct(')', 'a closing parenthesis')

    if (args.length !== 2) {
      fail(calleeToken, 'E_ARITY', `${calleeToken.value}() takes exactly two arguments: ${calleeToken.value}(close, window).`)
    }
    const seriesArgument = args[0]
    const windowArgument = args[1]
    if (seriesArgument.kind !== 'identifier' || !(SUPPORTED_SERIES as readonly string[]).includes(seriesArgument.name)) {
      const token = seriesArgument.kind === 'identifier'
        ? { type: 'identifier' as const, value: seriesArgument.name, line: seriesArgument.line, column: seriesArgument.column }
        : { type: 'eof' as const, value: '', line: seriesArgument.line, column: seriesArgument.column }
      fail(token, 'E_UNSUPPORTED_SERIES', 'Only the close series is available as the first argument of the indicator function.')
    }
    if (windowArgument.kind !== 'identifier') {
      fail(calleeToken, 'E_UNSUPPORTED_ARGUMENT', 'The window must be the declared constant, not a literal.')
    }

    expectPunct(')', 'a closing parenthesis')
    return {
      kind: 'plot',
      call: { kind: 'call', name: calleeToken.value, args, line: calleeToken.line, column: calleeToken.column },
      line: token.line,
      column: token.column
    }
  }

  const parse = (): PineLikeProgram => {
    if (atEnd()) {
      fail(peek(), 'E_EMPTY_SCRIPT', 'The script is empty.')
    }

    const statements: PineLikeStatement[] = [parseIndicator()]
    let assignment: PineLikeAssignmentStatement | null = null
    let plot: PineLikePlotStatement | null = null

    while (!atEnd()) {
      const token = peek()

      // Assignment wins over `plot(...)` so `plot = 20` reports "reserved name"
      // instead of a confusing "constant required".
      if (token.type === 'identifier' && isPunct(peek(1), '=')) {
        if (plot !== null) {
          fail(token, 'E_UNSUPPORTED_STATEMENT', 'The constant declaration must come before plot(...).')
        }
        if (assignment !== null) {
          fail(token, 'E_UNSUPPORTED_STATEMENT', 'Only one constant declaration is supported; reassignment is not.')
        }
        assignment = parseAssignment()
        statements.push(assignment)
        continue
      }

      if (isIdentifier(token, 'plot')) {
        if (plot !== null) {
          fail(token, 'E_PLOT_COUNT', 'Exactly one plot(...) statement is supported.')
        }
        if (assignment === null) {
          fail(token, 'E_CONSTANT_REQUIRED', 'Declare one positive integer constant before plot(...).')
        }
        plot = parsePlot()
        statements.push(plot)
        continue
      }

      if (token.type === 'identifier' && UNSUPPORTED_KEYWORDS.has(token.value)) {
        fail(token, 'E_UNSUPPORTED_FEATURE', `"${token.value}" is not supported by this prototype.`)
      }

      if (isPunct(token, '[')) {
        fail(token, 'E_UNSUPPORTED_FEATURE', 'Historical indexing such as `close[1]` is not supported.')
      }

      if (token.type === 'punct' && OPERATOR_PUNCTUATION.has(token.value)) {
        fail(token, 'E_UNSUPPORTED_FEATURE', `The operator "${token.value}" is not supported; v1 has no expressions.`)
      }

      // `close > 1` starts like a statement; the operator right after the name
      // is what makes it an expression, so name that construct.
      const next = peek(1)
      if (token.type === 'identifier' && next.type === 'punct' && OPERATOR_PUNCTUATION.has(next.value)) {
        fail(next, 'E_UNSUPPORTED_FEATURE', `The operator "${next.value}" is not supported; v1 has no expressions.`)
      }

      fail(token, 'E_UNSUPPORTED_STATEMENT', `Unexpected token "${token.value}".`)
    }

    if (plot === null) {
      fail(peek(), 'E_PLOT_REQUIRED', 'Exactly one plot(...) statement is required.')
    }
    if (assignment === null) {
      fail(peek(), 'E_CONSTANT_REQUIRED', 'Declare one positive integer constant before plot(...).')
    }

    const windowArgument = plot.call.args[1]
    if (windowArgument.kind !== 'identifier') {
      // Unreachable after parsePlot(); kept so the narrowing is local and the
      // name comparison below cannot read a non-identifier node.
      fail(peek(), 'E_UNSUPPORTED_ARGUMENT', 'The window must be the declared constant.')
    }
    if (windowArgument.name !== assignment.name) {
      fail(
        { type: 'identifier', value: windowArgument.name, line: windowArgument.line, column: windowArgument.column },
        'E_UNDEFINED_IDENTIFIER',
        `"${windowArgument.name}" is not declared; expected "${assignment.name}".`
      )
    }

    return { kind: 'program', languageVersion: PINE_LIKE_LANGUAGE_VERSION, statements }
  }

  try {
    return { ok: true, program: parse() }
  } catch (error) {
    if (error instanceof ParseFailure) {
      return { ok: false, error: error.detail }
    }
    throw error
  }
}
