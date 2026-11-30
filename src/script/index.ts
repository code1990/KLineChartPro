/**
 * Entry point of the v1.8.2 Pine-like prototype bundle.
 *
 * It exists so the browser fixture can load the prototype from one module; it is
 * intentionally NOT re-exported from `src/index.ts`, because the prototype is not
 * a product API in this slice.
 */

export {
  PINE_LIKE_LANGUAGE_VERSION,
  PINE_LIKE_SAMPLE,
  PINE_LIKE_EMA_SAMPLE,
  PINE_LIKE_RSI_SAMPLE,
  PINE_LIKE_SAMPLES,
  PINE_LIKE_NAME_PREFIX,
  PINE_LIKE_FIGURE_KEY,
  PINE_LIKE_LINE_COLOR,
  PINE_LIKE_LINE_COLORS,
  compilePineLike,
  createPineLikeIndicatorTemplate,
  createPineLikeTemplateFromSource,
  pineLikeFunctionOf,
  evaluatePineLike,
  evaluateSma,
  evaluateEma,
  evaluateRsi,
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
  PineLikeFunctionName,
  PineLikeIndicatorStatement,
  PineLikeAssignmentStatement,
  PineLikePlotStatement
} from './parser'
