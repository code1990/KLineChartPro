/**
 * Entry point of the v1.8.1 Pine-like prototype bundle.
 *
 * It exists so the browser fixture can load the prototype from one module; it is
 * intentionally NOT re-exported from `src/index.ts`, because the prototype is not
 * a product API in this slice.
 */

export {
  PINE_LIKE_SAMPLE,
  PINE_LIKE_NAME_PREFIX,
  PINE_LIKE_FIGURE_KEY,
  PINE_LIKE_LINE_COLOR,
  compilePineLike,
  createPineLikeIndicatorTemplate,
  createPineLikeTemplateFromSource,
  evaluatePineLike,
  evaluateSma,
  parsePineLike,
  tokenizePineLike
} from './pine-like'

export type { PineLikePoint } from './pine-like'
export type { PineLikeError, PineLikeErrorCode } from './tokens'
export type {
  PineLikeProgram,
  PineLikeStatement,
  PineLikeCall,
  PineLikeExpression,
  PineLikeIndicatorStatement,
  PineLikeAssignmentStatement,
  PineLikePlotStatement
} from './parser'
