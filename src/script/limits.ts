/**
 * v1.8.3 Pine-like scripts, version 1: the numeric limits shared by the public
 * validation, the worker and the runtime.
 *
 * They live in their own module so the worker bundle imports constants only —
 * it must not pull the parser or any main-thread code.
 */

/** At most this many scripts can be declared for one chart. */
export const MAX_PINE_LIKE_SCRIPTS = 8

/** Maximum source text size, measured in UTF-8 bytes. */
export const MAX_PINE_LIKE_SOURCE_BYTES = 8 * 1024

/** One calculation may cover at most this many bars. */
export const MAX_PINE_LIKE_BARS = 50_000

/** A calculation that does not answer within this budget kills the worker. */
export const PINE_LIKE_WORKER_DEADLINE_MS = 2_000

/** Language version this build parses and evaluates. */
export const PINE_LIKE_LANGUAGE_VERSION = 1

/** Internal Core registration prefix; never a display name. */
export const PINE_LIKE_SCRIPT_NAME_PREFIX = '__pro_pine_like'
