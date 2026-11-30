/**
 * v1.8.1 prototype: tokenizer for the self-hosted Pine-like language.
 *
 * The prototype evaluates one fixed, read-only sample, so the lexical surface is
 * deliberately tiny: identifiers, integer/simple decimal numbers, double-quoted
 * strings, a closed punctuation set and EOF. Nothing here can produce code that
 * is later executed — the tokens are pure data, and every failure is returned as
 * a deterministic `{ code, message, line, column }` object instead of a throw.
 *
 * Positions are 1-based and count UTF-16 code units from the start of the line,
 * so `line`/`column` are directly usable by an editor gutter later on.
 */

export type PineLikeErrorCode =
  | 'E_INVALID_SOURCE'
  | 'E_EMPTY_SCRIPT'
  | 'E_UNEXPECTED_CHAR'
  | 'E_UNTERMINATED_STRING'
  | 'E_UNTERMINATED_COMMENT'
  | 'E_INVALID_NUMBER'
  | 'E_INDICATOR_REQUIRED'
  | 'E_EXPECTED_TOKEN'
  | 'E_UNSUPPORTED_ARGUMENT'
  | 'E_UNSUPPORTED_STATEMENT'
  | 'E_UNSUPPORTED_FEATURE'
  | 'E_UNSUPPORTED_SERIES'
  | 'E_UNKNOWN_FUNCTION'
  | 'E_UNDEFINED_IDENTIFIER'
  | 'E_ARITY'
  | 'E_CONSTANT_REQUIRED'
  | 'E_PLOT_REQUIRED'
  | 'E_PLOT_COUNT'
  | 'E_TRAILING_INPUT'
  | 'E_RUNTIME'

export interface PineLikeError {
  /** Stable, assertable code. Never contains a rendered position. */
  code: PineLikeErrorCode
  /** Human readable detail; not part of the assertion contract. */
  message: string
  line: number
  column: number
}

export function createPineLikeError (
  code: PineLikeErrorCode,
  message: string,
  line: number,
  column: number
): PineLikeError {
  return { code, message, line, column }
}

export type PineLikeTokenType = 'identifier' | 'number' | 'string' | 'punct' | 'eof'

export interface PineLikeToken {
  type: PineLikeTokenType
  /** Decoded string value, or the raw source text for the other kinds. */
  value: string
  line: number
  column: number
}

export type PineLikeTokenizeResult =
  | { ok: true, tokens: PineLikeToken[] }
  | { ok: false, error: PineLikeError }

/**
 * The punctuation the lexer accepts. Anything the parser does not understand is
 * rejected with `E_UNSUPPORTED_FEATURE` so the message can name the construct
 * (`close[1]`, `a + b`, ...) instead of a bare "unexpected character".
 */
const PUNCTUATION = '()[]{},=.;:+-*/<>!?%&|'

function isDigit (char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9'
}

function isIdentifierStart (char: string | undefined): boolean {
  return char !== undefined &&
    ((char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z') || char === '_')
}

function isIdentifierPart (char: string | undefined): boolean {
  return isIdentifierStart(char) || isDigit(char)
}

export function tokenizePineLike (source: unknown): PineLikeTokenizeResult {
  if (typeof source !== 'string') {
    return { ok: false, error: createPineLikeError('E_INVALID_SOURCE', 'The script source must be a string.', 1, 1) }
  }

  const tokens: PineLikeToken[] = []
  const length = source.length
  let index = 0
  let line = 1
  let column = 1

  const current = (offset = 0): string | undefined => source[index + offset]

  while (index < length) {
    const char = current() as string

    if (char === '\n') {
      index++
      line++
      column = 1
      continue
    }

    if (char === ' ' || char === '\t' || char === '\r') {
      index++
      column++
      continue
    }

    // Line comment: runs to the end of the line and is dropped entirely, so a
    // commented-out statement can never contribute a token.
    if (char === '/' && current(1) === '/') {
      while (index < length && source[index] !== '\n') {
        index++
        column++
      }
      continue
    }

    // Block comment: tracked so multi-line comments keep the line counter honest.
    if (char === '/' && current(1) === '*') {
      const startLine = line
      const startColumn = column
      index += 2
      column += 2
      let closed = false
      while (index < length) {
        if (source[index] === '*' && source[index + 1] === '/') {
          index += 2
          column += 2
          closed = true
          break
        }
        if (source[index] === '\n') {
          index++
          line++
          column = 1
        } else {
          index++
          column++
        }
      }
      if (!closed) {
        return { ok: false, error: createPineLikeError('E_UNTERMINATED_COMMENT', 'Unterminated block comment.', startLine, startColumn) }
      }
      continue
    }

    if (char === '"') {
      const startLine = line
      const startColumn = column
      index++
      column++
      let value = ''
      let closed = false
      while (index < length) {
        const inner = source[index]
        if (inner === '"') {
          index++
          column++
          closed = true
          break
        }
        // The prototype has no escape sequences: a newline inside a string is a
        // missing quote, not a multi-line literal.
        if (inner === '\n') break
        value += inner
        index++
        column++
      }
      if (!closed) {
        return { ok: false, error: createPineLikeError('E_UNTERMINATED_STRING', 'Unterminated string literal.', startLine, startColumn) }
      }
      tokens.push({ type: 'string', value, line: startLine, column: startColumn })
      continue
    }

    if (isDigit(char)) {
      const startLine = line
      const startColumn = column
      let text = ''
      while (isDigit(current())) {
        text += source[index]
        index++
        column++
      }
      if (current() === '.') {
        text += '.'
        index++
        column++
        if (!isDigit(current())) {
          return {
            ok: false,
            error: createPineLikeError('E_INVALID_NUMBER', `Expected a digit after the decimal point in "${text}".`, startLine, startColumn)
          }
        }
        while (isDigit(current())) {
          text += source[index]
          index++
          column++
        }
      }
      if (isIdentifierPart(current())) {
        return {
          ok: false,
          error: createPineLikeError('E_INVALID_NUMBER', `Unexpected character "${current() as string}" in number "${text}".`, line, column)
        }
      }
      tokens.push({ type: 'number', value: text, line: startLine, column: startColumn })
      continue
    }

    if (isIdentifierStart(char)) {
      const startLine = line
      const startColumn = column
      let text = ''
      while (isIdentifierPart(current())) {
        text += source[index]
        index++
        column++
      }
      tokens.push({ type: 'identifier', value: text, line: startLine, column: startColumn })
      continue
    }

    if (PUNCTUATION.includes(char)) {
      tokens.push({ type: 'punct', value: char, line, column })
      index++
      column++
      continue
    }

    if (char === '\'') {
      return {
        ok: false,
        error: createPineLikeError('E_UNEXPECTED_CHAR', 'Only double-quoted strings are supported.', line, column)
      }
    }

    return {
      ok: false,
      error: createPineLikeError('E_UNEXPECTED_CHAR', `Unexpected character "${char}".`, line, column)
    }
  }

  const endColumn = column
  tokens.push({ type: 'eof', value: '', line, column: endColumn })
  return { ok: true, tokens }
}
