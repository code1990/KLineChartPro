/**
 * P6: Pine v6 host declarations.
 *
 * A declaration is the only thing a host may hand to the chart: an id, the
 * language version, the source text and a visibility flag. Everything else —
 * fingerprint, registration key, plots, status — is derived in the runtime, so
 * the host never owns internal state.
 *
 * The input is untrusted JSON (it can come from a Workspace file), therefore
 * every structural field is checked here before anything is registered, created
 * or replaced. Validation is atomic: either the whole list passes or nothing
 * changes. Syntax and semantics are NOT checked here: they need the interpreter,
 * which lives in the worker, so a bad script becomes an `error` status with the
 * diagnostic's position instead of a thrown constructor.
 */

import {
  MAX_PINE_SCRIPTS,
  MAX_PINE_SCRIPT_SOURCE_BYTES,
  PINE_SCRIPT_LANGUAGE_VERSION,
  PINE_SCRIPT_LANGUAGE_VERSIONS,
  type PineScriptLanguageVersion,
  PINE_SCRIPT_NAME_PREFIX
} from './limits'

/**
 * A script the host wants the chart to draw. `id` is a stable host-chosen key
 * (used by `setPineScripts` and by the Workspace round trip), `source` is Pine
 * v6 text, `visible` maps to the indicator visibility.
 *
 * The type is fully JSON serializable on purpose: there are no callbacks, no
 * AST and no derived artifact in it.
 */
export interface PineScriptDeclaration {
  id: string
  languageVersion: PineScriptLanguageVersion
  source: string
  visible: boolean
}

/** A declaration that passed structural validation, plus everything derived. */
export interface PineScriptCompiled {
  id: string
  languageVersion: PineScriptLanguageVersion
  source: string
  visible: boolean
  /** Stable fingerprint of `source`; part of the registration key. */
  revision: string
  /** Core registration key: prefix + version + id + fingerprint. */
  name: string
}

export interface PineScriptDeclarationError {
  code: 'E_DECLARATION' | 'E_DECLARATION_LIMIT' | 'E_DECLARATION_SOURCE'
  /** Index of the offending item, or -1 when the list itself is wrong. */
  index: number
  message: string
}

export type PineScriptDeclarationResult =
  | { ok: true, scripts: PineScriptCompiled[] }
  | { ok: false, error: PineScriptDeclarationError }

const SCRIPT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/**
 * 64-bit-ish content fingerprint (FNV-1a + djb2 over the UTF-8 bytes).
 *
 * It only has to separate two different sources of one host, and it must be
 * identical in every process: no clock, no randomness, no locale.
 */
export function fingerprintPineScriptSource (source: string): string {
  const bytes = new TextEncoder().encode(source)
  let fnv = 0x811c9dc5
  let djb = 5381
  for (let index = 0; index < bytes.length; index++) {
    const byte = bytes[index] as number
    fnv = Math.imul(fnv ^ byte, 0x01000193) >>> 0
    djb = (Math.imul(djb, 33) + byte) >>> 0
  }
  return fnv.toString(16).padStart(8, '0') + djb.toString(16).padStart(8, '0')
}

/** UTF-8 byte length, mirroring the limit the worker enforces. */
export function utf8Length (text: string): number {
  return new TextEncoder().encode(text).length
}

/**
 * Registration key for a script.
 *
 * The title is display text only, and the same id can be re-declared with new
 * source, so the key carries the language version and a content fingerprint: a
 * changed source produces a new key instead of silently reusing (and
 * overwriting) the previous registration.
 */
export function getPineScriptName (id: string, revision: string, languageVersion: PineScriptLanguageVersion = PINE_SCRIPT_LANGUAGE_VERSION): string {
  return `${PINE_SCRIPT_NAME_PREFIX}_v${languageVersion}_${id}_${revision}`
}

function fail (
  code: PineScriptDeclarationError['code'],
  index: number,
  message: string
): { ok: false, error: PineScriptDeclarationError } {
  return { ok: false, error: { code, index, message } }
}

function compileDeclaration (value: unknown, index: number): { ok: true, script: PineScriptCompiled } | { ok: false, error: PineScriptDeclarationError } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fail('E_DECLARATION', index, 'Every declaration must be an object.')
  }
  const record = value as Partial<PineScriptDeclaration>
  if (typeof record.id !== 'string' || !SCRIPT_ID_PATTERN.test(record.id)) {
    return fail('E_DECLARATION', index, 'The id must be 1-64 characters from A-Z, a-z, 0-9, "_" or "-".')
  }
  if (record.languageVersion !== 5 && record.languageVersion !== 6) {
    return fail('E_DECLARATION', index, `Only language versions ${PINE_SCRIPT_LANGUAGE_VERSIONS.join(' and ')} are supported.`)
  }
  if (typeof record.source !== 'string') {
    return fail('E_DECLARATION_SOURCE', index, 'The source must be a string.')
  }
  if (utf8Length(record.source) > MAX_PINE_SCRIPT_SOURCE_BYTES) {
    return fail('E_DECLARATION_SOURCE', index, `The source must not exceed ${MAX_PINE_SCRIPT_SOURCE_BYTES} bytes.`)
  }
  if (typeof record.visible !== 'boolean') {
    return fail('E_DECLARATION', index, 'visible must be a boolean.')
  }
  const revision = fingerprintPineScriptSource(record.source)
  return {
    ok: true,
    script: {
      id: record.id,
      languageVersion: record.languageVersion,
      source: record.source,
      visible: record.visible,
      revision,
      name: getPineScriptName(record.id, revision, record.languageVersion)
    }
  }
}

