/**
 * P6: per-chart Pine v6 runtime.
 *
 * One `ChartPro` instance owns one runtime, which owns at most one long-lived
 * worker per script. The chart sees nothing but a `calc` callback that resolves
 * to one point per bar and figure.
 *
 * Why one worker per script instead of the library's `createWorkerRunner`:
 * that runner spawns a worker per call, which is right for one-shot evaluation
 * but wrong here — a chart recalculates on every bar tick, and spawning a module
 * worker per tick would cost far more than the calculation. The protocol is
 * still P5's (`kind: 'run'`), so the limits, narrowing and diagnostics stay in
 * `pine-script-ts` instead of being copied.
 *
 * Invariants:
 *   - a script is `loading`, `ready` or `error`, and the status object is plain
 *     JSON (id, state, optional code/message/line/column) — never a worker, a
 *     promise, a bar or a stack;
 *   - a worker is created lazily and never shared between scripts, so a slow
 *     script cannot push another one past its deadline;
 *   - a response is applied only when its request id is still pending, so a late
 *     answer after a source change, a workspace import or a `destroy()` cannot
 *     paint old data;
 *   - a failed, timed-out or unavailable calculation yields one empty point per
 *     bar, never a partial line, and never a fallback to the main thread.
 */

import { registerIndicator, type IndicatorTemplate as CoreIndicatorTemplate, type KLineData } from 'klinecharts'

import type { WorkerPort } from 'pine-script-ts'

import {
  compilePineScriptDeclarations,
  toPineScriptDeclaration,
  type PineScriptCompiled,
  type PineScriptDeclaration,
  type PineScriptDeclarationResult
} from './declaration'
import {
  MAX_PINE_SCRIPT_BARS,
  PINE_SCRIPT_LABEL_PREFIX,
  PINE_SCRIPT_TIMEOUT_MS,
  plotColor,
  plotFigureKey
} from './limits'
import { createProbeMarketData, type PineScriptMarketDataInput } from './market-data'
import {
  toPineScriptBars,
  type PineScriptBar,
  type PineScriptDiagnostic,
  type PineScriptShapeVisual,
  type PineScriptVisual,
  type PineScriptWorkerRequest,
  type PineScriptWorkerResponse
} from './protocol'

/** One point of a script line: one finite value per non-`na` figure. */
export type PineScriptPoint = Record<string, number>

/**
 * Public, serializable state of one script. `loading` means "no result yet for
 * this revision"; a recalculation of an already `ready` script keeps it `ready`.
 */
export interface PineScriptStatus {
  id: string
  state: 'ready' | 'loading' | 'error'
  code?: string
  message?: string
  line?: number
  column?: number
}

/** What the chart needs to create one indicator for a script. */
export interface PineScriptHandle {
  id: string
  /** Core registration key: prefix + version + id + fingerprint. */
  name: string
  /** Display name shown in the legend. */
  shortName: string
  /** Opaque per-chart token carried in `indicator.extendData`. */
  token: string
  visible: boolean
  /** One title per plot slot, in source order. Empty until the first run. */
  titles: string[]
}

export interface PineScriptRuntimeOptions {
  /** Returns a fresh worker, or `null` when this environment has no worker. */
  createWorker: () => WorkerPort | null
  /** May tighten the fixed budget, never relax it. */
  timeoutMs?: number
  /**
   * Chart-wide `request.security` data, already validated and frozen by
   * `readPineScriptMarketData`.
   *
   * The runtime keeps the reference and does not re-validate it: the public
   * boundary is the only place allowed to answer "is this input acceptable",
   * and a second answer here would eventually disagree with it. Absent means
   * this chart has no offline market data, which is the pre-I17.5 behaviour.
   */
  marketData?: PineScriptMarketDataInput | null
  /**
   * Called once per successful revision, after its plot slots are known, with
   * the handle the chart must turn into an indicator. The runtime cannot create
   * indicators itself: it does not own the chart and must not reach into Core.
   */
  onScriptReady?: (handle: PineScriptHandle) => void
  /**
   * Called after every successful calculation with the script's visual outputs,
   * in source order, or with an empty list when the script declared none or its
   * latest run failed. The runtime cannot draw them either: a level is an
   * overlay, and only the component owns the chart's overlay layer.
   *
   * Only a calculation announces; the probe result is stored but not reported,
   * because it was computed from synthetic bars and nothing should be drawn
   * before the chart has data of its own.
   */
  onScriptVisuals?: (handle: PineScriptHandle, visuals: PineScriptVisual[]) => void
}

