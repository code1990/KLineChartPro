/**
 * v1.8.3 Pine-like scripts, version 1: per-chart runtime.
 *
 * One `ChartPro` instance owns one runtime and (lazily) one module worker. The
 * runtime is the only place that knows about requests, generations, deadlines
 * and the worker lifecycle; the chart sees nothing but a `calc` callback that
 * returns a Promise of one point per bar.
 *
 * Invariants:
 *   - a script is either `loading`, `ready` or `error`, and the status object is
 *     plain JSON (id, state, optional code/line/column) — never a worker, a
 *     promise, an AST, a bar or a stack;
 *   - at most one request per script is in flight; a newer request replaces the
 *     one that is waiting, and the replaced promise still settles;
 *   - a response is applied only when its script revision and generation match
 *     the request that is currently in flight, so a late answer after a script
 *     replacement, a workspace import or a `destroy()` cannot paint old data;
 *   - a failed or timed-out calculation returns one empty point per bar, never a
 *     partial line, and never falls back to running the script on the main
 *     thread.
 */

import { registerIndicator, type IndicatorTemplate as CoreIndicatorTemplate, type KLineData } from 'klinecharts'

import {
  compilePineLikeDeclarations,
  toPineLikeDeclaration,
  type PineLikeCompiledScript,
  type PineLikeDeclarationResult,
  type PineLikeScriptDeclaration
} from './declaration'
import { MAX_PINE_LIKE_BARS, PINE_LIKE_WORKER_DEADLINE_MS } from './limits'
import { PINE_LIKE_FIGURE_KEY, PINE_LIKE_LINE_COLORS, PINE_LIKE_NAME_PREFIX, type PineLikePoint } from './pine-like'
import type { PineLikeWorkerResponse } from './worker'

/**
 * Public, serializable state of one script. `loading` means "no result yet for
 * this revision"; a recalculation of an already `ready` script keeps it `ready`.
 */
export interface PineLikeScriptStatus {
  id: string
  state: 'ready' | 'loading' | 'error'
  code?: string
  line?: number
  column?: number
}

/** What the chart needs to create one indicator for a compiled script. */
export interface PineLikeScriptHandle {
  id: string
  /** Core registration key (prefix + version + id + fingerprint). */
  name: string
  /** Display name shown in the legend. */
  shortName: string
  /** Opaque per-chart token carried in `indicator.extendData`. */
  token: string
  visible: boolean
}

/** The minimal worker surface the runtime needs; tests inject a fake. */
export interface PineLikeWorkerPort {
  postMessage: (message: unknown) => void
  addEventListener: (type: 'message' | 'error', listener: (event: unknown) => void) => void
  removeEventListener: (type: 'message' | 'error', listener: (event: unknown) => void) => void
  terminate: () => void
}

export interface PineLikeRuntimeOptions {
  /** Returns a fresh worker, or `null` when this environment has no worker. */
  createWorker: () => PineLikeWorkerPort | null
  deadlineMs?: number
}

export interface PineLikeRuntime {
  /** Pure validation of a complete declaration list. Never mutates the chart. */
  compile: (value: unknown) => PineLikeDeclarationResult
  /** Atomically replaces the active scripts; returns one handle per script. */
  apply: (scripts: PineLikeCompiledScript[]) => PineLikeScriptHandle[]
  getDeclarations: () => PineLikeScriptDeclaration[]
  getStatuses: () => PineLikeScriptStatus[]
  dispose: () => void
}

interface ActiveRequest {
  generation: number
  closes: Array<number | null>
  resolve: (points: PineLikePoint[]) => void
  timer: ReturnType<typeof setTimeout> | null
}

interface QueuedRequest {
  generation: number
  closes: Array<number | null>
  resolve: (points: PineLikePoint[]) => void
}

interface ScriptEntry {
  script: PineLikeCompiledScript
  handle: PineLikeScriptHandle
  status: PineLikeScriptStatus
  generation: number
  active: ActiveRequest | null
  queued: QueuedRequest | null
}