/**
 * Validates a complete declaration list.
 *
 * Returns `ok: false` with the first problem found and never partially applies:
 * callers use the result as an all-or-nothing gate before touching the chart.
 */
export function compilePineScriptDeclarations (value: unknown): PineScriptDeclarationResult {
  if (!Array.isArray(value)) {
    return fail('E_DECLARATION', -1, 'pineScripts must be an array.')
  }
  if (value.length > MAX_PINE_SCRIPTS) {
    return fail('E_DECLARATION_LIMIT', -1, `At most ${MAX_PINE_SCRIPTS} scripts are supported.`)
  }
  const scripts: PineScriptCompiled[] = []
  const seen = new Set<string>()
  for (let index = 0; index < value.length; index++) {
    const compiled = compileDeclaration(value[index], index)
    if (!compiled.ok) return compiled
    if (seen.has(compiled.script.id)) {
      return fail('E_DECLARATION', index, `The id "${compiled.script.id}" is declared more than once.`)
    }
    seen.add(compiled.script.id)
    scripts.push(compiled.script)
  }
  return { ok: true, scripts }
}

/** The declaration part of a compiled script, as a fresh JSON-safe copy. */
export function toPineScriptDeclaration (script: PineScriptCompiled): PineScriptDeclaration {
  return { id: script.id, languageVersion: script.languageVersion, source: script.source, visible: script.visible }
}

/**
 * Rewrites one v1 Pine-like source as Pine v6, or returns `null` when the form
 * has no equivalent in the approved built-in whitelist.
 *
 * The v1 grammar was fixed (`indicator(...)`, one constant, one
 * `plot(fn(close, length))`), so the rewrite is a regeneration rather than a
 * text edit: the emitted source is always the reviewed shape, never a copy of
 * host text that happened to parse.
 */
function migrateLegacySource (source: string): string | null {
  const plotMatch = /plot\s*\(\s*(sma|ema|rsi)\s*\(\s*close\s*,\s*([A-Za-z_][A-Za-z0-9_]*|\d+)\s*\)\s*\)/.exec(source)
  if (plotMatch === null) return null
  const fn = plotMatch[1]
  const length = plotMatch[2] ?? ''
  // `rsi` has no Pine v6 built-in in the approved whitelist, so it cannot be
  // rewritten into something that would compute the same series.
  if (fn !== 'sma' && fn !== 'ema') return null
  const titleMatch = /indicator\s*\(\s*"([^"\\]*)"/.exec(source)
  const rawTitle = titleMatch?.[1] ?? fn.toUpperCase()
  const title = rawTitle.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  const lines = ['//@version=6', `indicator("${title}")`]
  if (!/^\d+$/.test(length)) {
    // The v1 source declared the window as its own constant; a plot that refers
    // to a name with no assignment would be an unknown identifier in Pine v6,
    // so the constant is carried over verbatim.
    const assignment = new RegExp(`^[ \t]*${length}[ \t]*=[ \t]*(\\d+)[ \t]*$`, 'm').exec(source)
    if (assignment === null) return null
    lines.push(`${length} = ${assignment[1]}`)
  }
  lines.push(`plot(ta.${fn}(close, ${length}))`)
  return `${lines.join('\n')}\n`
}

/**
 * Converts a legacy `pineScripts` value into Pine v6 declarations.
 *
 * Anything that cannot be rewritten keeps its original source on purpose: the
 * worker will reject it with a positioned diagnostic, so the user sees the
 * script and an error instead of its silent disappearance. `migrated` counts
 * the rewritten ones so the caller can tell a clean import from a lossy one.
 */
export function migrateLegacyPineLikeScripts (value: unknown): {
  declarations: PineScriptDeclaration[]
  migrated: number
  rejected: number
} {
  const declarations: PineScriptDeclaration[] = []
  let migrated = 0
  let rejected = 0
  if (!Array.isArray(value)) return { declarations, migrated, rejected }
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue
    const record = item as { id?: unknown, source?: unknown, visible?: unknown }
    if (typeof record.id !== 'string' || typeof record.source !== 'string') continue
    const next = migrateLegacySource(record.source)
    if (next === null) {
      rejected += 1
      declarations.push({
        id: record.id,
        languageVersion: PINE_SCRIPT_LANGUAGE_VERSION,
        source: record.source,
        visible: typeof record.visible === 'boolean' ? record.visible : true
      })
      continue
    }
    migrated += 1
    declarations.push({
      id: record.id,
      languageVersion: PINE_SCRIPT_LANGUAGE_VERSION,
      source: next,
      visible: typeof record.visible === 'boolean' ? record.visible : true
    })
  }
  return { declarations, migrated, rejected }
}
