/**
 * P6: the per-chart runtime, driven by a fake worker.
 *
 * jsdom has no `Worker`, so the runtime is always constructed with an injected
 * factory. The fake records what crossed the boundary and replays responses
 * synchronously, which is enough to pin the protocol, the cache and the
 * settlement rules without a browser.
 */

import type { KLineData } from 'klinecharts'
import type { WorkerPort } from 'pine-script-ts'
import { afterEach, describe, expect, test } from 'vitest'

import { compilePineScriptDeclarations, type PineScriptCompiled } from './declaration'
import { MAX_PINE_SCRIPT_BARS } from './limits'
import { createPineScriptRuntime, createPineScriptTemplate, type PineScriptHandle, type PineScriptRuntime } from './runtime'
import type { PineScriptMarketDataInput } from './market-data'
import type { PineScriptVisual } from './protocol'

interface PostedRequest {
  kind: string
  id: string
  source: string
  bars: Array<{ timestamp: number, close: number | null }>
  marketDataBundle?: unknown
  dailyMarketData?: unknown
}

class FakeWorker implements WorkerPort {
  readonly posted: PostedRequest[] = []
  terminations = 0
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>()

  postMessage (message: unknown): void {
    this.posted.push(message as PostedRequest)
  }

  addEventListener (type: 'message' | 'error', listener: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set<(event: unknown) => void>()
    set.add(listener)
    this.listeners.set(type, set)
  }

  removeEventListener (type: 'message' | 'error', listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener)
  }

  terminate (): void {
    this.terminations += 1
  }

  reply (payload: unknown): void {
    for (const listener of this.listeners.get('message') ?? []) listener({ data: payload })
  }

  fail (): void {
    for (const listener of this.listeners.get('error') ?? []) listener({})
  }

  get last (): PostedRequest {
    const request = this.posted[this.posted.length - 1]
    if (request === undefined) throw new Error('no request was posted')
    return request
  }
}

function bars (count: number): KLineData[] {
  return Array.from({ length: count }, (_, index) => ({
    timestamp: 1_700_000_000_000 + index * 60_000,
    open: 100 + index,
    high: 101 + index,
    low: 99 + index,
    close: 100 + index,
    volume: 10
  }))
}

function resultOf (values: Array<Array<number | null>>, titles = ['avg'], visuals: unknown[] = []): unknown {
  return {
    kind: 'result',
    id: '',
    result: {
      ok: true,
      barCount: values[0]?.length ?? 0,
      metadata: { title: 'x' },
      plots: values.map((series, index) => ({ title: titles[index] ?? `plot ${index + 1}`, values: series })),
      visuals
    }
  }
}

interface Harness {
  runtime: PineScriptRuntime
  workers: FakeWorker[]
  ready: PineScriptHandle[]
  announced: Array<{ id: string, visuals: PineScriptVisual[] }>
  script: PineScriptCompiled
}

function harness (options: { timeoutMs?: number, marketData?: PineScriptMarketDataInput | null } = {}): Harness {
  const workers: FakeWorker[] = []
  const ready: PineScriptHandle[] = []
  const announced: Array<{ id: string, visuals: PineScriptVisual[] }> = []
  const compiled = compilePineScriptDeclarations([{ id: 'a', languageVersion: 6, source: '//@version=6\nplot(close)\n', visible: true }])
  if (!compiled.ok || compiled.scripts[0] === undefined) throw new Error('fixture failed to compile')
  const runtime = createPineScriptRuntime({
    createWorker: () => {
      const worker = new FakeWorker()
      workers.push(worker)
      return worker
    },
    marketData: options.marketData ?? null,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    onScriptReady: handle => { ready.push(handle) },
    onScriptVisuals: (handle, visuals) => { announced.push({ id: handle.id, visuals }) }
  })
  return { runtime, workers, ready, announced, script: compiled.scripts[0] }
}

