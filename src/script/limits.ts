/**
 * P6: limits shared by the public validation and the runtime.
 *
 * The numbers mirror `WORKER_LIMITS` in `pine-script-ts` rather than importing
 * it: the main thread must not pull the interpreter into the host bundle, and
 * the worker string already carries the real enforcement. `limits.test.ts`
 * pins every value against `WORKER_LIMITS`, so the two can never drift.
 */

/** Language profiles this build accepts and declares to the host. */
export const PINE_SCRIPT_LANGUAGE_VERSIONS = Object.freeze([5, 6] as const)
export type PineScriptLanguageVersion = typeof PINE_SCRIPT_LANGUAGE_VERSIONS[number]
/** Kept for legacy migration output, which is generated as v6 source. */
export const PINE_SCRIPT_LANGUAGE_VERSION = 6

/** At most this many scripts per chart. Four scripts already allow 128 plots. */
export const MAX_PINE_SCRIPTS = 4

/** Maximum source size in UTF-8 bytes; mirrors `WORKER_LIMITS.sourceBytes`. */
export const MAX_PINE_SCRIPT_SOURCE_BYTES = 16 * 1024

/** Maximum bars per calculation; mirrors `WORKER_LIMITS.bars`. */
export const MAX_PINE_SCRIPT_BARS = 2000

/**
 * Maximum statements at any depth; mirrors `WORKER_LIMITS.statements`.
 *
 * Any depth, not only the top level: a branch body is work the worker has to do,
 * and a quota that looked only at the top level would let one `if` hide a
 * thousand statements.
 */
export const MAX_PINE_SCRIPT_STATEMENTS = 128

/**
 * Maximum `plot` calls at any depth; mirrors `WORKER_LIMITS.plots`.
 *
 * A conditional plot is still an output slot, so the worker counts it wherever
 * it is written.
 */
export const MAX_PINE_SCRIPT_PLOTS = 32

/** Wall-clock budget for one calculation; mirrors `WORKER_LIMITS.timeoutMs`. */
export const PINE_SCRIPT_TIMEOUT_MS = 1000

/** Internal Core registration prefix; never a display name. */
export const PINE_SCRIPT_NAME_PREFIX = '__pro_pine_v6'

/** Prefix of the legend label; display only. */
export const PINE_SCRIPT_LABEL_PREFIX = 'Pine: '

/**
 * One colour per plot slot. None of them is in Core's default palette, so a
 * script line can never be mistaken for a built-in one, and two slots never
 * share a colour.
 */
export const PINE_SCRIPT_PLOT_COLORS: readonly string[] = Object.freeze([
  '#FF00FF',
  '#00FFFF',
  '#FFD400',
  '#7CFF6B',
  '#FF6B9D',
  '#8AB4FF',
  '#FFA24A',
  '#C77DFF'
])

/** Colour for plot slot `index`, wrapping when a script declares more slots. */
export function plotColor (index: number): string {
  return PINE_SCRIPT_PLOT_COLORS[index % PINE_SCRIPT_PLOT_COLORS.length] ?? (PINE_SCRIPT_PLOT_COLORS[0] as string)
}

/** Figure key of plot slot `index`; part of the indicator point shape. */
export function plotFigureKey (index: number): string {
  return `plot${index}`
}
