/**
 * v1.8.3 Pine-like scripts, version 1: host declarations.
 *
 * A declaration is the only thing a host may hand to the chart: an id, the
 * language version, the source text and a visibility flag. Everything else —
 * AST, registration key, worker request, status — is derived here or in the
 * runtime, so the host never owns internal state.
 *
 * The input is untrusted JSON (it can come from a Workspace file), therefore
 * every field is checked before anything is registered, created or replaced.
 * Validation is atomic: either the whole list compiles or nothing changes.
 */

import { compilePineLike, pineLikeFunctionOf } from './pine-like'
import { MAX_PINE_LIKE_SCRIPTS, MAX_PINE_LIKE_SOURCE_BYTES, PINE_LIKE_LANGUAGE_VERSION, PINE_LIKE_SCRIPT_NAME_PREFIX } from './limits'
import type { PineLikeFunctionName } from './parser'
import type { PineLikeProgram } from './parser'

/**
 * A script the host wants the chart to draw. `id` is a stable host-chosen key
 * (used by `setPineLikeScripts` and by the Workspace round trip), `source` is
 * restricted version-1 text, `visible` maps to the indicator visibility.
 *
 * The type is fully JSON serializable on purpose: there are no callbacks, no
 * AST and no compiled artifact in it.
 */
export interface PineLikeScriptDeclaration {
  id: string
  languageVersion: 1
  source: string
  visible: boolean
}

/** A declaration that passed validation, plus everything derived from it. */
export interface PineLikeCompiledScript {
  id: string
  languageVersion: 1
  source: string
  visible: boolean
  /** Stable fingerprint of `source`; part of the registration key. */
  revision: string
  /** Core registration key: prefix + version + id + fingerprint. */
  name: string
  /** Title from `indicator("…")`. Display only, never a registration key. */
  title: string
  fn: PineLikeFunctionName
  program: PineLikeProgram
}

export interface PineLikeDeclarationError {
  code: 'E_DECLARATION' | 'E_DECLARATION_LIMIT' | 'E_DECLARATION_SOURCE' | 'E_DECLARATION_PARSE'
  /** Index of the offending item, or -1 when the list itself is wrong. */
  index: number
  message: string
}

export type PineLikeDeclarationResult =
  | { ok: true, scripts: PineLikeCompiledScript[] }
  | { ok: false, error: PineLikeDeclarationError }

const SCRIPT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/**
 * 64-bit-ish content fingerprint (FNV-1a + djb2 over the UTF-8 bytes).
 *
 * It only has to separate two different sources of one host, and it must be
 * identical in every process: no clock, no randomness, no locale.
 */
export function fingerprintPineLikeSource (source: string): string {
  const bytes = new TextEncoder().encode(source)
  let fnv = 0x811c9dc5
  let djb = 5381
  for (let index = 0; index < bytes.length; index++) {
    const byte = bytes[index]
    fnv = Math.imul(fnv ^ byte, 0x01000193) >>> 0
    djb = (Math.imul(djb, 33) + byte) >>> 0
  }
  return fnv.toString(16).padStart(8, '0') + djb.toString(16).padStart(8, '0')
}

/**
 * Registration key for a script.
 *
 * The parsed title is display text only. Two hosts can declare the same title,
 * and the same host can change the source of one id, so the key must carry the
 * language version and a content fingerprint: a changed source produces a new
 * key instead of silently reusing (and overwriting) the previous registration.
 */
export function getPineLikeScriptName (id: string, revision: string): string {
  return `${PINE_LIKE_SCRIPT_NAME_PREFIX}_v${PINE_LIKE_LANGUAGE_VERSION}_${id}_${revision}`
}

function fail (
  code: PineLikeDeclarationError['code'],
  index: number,
  message: string
): { ok: false, error: PineLikeDeclarationError } {
  return { ok: false, error: { code, index, message } }
}

function compileDeclaration (value: unknown, index: number): { ok: true, script: PineLikeCompiledScript } | { ok: false, error: PineLikeDeclarationError } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fail('E_DECLARATION', index, 'Every declaration must be an object.')
  }
  const record = value as Partial<PineLikeScriptDeclaration>
  if (typeof record.id !== 'string' || !SCRIPT_ID_PATTERN.test(record.id)) {
    return fail('E_DECLARATION', index, 'The id must be 1-64 characters from A-Z, a-z, 0-9, "_" or "-".')
  }
  if (record.languageVersion !== PINE_LIKE_LANGUAGE_VERSION) {
    return fail('E_DECLARATION', index, `Only language version ${PINE_LIKE_LANGUAGE_VERSION} is supported.`)
  }
  if (typeof record.source !== 'string') {
    return fail('E_DECLARATION_SOURCE', index, 'The source must be a string.')
  }
  if (new TextEncoder().encode(record.source).length > MAX_PINE_LIKE_SOURCE_BYTES) {
    return fail('E_DECLARATION_SOURCE', index, `The source must not exceed ${MAX_PINE_LIKE_SOURCE_BYTES} bytes.`)
  }
  if (typeof record.visible !== 'boolean') {
    return fail('E_DECLARATION', index, 'visible must be a boolean.')
  }
  const compiled = compilePineLike(record.source)
  if (!compiled.ok) {
    // The parser error is the only user-facing explanation of a bad source, so
    // it is carried through unchanged (code, line, column and message).
    return fail('E_DECLARATION_PARSE', index, `${compiled.error.code}: ${compiled.error.message} (line ${compiled.error.line}, column ${compiled.error.column})`)
  }
  const program = compiled.program
  const fn = pineLikeFunctionOf(program)
  const revision = fingerprintPineLikeSource(record.source)
  const declaration = program.statements.find(statement => statement.kind === 'indicator')
  const title = declaration !== undefined && declaration.kind === 'indicator' ? declaration.title : record.id
  return {
    ok: true,
    script: {
      id: record.id,
      languageVersion: PINE_LIKE_LANGUAGE_VERSION,
      source: record.source,
      visible: record.visible,
      revision,
      name: getPineLikeScriptName(record.id, revision),
      title,
      fn,
      program
    }
  }
}

/**
 * Validates a complete declaration list.
 *
 * Returns `ok: false` with the first problem found and never partially applies:
 * callers use the result as an all-or-nothing gate before touching the chart.
 */
export function compilePineLikeDeclarations (value: unknown): PineLikeDeclarationResult {
  if (!Array.isArray(value)) {
    return fail('E_DECLARATION', -1, 'pineLikeScripts must be an array.')
  }
  if (value.length > MAX_PINE_LIKE_SCRIPTS) {
    return fail('E_DECLARATION_LIMIT', -1, `At most ${MAX_PINE_LIKE_SCRIPTS} scripts are supported.`)
  }
  const scripts: PineLikeCompiledScript[] = []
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
export function toPineLikeDeclaration (script: PineLikeCompiledScript): PineLikeScriptDeclaration {
  return { id: script.id, languageVersion: script.languageVersion, source: script.source, visible: script.visible }
}