export interface PineScriptRuntime {
  /** Pure structural validation of a complete declaration list. */
  compile: (value: unknown) => PineScriptDeclarationResult
  /** Atomically replaces the active scripts; returns one handle per script. */
  apply: (scripts: PineScriptCompiled[]) => PineScriptHandle[]
  /**
   * Replaces the chart-wide `request.security` data.
   *
   * Does not re-run anything: the component re-applies the current scripts so
   * the probe and the next calculation both see the new data through one path.
   * A runtime that applied on its own would probe twice per change.
   */
  setMarketData: (marketData: PineScriptMarketDataInput | null) => void
  getDeclarations: () => PineScriptDeclaration[]
  getStatuses: () => PineScriptStatus[]
  /**
   * Visual outputs of the last successful calculation, in source order.
   *
   * A pull path next to `onScriptVisuals`, so a component that rebuilt its chart
   * can redraw the layer without waiting for the next calculation.
   */
  getVisuals: (id: string) => PineScriptVisual[]
  dispose: () => void
}

interface PendingRequest {
  /** Request id sent to the worker; the only key a response is matched by. */
  id: string
  /** A probe discovers plot slots; a calc serves the chart. */
  kind: 'probe' | 'calc'
  barCount: number
  /** Identity of the bar list, so a repeated `calc` can join this request. */
  barKey: string
  resolve: (points: PineScriptPoint[]) => void
  timer: ReturnType<typeof setTimeout> | null
}

interface ScriptEntry {
  script: PineScriptCompiled
  handle: PineScriptHandle
  status: PineScriptStatus
  worker: WorkerPort | null
  workerUnavailable: boolean
  pending: PendingRequest[]
  /** Title of every plot slot, once known. `null` until the first successful run. */
  titles: string[] | null
  /** Cached values, one array per plot slot, plus the bar key they belong to. */
  values: Array<Array<number | null>> | null
  /** Visual outputs of the last successful run; `null` until one succeeded. */
  visuals: PineScriptVisual[] | null
  cacheKey: string | null
  generation: number
}

/**
 * Token → (runtime, entry). The Core registry is keyed by name and is global,
 * so a registered template must not capture one chart's runtime: several charts
 * can declare the same script and would otherwise overwrite each other's
 * closure. The template stays stateless and looks up the owning runtime through
 * the token that the chart put into `indicator.extendData`.
 */
const targets = new Map<string, { runtime: PineScriptRuntimeImpl, entry: ScriptEntry }>()

let runtimeSequence = 0

/** Two synthetic bars: enough for any approved built-in to produce a value. */
const PROBE_BARS: readonly PineScriptBar[] = Object.freeze([
  { timestamp: 0, open: 1, high: 1, low: 1, close: 1, volume: 1 },
  { timestamp: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 }
])

function emptyPoints (length: number): PineScriptPoint[] {
  const points: PineScriptPoint[] = new Array(length)
  for (let index = 0; index < length; index++) points[index] = {}
  return points
}

/** The exact own keys each visual kind may carry. */
const HLINE_VISUAL_KEYS: readonly string[] = Object.freeze(['index', 'kind', 'price', 'title'])
const LABEL_VISUAL_KEYS: readonly string[] = Object.freeze(['index', 'kind', 'text', 'x', 'y'])
const LINE_VISUAL_KEYS: readonly string[] = Object.freeze(['index', 'kind', 'x1', 'x2', 'y1', 'y2'])
const SHAPE_VISUAL_KEYS: readonly string[] = Object.freeze(['index', 'kind', 'title', 'values'])
/** The one visual field a writer may omit; every other key is required. */
const SHAPE_VISUAL_OPTIONAL_KEYS: readonly string[] = Object.freeze(['size'])
/** The five sizes Core can name; `auto` never reaches the wire. */
const SHAPE_SIZES: ReadonlySet<string> = new Set(['tiny', 'small', 'normal', 'large', 'huge'])
const BOX_VISUAL_KEYS: readonly string[] = Object.freeze(['index', 'kind', 'left', 'top', 'right', 'bottom'])
/** The two colours a box may omit: absent means "the template's own colour". */
const BOX_VISUAL_OPTIONAL_KEYS: readonly string[] = Object.freeze(['borderColor', 'bgColor'])
/** The one colour spelling Core writes: eight lower-case hex digits. */
const COLOR_PATTERN = /^#[0-9a-f]{8}$/