/**
 * Token → (runtime, entry). The Core registry is keyed by name and is global,
 * so a registered template must not capture one chart's runtime: several charts
 * can declare the same script and would otherwise overwrite each other's
 * closure. The template stays stateless and looks up the owning runtime through
 * the token that the chart put into `indicator.extendData`.
 */
const targets = new Map<string, { runtime: PineLikeRuntimeImpl, entry: ScriptEntry }>()

let runtimeSequence = 0

function emptyPoints (length: number): PineLikePoint[] {
  const points: PineLikePoint[] = new Array(length)
  for (let index = 0; index < length; index++) points[index] = {}
  return points
}

function readCloses (dataList: KLineData[]): Array<number | null> {
  const closes: Array<number | null> = new Array(dataList.length)
  for (let index = 0; index < dataList.length; index++) {
    const close = dataList[index]?.close
    closes[index] = typeof close === 'number' && Number.isFinite(close) ? close : null
  }
  return closes
}

/**
 * Builds the Core template for one script.
 *
 * `calc` never computes anything itself: it resolves the owning runtime through
 * `indicator.extendData` and returns that runtime's Promise. A missing token
 * (a script indicator created by an older build, or a hand-built indicator)
 * degrades to empty points instead of throwing inside Core's draw loop.
 */
export function createPineLikeScriptTemplate (name: string, shortName: string, color: string): CoreIndicatorTemplate<PineLikePoint, number, unknown> {
  return {
    name,
    shortName,
    series: 'price',
    precision: 2,
    shouldOhlc: false,
    figures: [{ key: PINE_LIKE_FIGURE_KEY, title: `${PINE_LIKE_NAME_PREFIX}: `, type: 'line' }],
    styles: {
      lines: [{ color, size: 1, style: 'solid', smooth: false }]
    },
    calc: (dataList: KLineData[], indicator) => {
      const bars: KLineData[] = Array.isArray(dataList) ? dataList : []
      const target = targets.get(typeof indicator.extendData === 'string' ? indicator.extendData : '')
      if (target === undefined) {
        return emptyPoints(bars.length)
      }
      return target.runtime.calculate(target.entry, bars)
    }
  }
}

class PineLikeRuntimeImpl implements PineLikeRuntime {
  private readonly _id = ++runtimeSequence
  private readonly _createWorker: () => PineLikeWorkerPort | null
  private readonly _deadlineMs: number
  private readonly _onMessage = (event: unknown): void => { this.handleMessage(event) }
  private readonly _onError = (): void => { this.failActive('E_WORKER') }
  private _worker: PineLikeWorkerPort | null = null
  private _workerUnavailable = false
  private _entries: ScriptEntry[] = []
  private _disposed = false

  constructor (options: PineLikeRuntimeOptions) {
    this._createWorker = options.createWorker
    this._deadlineMs = options.deadlineMs ?? PINE_LIKE_WORKER_DEADLINE_MS
  }

  compile (value: unknown): PineLikeDeclarationResult {
    return compilePineLikeDeclarations(value)
  }

  apply (scripts: PineLikeCompiledScript[]): PineLikeScriptHandle[] {
    // Anything still in flight belongs to the previous declaration set: settle
    // it before the tokens it points at disappear.
    this.settleAll()
    this._entries.forEach(entry => { targets.delete(entry.handle.token) })
    this._entries = scripts.map(script => {
      const token = `${this._id}:${script.id}:${script.revision}`
      const handle: PineLikeScriptHandle = {
        id: script.id,
        name: script.name,
        shortName: `${PINE_LIKE_NAME_PREFIX}${script.title}`,
        token,
        visible: script.visible
      }
      const entry: ScriptEntry = {
        script,
        handle,
        status: { id: script.id, state: 'loading' },
        generation: 0,
        active: null,
        queued: null
      }
      // Registering the same name twice is idempotent: the template is
      // stateless and the name already carries id, version and fingerprint.
      registerIndicator(createPineLikeScriptTemplate(script.name, handle.shortName, PINE_LIKE_LINE_COLORS[script.fn]) as CoreIndicatorTemplate<unknown, unknown, unknown>)
      targets.set(token, { runtime: this, entry })
      return entry
    })
    return this._entries.map(entry => ({ ...entry.handle }))
  }

