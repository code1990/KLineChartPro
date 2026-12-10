/**
 * Entry point of the Pine v6 script module.
 *
 * It exists so the browser fixtures can load the declaration validator, the
 * protocol and the runtime from one module. It is intentionally NOT exported
 * from `src/index.ts` as a namespace: the product API is the small, serializable
 * surface on `ChartPro` (`pineScripts`, `setPineScripts`, `getPineScripts`,
 * `getPineScriptStatuses`).
 *
 * `worker-entry.ts` is deliberately excluded: it is worker-side code that
 * installs the message handler on `globalThis` and must never run on the main
 * thread. `worker.ts` imports the inlined worker source through a Vite virtual
 * module, which only exists inside a Vite build.
 */

export {
  MAX_PINE_SCRIPT_BARS,
  MAX_PINE_SCRIPTS,
  MAX_PINE_SCRIPT_PLOTS,
  MAX_PINE_SCRIPT_SOURCE_BYTES,
  MAX_PINE_SCRIPT_STATEMENTS,
  PINE_SCRIPT_LABEL_PREFIX,
  PINE_SCRIPT_LANGUAGE_VERSION,
  PINE_SCRIPT_NAME_PREFIX,
  PINE_SCRIPT_PLOT_COLORS,
  PINE_SCRIPT_TIMEOUT_MS,
  plotColor,
  plotFigureKey
} from './limits'

export {
  compilePineScriptDeclarations,
  fingerprintPineScriptSource,
  getPineScriptName,
  migrateLegacyPineLikeScripts,
  toPineScriptDeclaration,
  utf8Length
} from './declaration'

export {
  toPineScriptBars
} from './protocol'

export {
  createProbeMarketData,
  readPineScriptMarketData
} from './market-data'

export {
  createPineScriptRuntime,
  createPineScriptTemplate
} from './runtime'

export type {
  PineScriptDeclaration,
  PineScriptCompiled,
  PineScriptDeclarationError,
  PineScriptDeclarationResult
} from './declaration'
export type {
  PineScriptBar,
  PineScriptDiagnostic,
  PineScriptPlot,
  PineScriptRunResult,
  PineScriptRunSuccess,
  PineScriptWorkerRequest,
  PineScriptWorkerResponse
} from './protocol'
export type {
  PineScriptMarketDataError,
  PineScriptMarketDataErrorCode,
  PineScriptMarketDataInput,
  PineScriptMarketDataResult
} from './market-data'
export type {
  PineScriptHandle,
  PineScriptPoint,
  PineScriptRuntime,
  PineScriptRuntimeOptions,
  PineScriptStatus
} from './runtime'