/** Applies the script, answers the probe and returns a chart-ready template. */
function start (options: { timeoutMs?: number, titles?: string[], marketData?: PineScriptMarketDataInput | null } = {}): Harness & { template: ReturnType<typeof createPineScriptTemplate>, handle: PineScriptHandle } {
  const h = harness(options)
  const [initial] = h.runtime.apply([h.script])
  if (initial === undefined) throw new Error('apply returned no handle')
  const probe = h.workers[0]?.last
  if (probe === undefined) throw new Error('no probe was sent')
  const titles = options.titles ?? ['avg']
  h.workers[0]?.reply({ ...(resultOf(titles.map(() => new Array(2).fill(null)), titles) as object), id: probe.id })
  const handle = h.ready[0]
  if (handle === undefined) throw new Error('onScriptReady was not called')
  return { ...h, handle, template: createPineScriptTemplate(handle.name, handle.shortName, handle.titles) }
}

const runtimes: PineScriptRuntime[] = []
afterEach(() => {
  runtimes.splice(0).forEach(runtime => { runtime.dispose() })
})

describe('apply and probe', () => {
  test('sends one probe per script with synthetic bars', () => {
    const h = harness()
    runtimes.push(h.runtime)
    const handles = h.runtime.apply([h.script])
    expect(handles).toHaveLength(1)
    const request = h.workers[0]?.last
    expect(request?.kind).toBe('run')
    expect(request?.source).toBe(h.script.source)
    expect(request?.bars).toHaveLength(2)
  })

  test('discovers plot slots and reports the titles exactly once', () => {
    const h = start({ titles: ['avg', 'slow'] })
    runtimes.push(h.runtime)
    expect(h.ready).toHaveLength(1)
    expect(h.ready[0]?.titles).toEqual(['avg', 'slow'])
    expect(h.handle.titles).toEqual(['avg', 'slow'])
    expect(h.handle.name).toContain(h.script.revision)
  })

  test('a probe error is reported as an error status with its position', () => {
    const h = harness()
    runtimes.push(h.runtime)
    h.runtime.apply([h.script])
    const probe = h.workers[0]?.last
    h.workers[0]?.reply({
      kind: 'error',
      id: probe?.id ?? '',
      error: { code: 'E_UNKNOWN_IDENTIFIER', message: 'unknown a', line: 3, column: 5 }
    })
    expect(h.ready).toHaveLength(0)
    expect(h.runtime.getStatuses()).toEqual([
      { id: 'a', state: 'error', code: 'E_UNKNOWN_IDENTIFIER', message: 'unknown a', line: 3, column: 5 }
    ])
  })

  test('an environment without Worker reports E_WORKER_UNAVAILABLE', () => {
    const runtime = createPineScriptRuntime({ createWorker: () => null })
    runtimes.push(runtime)
    const compiled = compilePineScriptDeclarations([{ id: 'a', languageVersion: 6, source: '//@version=6\nplot(close)\n', visible: true }])
    if (!compiled.ok) throw new Error('fixture failed')
    runtime.apply(compiled.scripts)
    expect(runtime.getStatuses()[0]?.code).toBe('E_WORKER_UNAVAILABLE')
  })
})