  getDeclarations (): PineLikeScriptDeclaration[] {
    return this._entries.map(entry => toPineLikeDeclaration(entry.script))
  }

  getStatuses (): PineLikeScriptStatus[] {
    return this._entries.map(entry => ({ ...entry.status }))
  }

  calculate (entry: ScriptEntry, dataList: KLineData[]): Promise<PineLikePoint[]> {
    const length = dataList.length
    if (this._disposed || !this._entries.includes(entry)) {
      return Promise.resolve(emptyPoints(length))
    }
    if (length > MAX_PINE_LIKE_BARS) {
      // A chart with more bars than the budget is refused as a whole: the line
      // goes empty and the status says why, instead of computing a partial one.
      this.setError(entry, 'E_LIMIT')
      return Promise.resolve(emptyPoints(length))
    }
    const closes = readCloses(dataList)
    return new Promise<PineLikePoint[]>(resolve => {
      const request: QueuedRequest = { generation: ++entry.generation, closes, resolve }
      if (entry.active !== null) {
        // Keep exactly one request in flight; the newest waiting request wins
        // and the superseded promise settles with empty points right away.
        const superseded = entry.queued
        entry.queued = request
        superseded?.resolve(emptyPoints(superseded.closes.length))
        return
      }
      this.send(entry, request)
    })
  }

  dispose (): void {
    if (this._disposed) return
    this._disposed = true
    this.settleAll()
    this._entries.forEach(entry => { targets.delete(entry.handle.token) })
    this._entries = []
    this.releaseWorker()
  }

  private send (entry: ScriptEntry, request: QueuedRequest): void {
    const worker = this.ensureWorker()
    if (worker === null) {
      this.setError(entry, 'E_UNAVAILABLE')
      request.resolve(emptyPoints(request.closes.length))
      return
    }
    const active: ActiveRequest = { ...request, timer: null }
    entry.active = active
    active.timer = setTimeout(() => { this.handleDeadline(entry) }, this._deadlineMs)
    try {
      worker.postMessage({
        type: 'calc',
        id: entry.script.id,
        revision: entry.script.revision,
        generation: active.generation,
        program: entry.script.program,
        closes: active.closes
      })
    } catch {
      // A worker that refuses the message is treated like a worker error: settle
      // this request and let the newest queued one try on a fresh worker.
      this.clearActive(entry)
      this.setError(entry, 'E_WORKER')
      active.resolve(emptyPoints(active.closes.length))
      this.flush(entry)
    }
  }

  private ensureWorker (): PineLikeWorkerPort | null {
    if (this._disposed) return null
    if (this._worker !== null) return this._worker
    if (this._workerUnavailable) return null
    let worker: PineLikeWorkerPort | null = null
    try {
      worker = this._createWorker()
    } catch {
      worker = null
    }
    if (worker === null) {
      this._workerUnavailable = true
      return null
    }
    worker.addEventListener('message', this._onMessage)
    worker.addEventListener('error', this._onError)
    this._worker = worker
    return worker
  }

  private releaseWorker (): void {
    if (this._worker === null) return
    this._worker.removeEventListener('message', this._onMessage)
    this._worker.removeEventListener('error', this._onError)
    try {
      this._worker.terminate()
    } catch {
      // A worker that is already gone needs no further handling.
    }
    this._worker = null
  }

