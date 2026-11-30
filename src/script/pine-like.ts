/**
 * v1.8.1 prototype: Pine-like custom indicator — public entry of the prototype.
 *
 * Scope, deliberately narrow:
 *   - one built-in, read-only sample source;
 *   - syntax fixed to `indicator(...)`, one positive integer constant and one
 *     `plot(sma(close, length))`;
 *   - execution in the page, no backend, no Worker, no persistence.
 *
 * The result of compiling is a plain Core `IndicatorTemplate`, which the host
 * registers with the existing public `registerIndicator()`. Nothing here is a
 * product API: no editor, no script list, no Workspace field, no `script` option.
 * Subsequent slices (v1.8.2+) own the versioned AST, whitelisted functions,
 * script identity/persistence, resource limits and the server execution protocol.
 */

import type { IndicatorTemplate as CoreIndicatorTemplate } from 'klinecharts'

import { parsePineLike, type PineLikeAssignmentStatement, type PineLikeIndicatorStatement, type PineLikeProgram } from './parser'
import { evaluatePineLike } from './evaluate'
import type { PineLikeError } from './tokens'

/** The single source text the prototype ever shows. */
export const PINE_LIKE_SAMPLE = [
  'indicator("SMA close", overlay = true)',
  'length = 20',
  'plot(sma(close, length))',
  ''
].join('\n')

/** Indicator names are prefixed so a prototype line can never be mistaken for a built-in. */
export const PINE_LIKE_NAME_PREFIX = 'Pine: '

/** Key of the single plotted figure, exported for tests and fixtures. */
export const PINE_LIKE_FIGURE_KEY = 'value'

/**
 * Magenta is not part of the default indicator palette (`#FF9600`, `#935EBD`,
 * blue, `#E11D74`, `#01C5C4`), so the prototype line can be measured on canvas
 * without depending on theme colours.
 */
export const PINE_LIKE_LINE_COLOR = '#FF00FF'

export interface PineLikePoint {
  value?: number
}

export type PineLikeCompileResult =
  | { ok: true, program: PineLikeProgram }
  | { ok: false, error: PineLikeError }

function freezeProgram (program: PineLikeProgram): PineLikeProgram {
  program.statements.forEach(statement => {
    if (statement.kind === 'plot') {
      statement.call.args.forEach(argument => Object.freeze(argument))
      Object.freeze(statement.call)
    }
    Object.freeze(statement)
  })
  return Object.freeze(program)
}

/**
 * Compiles a source text to a frozen AST. Pure: the same text always produces a
 * deep-equal program, and a rejected text produces exactly one error with the
 * position of the construct that broke the grammar.
 */
export function compilePineLike (source: unknown): PineLikeCompileResult {
  const parsed = parsePineLike(source)
  if (!parsed.ok) return parsed
  return { ok: true, program: freezeProgram(parsed.program) }
}

function pickStatements (program: PineLikeProgram): {
  declaration: PineLikeIndicatorStatement
  assignment: PineLikeAssignmentStatement
} {
  const declaration = program.statements.find(
    (statement): statement is PineLikeIndicatorStatement => statement.kind === 'indicator'
  )
  const assignment = program.statements.find(
    (statement): statement is PineLikeAssignmentStatement => statement.kind === 'assignment'
  )
  if (declaration === undefined || assignment === undefined) {
    // Unreachable for a program produced by `compilePineLike`; this guards host
    // code that hand-builds an AST.
    throw new Error('createPineLikeIndicatorTemplate expects a compiled program with a constant.')
  }
  return { declaration, assignment }
}

/**
 * Turns a compiled program into a Core indicator template.
 *
 * `calc` re-evaluates the program against the bars Core hands it, so a realtime
 * replacement of the last bar, a resize or a reload all recompute the same way.
 * A failed evaluation returns empty points for every bar — never a truncated or
 * partially plotted line.
 */
export function createPineLikeIndicatorTemplate (program: PineLikeProgram): CoreIndicatorTemplate<PineLikePoint, number> {
  const { declaration, assignment } = pickStatements(program)
  const name = `${PINE_LIKE_NAME_PREFIX}${declaration.title}`
  return {
    name,
    shortName: name,
    series: 'price',
    calcParams: [assignment.value],
    precision: 2,
    shouldOhlc: false,
    figures: [{ key: PINE_LIKE_FIGURE_KEY, title: PINE_LIKE_NAME_PREFIX, type: 'line' }],
    styles: {
      lines: [{ color: PINE_LIKE_LINE_COLOR, size: 1, style: 'solid', smooth: false }]
    },
    calc: dataList => {
      // Core always hands an array; the guard keeps a hand-written or mocked
      // caller from making `calc` throw inside Core's draw loop.
      const bars: unknown[] = Array.isArray(dataList) ? dataList : []
      const evaluated = evaluatePineLike(program, bars)
      if (!evaluated.ok) {
        return bars.map(() => ({}))
      }
      return evaluated.evaluation.values.map(value => (value === null ? {} : { value }))
    }
  }
}

/** Convenience for hosts that only have a source text. */
export function createPineLikeTemplateFromSource (source: unknown): {
  ok: true
  program: PineLikeProgram
  template: CoreIndicatorTemplate<PineLikePoint, number>
} | { ok: false, error: PineLikeError } {
  const compiled = compilePineLike(source)
  if (!compiled.ok) return compiled
  return { ok: true, program: compiled.program, template: createPineLikeIndicatorTemplate(compiled.program) }
}

export { evaluatePineLike, evaluateSma } from './evaluate'
export { parsePineLike } from './parser'
export { tokenizePineLike } from './tokens'
export type { PineLikeError, PineLikeErrorCode } from './tokens'