describe('calculate', () => {
  test('maps values to one point per bar and leaves na out', async () => {
    const h = start({ titles: ['avg', 'slow'] })
    runtimes.push(h.runtime)
    const data = bars(4)
    const pending = h.template.calc(data, { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    expect(request?.bars).toHaveLength(4)
    h.workers[0]?.reply({
      ...(resultOf([[null, 101, 102, null], [null, null, 5, 6]], ['avg', 'slow']) as object),
      id: request?.id ?? ''
    })
    const points = await pending
    expect(points).toHaveLength(4)
    expect(points[0]).toEqual({})
    expect(points[1]).toEqual({ plot0: 101 })
    expect(points[2]).toEqual({ plot0: 102, plot1: 5 })
    expect(points[3]).toEqual({ plot1: 6 })
  })

  test('an unchanged bar list is served from the cache', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const data = bars(3)
    const first = h.template.calc(data, { extendData: h.handle.token } as never)
    h.workers[0]?.reply({ ...(resultOf([[1, 2, 3]]) as object), id: h.workers[0].last.id })
    const points = await first
    const sent = h.workers[0]?.posted.length ?? 0
    const again = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    expect(Array.isArray(again)).toBe(true)
    expect(await again).toEqual(points)
    expect(h.workers[0]?.posted.length).toBe(sent)
  })

  test('a changed last bar triggers a new request', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const first = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    h.workers[0]?.reply({ ...(resultOf([[1, 2, 3]]) as object), id: h.workers[0].last.id })
    await first
    const sent = h.workers[0]?.posted.length ?? 0
    const moved = bars(3)
    moved[2] = { ...moved[2]!, close: 999 } as KLineData
    const next = h.template.calc(moved, { extendData: h.handle.token } as never)
    expect(h.workers[0]?.posted.length).toBe(sent + 1)
    h.workers[0]?.reply({ ...(resultOf([[1, 2, 999]]) as object), id: h.workers[0].last.id })
    expect((await next)[2]).toEqual({ plot0: 999 })
  })

  test('a plot with the wrong length is a protocol error, not a partial line', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(4), { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    h.workers[0]?.reply({
      kind: 'result',
      id: request?.id ?? '',
      result: { ok: true, barCount: 4, metadata: { title: 'x' }, plots: [{ title: 'avg', values: [1, 2] }], visuals: [] }
    })
    expect((await pending).every(point => Object.keys(point).length === 0)).toBe(true)
    expect(h.runtime.getStatuses()[0]?.code).toBe('E_PROTOCOL')
  })

  test('more bars than the budget is refused without a request', () => {
    const h = start()
    runtimes.push(h.runtime)
    const sent = h.workers[0]?.posted.length ?? 0
    const points = h.template.calc(bars(MAX_PINE_SCRIPT_BARS + 1), { extendData: h.handle.token } as never)
    expect(Array.isArray(points)).toBe(true)
    expect((points as unknown[]).length).toBe(MAX_PINE_SCRIPT_BARS + 1)
    expect(h.workers[0]?.posted.length).toBe(sent)
    expect(h.runtime.getStatuses()[0]?.code).toBe('E_RESOURCE_LIMIT')
  })

  test('a late answer for a replaced request is ignored', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const first = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    const stale = h.workers[0]?.last
    // A second, different bar list settles first.
    const second = h.template.calc(bars(4), { extendData: h.handle.token } as never)
    const fresh = h.workers[0]?.last
    h.workers[0]?.reply({ ...(resultOf([[7, 7, 7, 7]]) as object), id: fresh?.id ?? '' })
    await second
    // The stale answer arrives afterwards and must not resurrect anything.
    h.workers[0]?.reply({ ...(resultOf([[1, 1, 1]]) as object), id: stale?.id ?? '' })
    const firstPoints = await first
    expect(firstPoints.every(point => Object.keys(point).length === 0)).toBe(true)
  })
})

describe('lifecycle', () => {
  test('a timeout reports E_EXECUTION_TIMEOUT and empties the line', async () => {
    const h = start({ timeoutMs: 20 })
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    const points = await pending
    expect(points.every(point => Object.keys(point).length === 0)).toBe(true)
    expect(h.runtime.getStatuses()[0]?.code).toBe('E_EXECUTION_TIMEOUT')
    // The stuck worker is replaced rather than reused.
    expect(h.workers[0]?.terminations).toBe(1)
  })

  test('a worker error settles the request and empties the line', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    h.workers[0]?.fail()
    expect((await pending).every(point => Object.keys(point).length === 0)).toBe(true)
    expect(h.runtime.getStatuses()[0]?.code).toBe('E_WORKER_UNAVAILABLE')
  })

  test('dispose terminates every worker and makes calculation empty', async () => {
    const h = start()
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    h.runtime.dispose()
    expect((await pending).every(point => Object.keys(point).length === 0)).toBe(true)
    expect(h.workers.every(worker => worker.terminations >= 1)).toBe(true)
    const after = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    expect(Array.isArray(after)).toBe(true)
  })

  test('applying a new list releases the previous workers', () => {
    const h = start()
    runtimes.push(h.runtime)
    h.runtime.apply([])
    expect(h.workers[0]?.terminations).toBe(1)
    expect(h.runtime.getDeclarations()).toEqual([])
  })

  test('a template with an unknown token degrades to empty points', () => {
    const template = createPineScriptTemplate('nobody', 'nobody', ['avg'])
    const points = template.calc?.(bars(2), { extendData: 'missing' } as never) as unknown[]
    expect(points).toHaveLength(2)
    expect(points.every(point => Object.keys(point as object).length === 0)).toBe(true)
  })
})