  private handleMessage (event: unknown): void {
    const data = (event as { data?: unknown } | null)?.data
    if (typeof data !== 'object' || data === null) return
    const response = data as Partial<PineLikeWorkerResponse>
    if (response.type === 'invalid') {
      // The worker could not even read the envelope, so nothing can be matched.
      this.failActive('E_PROTOCOL')
      return
    }
    if ((response.type !== 'result' && response.type !== 'error') || typeof response.id !== 'string' || typeof response.revision !== 'string') return
    const entry = this._entries.find(item => item.script.id === response.id && item.script.revision === response.revision)
    const active = entry?.active ?? null
    if (entry === undefined || active === null || active.generation !== response.generation) {
      // Late answer for a request that was already settled or replaced.
      return
    }
    if (response.type === 'error') {
      const error = (response as { error?: { code?: unknown, line?: unknown, column?: unknown } }).error
      this.clearActive(entry)
      this.setError(entry, typeof error?.code === 'string' ? error.code : 'E_RUNTIME', typeof error?.line === 'number' ? error.line : 1, typeof error?.column === 'number' ? error.column : 1)
      active.resolve(emptyPoints(active.closes.length))
      this.flush(entry)
      return
    }
    const values = (response as { values?: unknown }).values
    if (!Array.isArray(values) || values.length !== active.closes.length) {
      this.clearActive(entry)
      this.setError(entry, 'E_PROTOCOL')
      active.resolve(emptyPoints(active.closes.length))
      this.flush(entry)
      return
    }
    const points: PineLikePoint[] = new Array(values.length)
    for (let index = 0; index < values.length; index++) {
      const value = values[index]
      points[index] = typeof value === 'number' && Number.isFinite(value) ? { value } : {}
    }
    this.clearActive(entry)
    entry.status = { id: entry.script.id, state: 'ready' }
    active.resolve(points)
    this.flush(entry)
  }

  private handleDeadline (entry: ScriptEntry): void {
    if (entry.active === null) return
    // A stuck worker is replaced instead of being waited for: every request on
    // it is settled now, and the newest queued request is retried on a fresh
    // worker instead of being dropped with it.
    this.releaseWorker()
    // The worker is shared by this chart. Terminating it also cancels requests
    // for other scripts, so none may remain falsely reported as `loading`.
    this._entries.forEach(current => {
      if (current.active !== null) this.setError(current, 'E_TIMEOUT')
    })
    this.settleActive()
    this.ensureWorker()
    this.flushAll()
  }

  private failActive (code: string): void {
    if (this._disposed || this._worker === null) return
    this.releaseWorker()
    this._entries.forEach(entry => {
      if (entry.active !== null) {
        this.setError(entry, code)
      }
    })
    this.settleActive()
    this.flushAll()
  }

  private clearActive (entry: ScriptEntry): void {
    if (entry.active !== null && entry.active.timer !== null) {
      clearTimeout(entry.active.timer)
    }
    entry.active = null
  }

  private flush (entry: ScriptEntry): void {
    const queued = entry.queued
    entry.queued = null
    if (queued === null) return
    if (this._disposed) {
      queued.resolve(emptyPoints(queued.closes.length))
      return
    }
    this.send(entry, queued)
  }

  private flushAll (): void {
    this._entries.forEach(entry => { this.flush(entry) })
  }

  /** Settles every in-flight request; queued requests stay queued for a retry. */
  private settleActive (): void {
    this._entries.forEach(entry => {
      const active = entry.active
      this.clearActive(entry)
      active?.resolve(emptyPoints(active.closes.length))
    })
  }

  /** Settles everything, including requests that have not been sent yet. */
  private settleAll (): void {
    this._entries.forEach(entry => {
      const queued = entry.queued
      entry.queued = null
      if (queued !== null) queued.resolve(emptyPoints(queued.closes.length))
    })
    this.settleActive()
  }

  private setError (entry: ScriptEntry, code: string, line?: number, column?: number): void {
    entry.status = {
      id: entry.script.id,
      state: 'error',
      code,
      ...(line === undefined ? {} : { line }),
      ...(column === undefined ? {} : { column })
    }
  }
}

/**
 * Creates a runtime for one chart.
 *
 * The runtime does not create a worker until the first calculation, so a chart
 * without scripts (the default) pays nothing.
 */
export function createPineLikeRuntime (options: PineLikeRuntimeOptions): PineLikeRuntime {
  return new PineLikeRuntimeImpl(options)
}