/** Whether a record carries exactly `keys` as its own enumerable keys. */
function hasOnlyKeys (value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value)
  return own.length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value, key))
}

/** Whether a record carries every required key and nothing outside them plus `optional`. */
function hasKeysWithin (
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[]
): boolean {
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) return false
  }
  return required.every(key => Object.prototype.hasOwnProperty.call(value, key))
}

/** Values per plot → Core points, one per bar, only finite values kept. */
function toPoints (values: Array<Array<number | null>>, barCount: number): PineScriptPoint[] {
  const points = emptyPoints(barCount)
  for (let slot = 0; slot < values.length; slot++) {
    const series = values[slot]
    if (series === undefined) continue
    const key = plotFigureKey(slot)
    const length = Math.min(barCount, series.length)
    for (let index = 0; index < length; index++) {
      const value = series[index]
      if (typeof value === 'number' && Number.isFinite(value)) {
        points[index]![key] = value
      }
    }
  }
  return points
}

/** Identity of one bar list, used to avoid recomputing an unchanged chart. */
function barKeyOf (bars: readonly PineScriptBar[]): string {
  const first = bars[0]
  const last = bars[bars.length - 1]
  return `${bars.length}|${first?.timestamp ?? 0}|${last?.timestamp ?? 0}|${last?.close ?? 'na'}`
}

function readDiagnostic (value: unknown): PineScriptDiagnostic {
  const record = (typeof value === 'object' && value !== null ? value : {}) as Partial<PineScriptDiagnostic>
  return {
    code: typeof record.code === 'string' ? record.code : 'E_RUNTIME',
    message: typeof record.message === 'string' ? record.message : 'The script failed.',
    line: typeof record.line === 'number' ? record.line : 1,
    column: typeof record.column === 'number' ? record.column : 1
  }
}

/**
 * Builds the Core template for one script.
 *
 * Figures are declared from the plot titles the runtime discovered, so a script
 * with two `plot` calls draws two lines on one indicator instead of two
 * indicators — one execution, one legend row, one worker.
 */