describe('visual outputs', () => {
  const level = (price: number | null, index = 0, title = 'level'): PineScriptVisual => ({ kind: 'hline', index, title, price })
  const anchorOf = (x: number, y: number, text = 'entry', index = 0): PineScriptVisual => ({
  kind: 'label',
  index,
  x,
  y,
  text
})

const segment = (x1: number, y1: number, x2: number, y2: number, index = 0): PineScriptVisual => ({ kind: 'line', index, x1, y1, x2, y2 })

  test('a calculation announces its levels in source order', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    h.workers[0]?.reply({
      ...(resultOf([[1, 2, 3]], ['avg'], [level(20), level(30, 1, 'upper')]) as object),
      id: request?.id ?? ''
    })
    await pending
    expect(h.announced).toHaveLength(1)
    expect(h.announced[0]?.visuals).toEqual([level(20), level(30, 1, 'upper')])
    expect(h.runtime.getVisuals('a')).toEqual([level(20), level(30, 1, 'upper')])
  })

  test('a levels-only script still gets an indicator, so the chart calculates it', () => {
    const h = harness()
    runtimes.push(h.runtime)
    h.runtime.apply([h.script])
    const probe = h.workers[0]?.last
    h.workers[0]?.reply({ ...(resultOf([], [], [level(20)]) as object), id: probe?.id ?? '' })
    // No figures, but the indicator exists: it is what makes Core ask for a
    // calculation against the chart's own bars.
    expect(h.ready).toHaveLength(1)
    expect(h.ready[0]?.titles).toEqual([])
  })

  test('a lines-only script still gets an indicator, so the chart calculates it', () => {
    const h = harness()
    runtimes.push(h.runtime)
    h.runtime.apply([h.script])
    const probe = h.workers[0]?.last
    h.workers[0]?.reply({ ...(resultOf([], [], [segment(0, 1, 2, 2)]) as object), id: probe?.id ?? '' })
    expect(h.ready).toHaveLength(1)
  })

  test('a calculation announces its lines after its levels, with the same indexes', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    h.workers[0]?.reply({
      ...(resultOf([[1, 2, 3]], ['avg'], [level(20), segment(0, 1, 2, 2, 1)]) as object),
      id: request?.id ?? ''
    })
    await pending
    // The declaration prefix is what lets a host keep a level's identity across
    // two runs: drawing a line never renumbers a level.
    expect(h.announced[0]?.visuals).toEqual([level(20), segment(0, 1, 2, 2, 1)])
    expect(h.runtime.getVisuals('a')).toEqual([level(20), segment(0, 1, 2, 2, 1)])
  })

  test('a calculation announces labels alongside the other kinds', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    h.workers[0]?.reply({
      ...(resultOf([[1, 2, 3]], ['avg'], [level(20), segment(0, 1, 2, 2, 1), anchorOf(2, 3, 'entry', 2)]) as object),
      id: request?.id ?? ''
    })
    await pending
    expect(h.announced[0]?.visuals).toEqual([
      level(20),
      segment(0, 1, 2, 2, 1),
      anchorOf(2, 3, 'entry', 2)
    ])
  })

  test('two identical anchors are kept as two, not collapsed into one', async () => {
    // I17.8: a copy and its source are indistinguishable in the DTO except for
    // `index`. A layer that de-duplicated by value would still look right in every
    // single-anchor test and would lose one anchor here.
    const h = start()
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    h.workers[0]?.reply({
      ...(resultOf([[1, 2, 3]], ['avg'], [anchorOf(0, 100, 'entry', 0), anchorOf(0, 100, 'entry', 1)]) as object),
      id: h.workers[0].last.id
    })
    await pending
    expect(h.announced[0]?.visuals).toEqual([anchorOf(0, 100, 'entry', 0), anchorOf(0, 100, 'entry', 1)])
    expect(h.runtime.getVisuals('a')).toEqual([anchorOf(0, 100, 'entry', 0), anchorOf(0, 100, 'entry', 1)])
  })

  test('a second run replaces an updated label instead of merging with the first', async () => {
    // I17.7: an update has no new field, so the only thing that can go wrong here
    // is a layer that keeps the previous values — by index, by text or by never
    // rebuilding. Two runs of the same anchor must leave exactly the second set.
    const h = start()
    runtimes.push(h.runtime)
    const first = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    h.workers[0]?.reply({
      ...(resultOf([[1, 2, 3]], ['avg'], [anchorOf(0, 100, 'entry')]) as object),
      id: h.workers[0].last.id
    })
    await first
    expect(h.runtime.getVisuals('a')).toEqual([anchorOf(0, 100, 'entry')])

    // A different bar list, because the same one is answered from the cache and
    // would never reach a worker — the point here is the layer, not the cache.
    const second = h.template.calc(bars(4), { extendData: h.handle.token } as never)
    h.workers[0]?.reply({
      ...(resultOf([[1, 2, 3, 4]], ['avg'], [anchorOf(2, 101, 'latest')]) as object),
      id: h.workers[0].last.id
    })
    await second
    expect(h.runtime.getVisuals('a')).toEqual([anchorOf(2, 101, 'latest')])
    expect(h.announced.at(-1)?.visuals).toEqual([anchorOf(2, 101, 'latest')])
  })

  test('a read keeps the getter values on the plot channel and adds no anchor', async () => {
    // I17.9: `label.get_x`/`get_y`/`get_text` are reads, so their results arrive as
    // ordinary plot series — the label list is exactly the anchors that exist. A
    // consumer that fed a plot back into the layer, or that expected a read to
    // register an anchor, would end up with one more label than the script made.
    const h = start()
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    h.workers[0]?.reply({
      ...(resultOf([[100, 106, 106]], ['from label'], [anchorOf(2, 106, 'entry read', 0)]) as object),
      id: h.workers[0].last.id
    })
    const points = await pending

    // The plot the getter drove reaches the chart through `plot0`, one point per
    // bar, exactly like any other series.
    expect(points).toEqual([{ plot0: 100 }, { plot0: 106 }, { plot0: 106 }])
    // And the layer holds the anchor alone: the read is not a fourth visual, not a
    // second entry and not a second copy of the same one.
    expect(h.runtime.getVisuals('a')).toEqual([anchorOf(2, 106, 'entry read', 0)])
    expect(h.announced.at(-1)?.visuals).toEqual([anchorOf(2, 106, 'entry read', 0)])
  })

  test('a label with an empty string, a fractional bar or an extra field is refused', async () => {
    const malformed: unknown[][] = [
      [anchorOf(0, 1, '')],
      [anchorOf(1.5, 1)],
      [anchorOf(0, Number.NaN)],
      [{ kind: 'label', index: 0, x: 0, y: 1 }],
      [{ kind: 'label', index: 0, x: 0, y: 1, text: 'a', color: 'red' }]
    ]
    for (const visuals of malformed) {
      const h = start()
      runtimes.push(h.runtime)
      const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
      h.workers[0]?.reply({ ...(resultOf([[1, 2, 3]], ['avg'], visuals) as object), id: h.workers[0].last.id })
      await pending
      expect(h.runtime.getStatuses()[0]?.code).toBe('E_PROTOCOL')
    }
  })

  test('a fractional bar index, a non-finite price and a missing coordinate are refused', async () => {
    const malformed: unknown[][] = [
      [segment(1.5, 1, 2, 2)],
      [segment(0, Number.POSITIVE_INFINITY, 2, 2)],
      [segment(0, 1, 2, Number.NaN)],
      [{ kind: 'line', index: 0, x1: 0, y1: 1, x2: 2 }],
      [{ kind: 'line', index: 0, x1: '0', y1: 1, x2: 2, y2: 3 }]
    ]
    for (const visuals of malformed) {
      const h = start()
      runtimes.push(h.runtime)
      const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
      h.workers[0]?.reply({ ...(resultOf([[1, 2, 3]], ['avg'], visuals) as object), id: h.workers[0].last.id })
      await pending
      expect(h.runtime.getStatuses()[0]?.code).toBe('E_PROTOCOL')
    }
  })

  test('a field the kind does not have is refused, not ignored', async () => {
    // The tag is the schema version: a `line` with a `title` is not an older
    // line, it is a payload this build never produced.
    const malformed: unknown[][] = [
      [{ kind: 'line', index: 0, x1: 0, y1: 1, x2: 2, y2: 3, title: 'a' }],
      [{ kind: 'hline', index: 0, title: 'a', price: 1, x1: 0 }]
    ]
    for (const visuals of malformed) {
      const h = start()
      runtimes.push(h.runtime)
      const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
      h.workers[0]?.reply({ ...(resultOf([[1, 2, 3]], ['avg'], visuals) as object), id: h.workers[0].last.id })
      await pending
      expect(h.runtime.getStatuses()[0]?.code).toBe('E_PROTOCOL')
    }
  })

  test('a script with neither plots nor levels still gets no indicator', () => {
    const h = harness()
    runtimes.push(h.runtime)
    h.runtime.apply([h.script])
    const probe = h.workers[0]?.last
    h.workers[0]?.reply({ ...(resultOf([], []) as object), id: probe?.id ?? '' })
    expect(h.ready).toHaveLength(0)
  })

  test('a probe is stored but not announced', () => {
    const h = harness()
    runtimes.push(h.runtime)
    h.runtime.apply([h.script])
    const probe = h.workers[0]?.last
    h.workers[0]?.reply({
      ...(resultOf([[null, null]], ['avg'], [level(20)]) as object),
      id: probe?.id ?? ''
    })
    expect(h.announced).toHaveLength(0)
    expect(h.runtime.getVisuals('a')).toEqual([level(20)])
  })

  test('getVisuals answers an empty list before any run and for an unknown id', () => {
    const h = harness()
    runtimes.push(h.runtime)
    expect(h.runtime.getVisuals('a')).toEqual([])
    expect(h.runtime.getVisuals('nobody')).toEqual([])
  })

  test('an unknown kind is a protocol error, not a level to skip', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    h.workers[0]?.reply({
      ...(resultOf([[1, 2, 3]], ['avg'], [{ kind: 'fill', index: 0, title: 'a', price: 1 }]) as object),
      id: request?.id ?? ''
    })
    expect((await pending).every(point => Object.keys(point).length === 0)).toBe(true)
    expect(h.runtime.getStatuses()[0]?.code).toBe('E_PROTOCOL')
    // The probe had already stored an empty list, so the failure announces the
    // empty list again: the layer has to be told to go away either way.
    expect(h.announced).toEqual([{ id: 'a', visuals: [] }])
  })

  test('an index that disagrees with the position is refused', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    h.workers[0]?.reply({
      ...(resultOf([[1, 2, 3]], ['avg'], [level(20, 1)]) as object),
      id: request?.id ?? ''
    })
    await pending
    expect(h.runtime.getStatuses()[0]?.code).toBe('E_PROTOCOL')
  })

  test('a missing list, a non-finite level and a non-string title are refused', async () => {
    for (const visuals of [undefined, [{ kind: 'hline', index: 0, title: 'a', price: Number.POSITIVE_INFINITY }], [{ kind: 'hline', index: 0, title: 1, price: 1 }]]) {
      const h = start()
      runtimes.push(h.runtime)
      const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
      const request = h.workers[0]?.last
      const payload = resultOf([[1, 2, 3]]) as { result: Record<string, unknown> }
      if (visuals === undefined) delete payload.result['visuals']
      else payload.result['visuals'] = visuals
      h.workers[0]?.reply({ ...(payload as object), id: request?.id ?? '' })
      await pending
      expect(h.runtime.getStatuses()[0]?.code).toBe('E_PROTOCOL')
    }
  })

  test('a null level is kept: it is a run with no bars, not a level at zero', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    h.workers[0]?.reply({ ...(resultOf([[1, 2, 3]], ['avg'], [level(null)]) as object), id: request?.id ?? '' })
    await pending
    expect(h.runtime.getVisuals('a')).toEqual([level(null)])
  })

  test('a failed revision clears the levels and says so', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const first = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    h.workers[0]?.reply({ ...(resultOf([[1, 2, 3]], ['avg'], [level(20)]) as object), id: h.workers[0].last.id })
    await first
    expect(h.announced).toHaveLength(1)
    const next = h.template.calc(bars(4), { extendData: h.handle.token } as never)
    h.workers[0]?.reply({
      kind: 'error',
      id: h.workers[0].last.id,
      error: { code: 'E_INVALID_ARGUMENT', message: 'no', line: 2, column: 1 }
    })
    await next
    expect(h.announced).toHaveLength(2)
    expect(h.announced[1]?.visuals).toEqual([])
    expect(h.runtime.getVisuals('a')).toEqual([])
  })

  test('applying a new list drops the previous levels', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    h.workers[0]?.reply({ ...(resultOf([[1, 2, 3]], ['avg'], [level(20)]) as object), id: h.workers[0].last.id })
    await pending
    h.runtime.apply([])
    expect(h.runtime.getVisuals('a')).toEqual([])
  })

  test('the announced list is a copy, so a listener cannot rewrite the cache', async () => {
    const h = start()
    runtimes.push(h.runtime)
    const pending = h.template.calc(bars(3), { extendData: h.handle.token } as never)
    h.workers[0]?.reply({ ...(resultOf([[1, 2, 3]], ['avg'], [level(20)]) as object), id: h.workers[0].last.id })
    await pending
    h.announced[0]?.visuals.pop()
    expect(h.runtime.getVisuals('a')).toHaveLength(1)
  })
})

