/**
 * Entry point of the Pine-like module.
 *
 * It exists so the browser fixtures can load the language, the declaration
 * validator and the runtime from one module. It is intentionally NOT exported
 * from `src/index.ts` as a namespace: the product API is the small, serializable
 * surface on `ChartPro` (`pineLikeScripts`, `setPineLikeScripts`,
 * `getPineLikeScripts`, `getPineLikeScriptStatuses`).
 *
 * `worker-entry.ts` is deliberately excluded: it imports the inlined worker
 * source through a Vite virtual module, which only exists inside a Vite build.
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

export {
  MAX_PINE_LIKE_BARS,
  MAX_PINE_LIKE_SCRIPTS,
  MAX_PINE_LIKE_SOURCE_BYTES,
  PINE_LIKE_SCRIPT_NAME_PREFIX,
  PINE_LIKE_WORKER_DEADLINE_MS
} from './limits'

export {
  compilePineLikeDeclarations,
  fingerprintPineLikeSource,
  getPineLikeScriptName,
  toPineLikeDeclaration
} from './declaration'

export { createPineLikeRuntime, createPineLikeScriptTemplate } from './runtime'
export { handlePineLikeWorkerRequest, connectPineLikeWorker } from './worker'

export type { PineLikeScriptDeclaration, PineLikeCompiledScript, PineLikeDeclarationError, PineLikeDeclarationResult } from './declaration'
export type { PineLikeRuntime, PineLikeRuntimeOptions, PineLikeScriptHandle, PineLikeScriptStatus, PineLikeWorkerPort } from './runtime'
export type { PineLikeWorkerRequest, PineLikeWorkerResult, PineLikeWorkerError, PineLikeWorkerResponse } from './worker'