export function createPineScriptTemplate (name: string, shortName: string, titles: readonly string[]): CoreIndicatorTemplate<PineScriptPoint, unknown, unknown> {
  return {
    name,
    shortName,
    series: 'price',
    precision: 2,
    shouldOhlc: false,
    figures: titles.map((title, index) => ({ key: plotFigureKey(index), title, type: 'line' })),
    styles: {
      lines: titles.map((_, index) => ({ color: plotColor(index), size: 1, style: 'solid', smooth: false }))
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

class PineScriptRuntimeImpl implements PineScriptRuntime {
  private readonly _id = ++runtimeSequence
  private readonly _createWorker: () => WorkerPort | null
  private readonly _timeoutMs: number
  private readonly _onScriptReady: ((handle: PineScriptHandle) => void) | null
  private readonly _onScriptVisuals: ((handle: PineScriptHandle, visuals: PineScriptVisual[]) => void) | null
  private _entries: ScriptEntry[] = []
  private _marketData: PineScriptMarketDataInput | null = null
  private _disposed = false

  constructor (options: PineScriptRuntimeOptions) {
    this._createWorker = options.createWorker
    this._onScriptReady = options.onScriptReady ?? null
    this._onScriptVisuals = options.onScriptVisuals ?? null
    this._marketData = options.marketData ?? null
    const requested = options.timeoutMs
    // The budget can only be tightened: a host must not be able to turn a
    // bounded calculation into an unbounded one.
    this._timeoutMs = typeof requested === 'number' && Number.isFinite(requested) && requested > 0
      ? Math.min(requested, PINE_SCRIPT_TIMEOUT_MS)
      : PINE_SCRIPT_TIMEOUT_MS
  }

  compile (value: unknown): PineScriptDeclarationResult {
    return compilePineScriptDeclarations(value)
  }

  apply (scripts: PineScriptCompiled[]): PineScriptHandle[] {
    this.releaseAll()
    this._entries = scripts.map(script => {
      const token = `${this._id}:${script.id}:${script.revision}`
      const handle: PineScriptHandle = {
        id: script.id,
        name: script.name,
        shortName: `${PINE_SCRIPT_LABEL_PREFIX}${script.id}`,
        token,
        visible: script.visible,
        titles: []
      }
      const entry: ScriptEntry = {
        script,
        handle,
        status: { id: script.id, state: 'loading' },
        worker: null,
        workerUnavailable: false,
        pending: [],
        titles: null,
        values: null,
        visuals: null,
        cacheKey: null,
        generation: 0
      }
      targets.set(token, { runtime: this, entry })
      return entry
    })
    // Plot slots are a property of the source, not of the chart data, so they
    // are discovered once per revision with synthetic bars. The chart is told
    // through `onScriptReady` when the slots — and therefore the figures — exist.
    //
    // With market data present the probe still uses synthetic bars, but its own
    // bundle: the interpreter requires a bundle whose primary matches the run's
    // bars, and the host's bundle is aligned with the chart's thousands, not with
    // these two. The synthetic primary shares no session with the daily series, so
    // every projected value is `null` and no future value is read.
    const probe = this._marketData === null ? null : createProbeMarketData(this._marketData)
    this._entries.forEach(entry => {
      this.request(entry, probe === null ? PROBE_BARS : probe.bars, 'probe', undefined, undefined, probe)
    })
    return this._entries.map(entry => ({ ...entry.handle, titles: [...entry.handle.titles] }))
  }

  setMarketData (marketData: PineScriptMarketDataInput | null): void {
    this._marketData = marketData
  }

  getDeclarations (): PineScriptDeclaration[] {
    return this._entries.map(entry => toPineScriptDeclaration(entry.script))
  }

  getStatuses (): PineScriptStatus[] {
    return this._entries.map(entry => ({ ...entry.status }))
  }

  getVisuals (id: string): PineScriptVisual[] {
    const entry = this._entries.find(candidate => candidate.script.id === id)
    if (entry === undefined || entry.visuals === null) return []
    return entry.visuals.map(visual => ({ ...visual }))
  }

  dispose (): void {
    if (this._disposed) return
    this._disposed = true
    this.releaseAll()
    this._entries = []
  }

  /**
   * Resolves one script's points for the chart's current bars.
   *
   * Returns a cached result when the bars are unchanged, joins the in-flight
   * request when the bars match it, and otherwise sends a new one.
   */
  calculate (entry: ScriptEntry, dataList: KLineData[]): PineScriptPoint[] | Promise<PineScriptPoint[]> {
    const length = dataList.length
    if (this._disposed || !this._entries.includes(entry)) {
      return emptyPoints(length)
    }
    if (length > MAX_PINE_SCRIPT_BARS) {
      // A chart with more bars than the budget is refused as a whole: the line
      // goes empty and the status says why, instead of computing a partial one.
      this.setError(entry, {
        code: 'E_RESOURCE_LIMIT',
        message: `At most ${MAX_PINE_SCRIPT_BARS} bars can be calculated.`,
        line: 1,
        column: 1
      })
      return emptyPoints(length)
    }
    if (length === 0) {
      return emptyPoints(0)
    }
    const bars = toPineScriptBars(dataList)
    const barKey = barKeyOf(bars)
    if (entry.cacheKey === barKey && entry.values !== null) {
      return toPoints(entry.values, length)
    }
    const joined = entry.pending.find(request => request.kind === 'calc' && request.barKey === barKey)
    if (joined !== undefined) {
      return new Promise<PineScriptPoint[]>(resolve => {
        // Every caller of the same bar list gets its own settled promise, so a
        // second `calc` from Core cannot steal or lose the first one's result.
        const original = joined.resolve
        joined.resolve = points => {
          original(points)
          resolve(points)
        }
      })
    }
    return new Promise<PineScriptPoint[]>(resolve => {
      this.request(entry, bars, 'calc', resolve, barKey)
    })
  }

  private request (
    entry: ScriptEntry,
    bars: readonly PineScriptBar[],
    kind: 'probe' | 'calc',
    resolve: (points: PineScriptPoint[]) => void = () => {},
    barKey: string = barKeyOf(bars),
    probe: { readonly bars: readonly PineScriptBar[], readonly bundle: unknown } | null = null
  ): void {
    const worker = this.ensureWorker(entry)
    if (worker === null) {
      this.setError(entry, { code: 'E_WORKER_UNAVAILABLE', message: 'This environment cannot create a worker.', line: 1, column: 1 })
      resolve(emptyPoints(bars.length))
      return
    }
    // A newer calculation supersedes any calc still in flight for this script:
    // keeping both would queue two runs on one worker and could paint a stale
    // line when the older answer happened to arrive last.
    if (kind === 'calc') {
      entry.pending.filter(request => request.kind === 'calc').forEach(request => {
        this.settle(entry, request)
        request.resolve(emptyPoints(request.barCount))
      })
    }
    const id = `${entry.handle.token}:${kind}:${++entry.generation}`
    const pending: PendingRequest = { id, kind, barCount: bars.length, barKey, resolve, timer: null }
    pending.timer = setTimeout(() => { this.handleDeadline(entry) }, this._timeoutMs)
    entry.pending.push(pending)
    try {
      worker.postMessage(this.requestMessage(entry, id, bars, kind, probe))
    } catch {
      this.settle(entry, pending)
      this.setError(entry, { code: 'E_WORKER_UNAVAILABLE', message: 'The worker refused the request.', line: 1, column: 1 })
      resolve(emptyPoints(bars.length))
    }
  }

  /**
   * The one place a worker message is assembled.
   *
   * Probe and calculation differ only in which bundle they carry, and both must
   * omit a key rather than send `undefined`: a structured clone of `undefined`
   * still produces a property whose value is not JSON. Keeping both paths here
   * is what stops the two from drifting into different field names.
   */
  private requestMessage (
    entry: ScriptEntry,
    id: string,
    bars: readonly PineScriptBar[],
    kind: 'probe' | 'calc',
    probe: { readonly bundle: unknown } | null
  ): PineScriptWorkerRequest {
    const message: PineScriptWorkerRequest = { kind: 'run', id, source: entry.script.source, languageProfile: entry.script.languageVersion, bars }
    const data = this._marketData
    if (data === null) return message
    message.marketDataBundle = kind === 'probe' && probe !== null ? probe.bundle : data.marketDataBundle
    if (data.dailyMarketData !== undefined) message.dailyMarketData = data.dailyMarketData
    return message
  }

  private ensureWorker (entry: ScriptEntry): WorkerPort | null {
    if (this._disposed) return null
    if (entry.worker !== null) return entry.worker
    if (entry.workerUnavailable) return null
    let worker: WorkerPort | null = null
    try {
      worker = this._createWorker()
    } catch {
      worker = null
    }
    if (worker === null) {
      entry.workerUnavailable = true
      return null
    }
    // One listener per worker, installed at creation: the entry it belongs to
    // never changes, so no listener bookkeeping is needed on release.
    worker.addEventListener('message', (event: unknown) => { this.handleMessage(entry, event) })
    worker.addEventListener('error', () => { this.handleWorkerError(entry) })
    entry.worker = worker
    return worker
  }

  private releaseWorker (entry: ScriptEntry): void {
    if (entry.worker === null) return
    try {
      entry.worker.terminate()
    } catch {
      // A worker that is already gone needs no further handling.
    }
    entry.worker = null
  }

  private handleMessage (entry: ScriptEntry, event: unknown): void {
    if (this._disposed) return
    const data = (event as { data?: unknown } | null)?.data
    if (typeof data !== 'object' || data === null) return
    const response = data as Partial<PineScriptWorkerResponse>
    if (typeof response.id !== 'string') return
    const pending = entry.pending.find(request => request.id === response.id)
    if (pending === undefined) {
      // Late answer for a request that was already settled, timed out or replaced.
      return
    }
    this.settle(entry, pending)
    if (response.kind === 'error') {
      this.setError(entry, readDiagnostic((response as { error?: unknown }).error))
      pending.resolve(emptyPoints(pending.barCount))
      return
    }
    if (response.kind !== 'result') return
    const result = (response as { result?: unknown }).result
    const success = (typeof result === 'object' && result !== null ? result : {}) as { ok?: unknown, plots?: unknown, visuals?: unknown }
    if (success.ok !== true || !Array.isArray(success.plots)) {
      this.setError(entry, { code: 'E_PROTOCOL', message: 'The worker returned a malformed result.', line: 1, column: 1 })
      pending.resolve(emptyPoints(pending.barCount))
      return
    }
    const values: Array<Array<number | null>> = []
    const titles: string[] = []
    const plots = success.plots as Array<{ title?: unknown, values?: unknown }>
    for (let slot = 0; slot < plots.length; slot++) {
      const plot = plots[slot]
      const raw = plot?.values
      if (!Array.isArray(raw) || raw.length !== pending.barCount) {
        this.setError(entry, { code: 'E_PROTOCOL', message: 'The worker returned a plot with the wrong length.', line: 1, column: 1 })
        pending.resolve(emptyPoints(pending.barCount))
        return
      }
      const series: Array<number | null> = new Array(raw.length)
      for (let index = 0; index < raw.length; index++) {
        const value = raw[index]
        series[index] = typeof value === 'number' && Number.isFinite(value) ? value : null
      }
      values.push(series)
      titles.push(typeof plot?.title === 'string' ? plot.title : `plot ${slot + 1}`)
    }
    const visuals = this.readVisuals(success.visuals, pending.barCount)
    if (visuals === null) {
      this.setError(entry, { code: 'E_PROTOCOL', message: 'The worker returned a malformed visual output.', line: 1, column: 1 })
      pending.resolve(emptyPoints(pending.barCount))
      return
    }
    if (pending.kind === 'probe') {
      // The probe only exists to discover the slots; its values are synthetic
      // and must never reach the cache the chart reads. Its levels are stored
      // (a level does not depend on the bars) but not announced, so nothing is
      // drawn before the chart has data of its own.
      entry.visuals = visuals
      if (entry.titles === null && this.hasOutputs(entry, titles)) {
        entry.titles = titles
        entry.handle.titles = [...titles]
        this.registerTemplate(entry)
        this._onScriptReady?.({ ...entry.handle, titles: [...titles] })
      }
      return
    }
    entry.status = { id: entry.script.id, state: 'ready' }
    entry.values = values
    entry.visuals = visuals
    entry.cacheKey = pending.barKey
    if (entry.titles === null) {
      // A calc can win the race against the probe (a chart may ask for data
      // before the synthetic run answered); it discovers the slots just as well.
      entry.titles = titles
      entry.handle.titles = [...titles]
      this.registerTemplate(entry)
      this._onScriptReady?.({ ...entry.handle, titles: [...titles] })
    }
    // Announced after the cache is updated, so a listener that reads the runtime
    // back (`getVisuals`) sees the same list it is being handed.
    this._onScriptVisuals?.({ ...entry.handle, titles: [...(entry.titles ?? [])] }, visuals.map(visual => ({ ...visual })))
    pending.resolve(toPoints(values, pending.barCount))
  }

  /**
   * Narrows the worker's visual outputs, or `null` when one is malformed.
   *
   * The page keeps its own copy of this check rather than trusting the worker:
   * `pine-script-ts` already refuses an unknown tag on its side, but the page
   * cannot assume the bundle it received is the one it shipped with. `index`
   * must equal the entry's position because the list is defined to be in source
   * order, and every visual is drawn by that position.
   *
   * Each kind is checked against its own exact key set, for the same reason the
   * worker checks it: the tag is the schema version, so a `line` carrying a
   * `title` is not an older or newer line, it is a payload this build never
   * produced. An unknown tag refuses the whole list — skipping one entry would
   * draw a chart that disagrees with the source — and the caller turns that into
   * `E_PROTOCOL` and an empty layer.
   */
  private readVisuals (value: unknown, barCount: number): PineScriptVisual[] | null {
    if (!Array.isArray(value)) return null
    const visuals: PineScriptVisual[] = []
    for (let index = 0; index < value.length; index++) {
      const raw = value[index] as Record<string, unknown> | null | undefined
      if (typeof raw !== 'object' || raw === null) return null
      if (raw['index'] !== index) return null
      const kind = raw['kind']
      if (kind === 'hline') {
        if (!hasOnlyKeys(raw, HLINE_VISUAL_KEYS)) return null
        const title = raw['title']
        const price = raw['price']
        if (typeof title !== 'string') return null
        if (!(price === null || (typeof price === 'number' && Number.isFinite(price)))) return null
        visuals.push({ kind: 'hline', index, title, price: price ?? null })
        continue
      }
      if (kind === 'label') {
        if (!hasOnlyKeys(raw, LABEL_VISUAL_KEYS)) return null
        const x = raw['x']
        const y = raw['y']
        const text = raw['text']
        // The same two gates a line gets, plus the text rule: an anchor with an
        // empty string is a drawing with nothing to draw.
        if (typeof x !== 'number' || !Number.isSafeInteger(x)) return null
        if (typeof y !== 'number' || !Number.isFinite(y)) return null
        if (typeof text !== 'string' || text.length === 0) return null
        visuals.push({ kind: 'label', index, x, y, text })
        continue
      }
      if (kind === 'shape') {
        if (!hasKeysWithin(raw, SHAPE_VISUAL_KEYS, SHAPE_VISUAL_OPTIONAL_KEYS)) return null
        const title = raw['title']
        const values = raw['values']
        if (typeof title !== 'string') return null
        // A shape is a per-bar series, so its length is the same promise a plot
        // makes; a shorter payload would silently move every marker after the gap.
        if (!Array.isArray(values) || values.length !== barCount) return null
        const series: Array<number | null> = new Array(values.length)
        for (let slot = 0; slot < values.length; slot++) {
          const value = values[slot]
          if (value === null) {
            series[slot] = null
          } else if (typeof value === 'number' && Number.isFinite(value)) {
            series[slot] = value
          } else {
            return null
          }
        }
        const size = raw['size']
        if (size === undefined) {
          visuals.push({ kind: 'shape', index, title, values: series })
          continue
        }
        if (typeof size !== 'string' || !SHAPE_SIZES.has(size)) return null
        visuals.push({ kind: 'shape', index, title, size: size as PineScriptShapeVisual['size'], values: series })
        continue
      }
      if (kind === 'box') {
        if (!hasKeysWithin(raw, BOX_VISUAL_KEYS, BOX_VISUAL_OPTIONAL_KEYS)) return null
        const left = raw['left']
        const top = raw['top']
        const right = raw['right']
        const bottom = raw['bottom']
        // The same two gates a line's endpoints get: a bar index names a bar
        // exactly, a price only has to be finite. Either edge may lie outside the
        // bar array — that is a rectangle the script drew partly off-screen, not a
        // malformed payload, and clamping it here would move the drawing.
        if (typeof left !== 'number' || !Number.isSafeInteger(left)) return null
        if (typeof right !== 'number' || !Number.isSafeInteger(right)) return null
        if (typeof top !== 'number' || !Number.isFinite(top)) return null
        if (typeof bottom !== 'number' || !Number.isFinite(bottom)) return null
        const borderColor = raw['borderColor']
        const bgColor = raw['bgColor']
        // A colour is either absent or the canonical spelling. `undefined` passes
        // the second test only when the key is absent, which is exactly the case
        // that means "the script did not name one".
        if (borderColor !== undefined && (typeof borderColor !== 'string' || !COLOR_PATTERN.test(borderColor))) return null
        if (bgColor !== undefined && (typeof bgColor !== 'string' || !COLOR_PATTERN.test(bgColor))) return null
        visuals.push({
          kind: 'box',
          index,
          left,
          top,
          right,
          bottom,
          ...(borderColor === undefined ? {} : { borderColor }),
          ...(bgColor === undefined ? {} : { bgColor })
        })
        continue
      }
      if (kind === 'line') {
        if (!hasOnlyKeys(raw, LINE_VISUAL_KEYS)) return null
        const x1 = raw['x1']
        const y1 = raw['y1']
        const x2 = raw['x2']
        const y2 = raw['y2']
        // A bar index must name a bar exactly; a price only has to be finite.
        // Anything else is a payload the runtime could not have produced.
        if (typeof x1 !== 'number' || !Number.isSafeInteger(x1)) return null
        if (typeof x2 !== 'number' || !Number.isSafeInteger(x2)) return null
        if (typeof y1 !== 'number' || !Number.isFinite(y1)) return null
        if (typeof y2 !== 'number' || !Number.isFinite(y2)) return null
        visuals.push({ kind: 'line', index, x1, y1, x2, y2 })
        continue
      }
      return null
    }
    return visuals
  }

  private handleWorkerError (entry: ScriptEntry): void {
    if (this._disposed) return
    this.releaseWorker(entry)
    this.failAll(entry, { code: 'E_WORKER_UNAVAILABLE', message: 'The worker stopped unexpectedly.', line: 1, column: 1 })
  }

  private handleDeadline (entry: ScriptEntry): void {
    if (entry.pending.length === 0) return
    // A stuck worker is replaced instead of being waited for; the next `calc`
    // creates a fresh one and retries with the chart's current bars.
    this.releaseWorker(entry)
    this.failAll(entry, { code: 'E_EXECUTION_TIMEOUT', message: `The script did not finish within ${this._timeoutMs} ms.`, line: 1, column: 1 })
  }

  private failAll (entry: ScriptEntry, diagnostic: PineScriptDiagnostic): void {
    const pending = [...entry.pending]
    entry.pending = []
    pending.forEach(request => {
      if (request.timer !== null) clearTimeout(request.timer)
    })
    this.setError(entry, diagnostic)
    pending.forEach(request => { request.resolve(emptyPoints(request.barCount)) })
  }

  /** Removes one request from the pending list and clears its timer. */
  private settle (entry: ScriptEntry, request: PendingRequest): void {
    if (request.timer !== null) clearTimeout(request.timer)
    const index = entry.pending.indexOf(request)
    if (index >= 0) entry.pending.splice(index, 1)
  }

  /**
   * Whether a script has anything the chart has to draw.
   *
   * A script with only `hline` calls plots nothing, but its levels still have to
   * be recalculated against the chart's own bars — the levels are read from the
   * source, not from the probe's synthetic ones. The indicator is what makes Core
   * ask for a calculation, so a levels-only script gets one with no figures.
   * A script with neither plots nor levels stays without an indicator, exactly
   * as before.
   */
  private hasOutputs (entry: ScriptEntry, titles: readonly string[]): boolean {
    return titles.length > 0 || (entry.visuals?.length ?? 0) > 0
  }

  private registerTemplate (entry: ScriptEntry): void {
    const titles = entry.titles ?? []
    if (!this.hasOutputs(entry, titles)) return
    // Registering the same name twice is idempotent: the template is stateless
    // and the name already carries id, version and fingerprint.
    registerIndicator(createPineScriptTemplate(entry.script.name, entry.handle.shortName, titles) as CoreIndicatorTemplate<unknown, unknown, unknown>)
  }

  private setError (entry: ScriptEntry, diagnostic: PineScriptDiagnostic): void {
    entry.status = {
      id: entry.script.id,
      state: 'error',
      code: diagnostic.code,
      message: diagnostic.message,
      line: diagnostic.line,
      column: diagnostic.column
    }
    entry.cacheKey = null
    entry.values = null
    // A failed revision draws nothing: keeping the previous levels would leave a
    // line on the chart that the current source no longer declares.
    const had = entry.visuals !== null
    entry.visuals = null
    if (had) this._onScriptVisuals?.({ ...entry.handle, titles: [...(entry.titles ?? [])] }, [])
  }

  private releaseAll (): void {
    this._entries.forEach(entry => {
      const pending = [...entry.pending]
      entry.pending = []
      pending.forEach(request => {
        if (request.timer !== null) clearTimeout(request.timer)
        // A promise must settle even when the runtime is torn down: the chart
        // would otherwise wait forever for a line that will never be drawn.
        request.resolve(emptyPoints(request.barCount))
      })
      this.releaseWorker(entry)
      targets.delete(entry.handle.token)
    })
    this._entries = []
  }
}

/**
 * Creates a runtime for one chart.
 *
 * The runtime does not create a worker until the first script is applied, so a
 * chart without scripts (the default) pays nothing.
 */
export function createPineScriptRuntime (options: PineScriptRuntimeOptions): PineScriptRuntime {
  return new PineScriptRuntimeImpl(options)
}