/**
 * I17.5: the two message paths.
 *
 * A probe and a calculation carry the same data for different reasons. The probe
 * needs a bundle whose primary matches its own two bars — the host's bundle does
 * not, and sending it makes every `request.security` script fail to appear at
 * all. The calculation needs the host's bundle untouched, because the interpreter
 * is what checks it against the chart's bars.
 */
const SAMPLE_MARKET_DATA: PineScriptMarketDataInput = {
  marketDataBundle: {
    schemaVersion: 1,
    closedThrough: 5_000_000,
    primary: {
      symbol: 'TEST.SH',
      timeframe: '1',
      bars: [{ timestamp: 0, open: 1, high: 1, low: 1, close: 1, volume: 1 }]
    },
    contexts: [{ symbol: 'TEST.SH', timeframe: '5', bars: [{ timestamp: 0 }] }]
  },
  dailyMarketData: {
    primaryCalendarId: 'research/p17-daily-security',
    snapshot: { calendarId: 'research/p17-daily-security', sessions: [] },
    dailyBundle: {
      schemaVersion: 1,
      closedThrough: 86_400_000,
      context: { symbol: 'TEST.SH', timeframe: '1D', calendarId: 'research/p17-daily-security', bars: [{ timestamp: 0 }] }
    }
  }
}

describe('market data on the wire', () => {
  test('without data the probe keeps the original synthetic pair and sends no bundle', () => {
    const h = harness()
    runtimes.push(h.runtime)
    h.runtime.apply([h.script])
    const request = h.workers[0]?.last

    expect(request?.bars.map(bar => bar.timestamp)).toEqual([0, 1])
    expect(Object.prototype.hasOwnProperty.call(request, 'marketDataBundle')).toBe(false)
    expect(Object.prototype.hasOwnProperty.call(request, 'dailyMarketData')).toBe(false)
  })

  test('with data the probe sends its own one-minute bundle aligned with its own bars', () => {
    const h = harness({ marketData: SAMPLE_MARKET_DATA })
    runtimes.push(h.runtime)
    h.runtime.apply([h.script])
    const request = h.workers[0]?.last
    const bundle = request?.marketDataBundle as Record<string, unknown>
    const primary = bundle['primary'] as Record<string, unknown>

    expect(request?.bars.map(bar => bar.timestamp)).toEqual([0, 60000])
    expect(primary['timeframe']).toBe('1')
    expect(primary['symbol']).toBe('TEST.SH')
    // One array, not a copy: the message's bars and the bundle's primary bars are
    // the same two objects, so no third copy can drift.
    expect(primary['bars']).toBe(request?.bars)
    expect(bundle['contexts']).toEqual((SAMPLE_MARKET_DATA.marketDataBundle as Record<string, unknown>)['contexts'])
    expect(bundle['closedThrough']).toBe(5_000_000)
    expect(request?.dailyMarketData).toBe(SAMPLE_MARKET_DATA.dailyMarketData)
  })

  test('the calculation sends the chart bars and the host bundle untouched', async () => {
    const h = start({ marketData: SAMPLE_MARKET_DATA })
    runtimes.push(h.runtime)
    const data = bars(4)
    const pending = h.template.calc(data, { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last

    expect(request?.bars).toHaveLength(4)
    expect(request?.bars.map(bar => bar.timestamp)).toEqual(data.map(bar => bar.timestamp))
    expect(request?.marketDataBundle).toBe(SAMPLE_MARKET_DATA.marketDataBundle)
    expect(request?.dailyMarketData).toBe(SAMPLE_MARKET_DATA.dailyMarketData)

    h.workers[0]?.reply({ ...(resultOf([[null, 1, 2, 3]], ['avg']) as object), id: request?.id ?? '' })
    await pending
  })

  test('the probe values never reach the calculation cache', async () => {
    const h = harness({ marketData: SAMPLE_MARKET_DATA })
    runtimes.push(h.runtime)
    h.runtime.apply([h.script])
    const probe = h.workers[0]?.last
    // A probe answer that looks like real data must still be discarded.
    h.workers[0]?.reply({ ...(resultOf([[7, 7]], ['avg']) as object), id: probe?.id ?? '' })
    expect(h.ready).toHaveLength(1)

    const handle = h.ready[0]
    if (handle === undefined) throw new Error('onScriptReady was not called')
    const template = createPineScriptTemplate(handle.name, handle.shortName, handle.titles)
    const data = bars(3)
    const pending = template.calc(data, { extendData: handle.token } as never)
    expect(h.workers[0]?.last.bars).toHaveLength(3)
    h.workers[0]?.reply({ ...(resultOf([[1, 2, 3]], ['avg']) as object), id: h.workers[0]?.last.id ?? '' })
    expect(await pending).toEqual([{ plot0: 1 }, { plot0: 2 }, { plot0: 3 }])
  })

  test('replacing the data terminates the old worker and probes with the new bundle', () => {
    const h = harness({ marketData: SAMPLE_MARKET_DATA })
    runtimes.push(h.runtime)
    h.runtime.apply([h.script])
    const first = h.workers[0]

    const other: PineScriptMarketDataInput = {
      marketDataBundle: {
        schemaVersion: 1,
        closedThrough: 120000,
        primary: { symbol: 'OTHER.SZ', timeframe: '1', bars: [{ timestamp: 0 }] },
        contexts: []
      }
    }
    h.runtime.setMarketData(other)
    h.runtime.apply([h.script])

    expect(first?.terminations).toBe(1)
    const bundle = h.workers[1]?.last.marketDataBundle as Record<string, unknown>
    expect((bundle['primary'] as Record<string, unknown>)['symbol']).toBe('OTHER.SZ')
    expect(Object.prototype.hasOwnProperty.call(h.workers[1]?.last, 'dailyMarketData')).toBe(false)
  })

  test('clearing the data returns the probe to the bundle-less path', () => {
    const h = harness({ marketData: SAMPLE_MARKET_DATA })
    runtimes.push(h.runtime)
    h.runtime.apply([h.script])
    h.runtime.setMarketData(null)
    h.runtime.apply([h.script])

    const request = h.workers[1]?.last
    expect(request?.bars.map(bar => bar.timestamp)).toEqual([0, 1])
    expect(Object.prototype.hasOwnProperty.call(request, 'marketDataBundle')).toBe(false)
  })
})
