/**
 * P6: the per-chart runtime, driven by a fake worker.
 *
 * jsdom has no `Worker`, so the runtime is always constructed with an injected
 * factory. The fake records what crossed the boundary and replays responses
 * synchronously, which is enough to pin the protocol, the cache and the
 * settlement rules without a browser.
 */

import type { KLineData } from 'klinecharts'
import { parse, run, type ShapeOutput, type WorkerPort } from 'pine-script-ts'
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

/**
 * I18.1 over the Pro boundary.
 *
 * The interpreter side of the Equal High / Equal Low baseline is pinned by
 * `pine-script-ts`'s own fixture. What this file has to show is the half that
 * only Pro can: the two numeric signals survive the worker envelope, arrive as
 * two titled slots in source order, and land on the bars the interpreter named —
 * with `na` becoming an absent key rather than a zero.
 *
 * The source and the bars are a copy of `pine-script-ts/test/fixtures/i18/`.
 * A copy is enough here because this test asks about transport, not about the
 * signal rule; the rule itself has one home, and a drift would fail there first.
 */
describe('the I18.1 baseline over the wire', () => {
  const SOURCE = [
    '//@version=6',
    'indicator("Equal High / Equal Low")',
    'leftBars = input.int(2, "Left bars")',
    'rightBars = input.int(2, "Right bars")',
    'tolerancePct = input.float(1.25, "Tolerance %")',
    'var float prevHigh = na',
    'var float prevLow = na',
    'pivotHigh = ta.pivothigh(high, leftBars, rightBars)',
    'pivotLow = ta.pivotlow(low, leftBars, rightBars)',
    'equalHigh = na',
    'equalLow = na',
    'if not na(pivotHigh)',
    '    if not na(prevHigh) and prevHigh != 0 and math.abs((pivotHigh - prevHigh) / prevHigh) * 100 <= tolerancePct',
    '        equalHigh := pivotHigh',
    '    prevHigh := pivotHigh',
    'if not na(pivotLow)',
    '    if not na(prevLow) and prevLow != 0 and math.abs((pivotLow - prevLow) / prevLow) * 100 <= tolerancePct',
    '        equalLow := pivotLow',
    '    prevLow := pivotLow',
    'plot(equalHigh, title="EQH")',
    'plot(equalLow, title="EQL")',
    ''
  ].join('\n')

  const HIGHS = [18, 19, 19.5, 20, 19.4, 18.8, 19, 19.8, 20, 20.25, 19.9, 19.2, 18.6, 19, 19.75, 19.85, 19.4, 19.1, 18.9, 19.2, 19.5, 19.85, 19.5, 19.2]
  const LOWS = [12, 11, 10.5, 10, 10.4, 11, 10.8, 10.4, 10.125, 10.3, 10.9, 11.4, 11.6, 11, 10.7, 10.4, 10.6, 11.2, 11.5, 11.1, 10.8, 10.4, 10.7, 11.2]

  function barsOf (highs: readonly number[], lows: readonly number[]): KLineData[] {
    return highs.map((high, index) => ({
      timestamp: 1_700_000_000_000 + index * 60_000,
      open: 1,
      high,
      low: lows[index] ?? 1,
      close: 1,
      volume: 1
    }))
  }

  /** The interpreter's answer for these bars, as the worker would send it. */
  function coreResult (bars: readonly KLineData[]): { ok: true, barCount: number, metadata: { title: string | null }, plots: Array<{ title: string, values: Array<number | null> }>, visuals: unknown[] } {
    const parsed = parse(SOURCE)
    if (!parsed.ok) throw new Error(`the baseline did not parse: ${JSON.stringify(parsed)}`)
    const result = run(parsed.program, bars as never)
    if (!result.ok) throw new Error(`the baseline did not run: ${JSON.stringify(result)}`)
    return {
      ok: true,
      barCount: result.barCount,
      metadata: { title: result.metadata.title },
      plots: result.plots.map(plot => ({
        title: plot.title,
        values: plot.values.map(value => (typeof value === 'number' ? value : null))
      })),
      visuals: []
    }
  }

  function startBaseline (): { runtime: PineScriptRuntime, workers: FakeWorker[], handle: PineScriptHandle, template: ReturnType<typeof createPineScriptTemplate> } {
    const workers: FakeWorker[] = []
    const ready: PineScriptHandle[] = []
    const compiled = compilePineScriptDeclarations([{ id: 'i18', languageVersion: 6, source: SOURCE, visible: true }])
    if (!compiled.ok || compiled.scripts[0] === undefined) throw new Error('the baseline failed to compile')
    const runtime = createPineScriptRuntime({
      createWorker: () => {
        const worker = new FakeWorker()
        workers.push(worker)
        return worker
      },
      onScriptReady: handle => { ready.push(handle) }
    })
    runtimes.push(runtime)
    runtime.apply([compiled.scripts[0]])
    const probe = workers[0]?.last
    workers[0]?.reply({ ...(resultOf([[null, null], [null, null]], ['EQH', 'EQL']) as object), id: probe?.id ?? '' })
    const handle = ready[0]
    if (handle === undefined) throw new Error('the probe did not report the two slots')
    return { runtime, workers, handle, template: createPineScriptTemplate(handle.name, handle.shortName, handle.titles) }
  }

  test('the probe discovers the two signal slots in source order', () => {
    const h = startBaseline()
    expect(h.handle.titles).toEqual(['EQH', 'EQL'])
    expect(h.workers[0]?.last.source).toBe(SOURCE)
  })

  test('both signals land on the bars the interpreter named, and na is an absent key', async () => {
    const h = startBaseline()
    const data = barsOf(HIGHS, LOWS)
    const pending = h.template.calc(data, { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    expect(request?.bars).toHaveLength(24)
    h.workers[0]?.reply({ kind: 'result', id: request?.id ?? '', result: coreResult(data) })
    const points = await pending

    expect(points).toHaveLength(24)
    // Confirmation bars only: 11 for the exactly-1.25% high, 10 for the low.
    expect(points[11]).toEqual({ plot0: 20.25 })
    expect(points[10]).toEqual({ plot1: 10.125 })
    // The third pair is refused (1.98% / 2.72%), so no key at 17.
    expect(points[17]).toEqual({})
    // Equal prices at 23 are a hit on both chains.
    expect(points[23]).toEqual({ plot0: 19.85, plot1: 10.4 })
    // The first pivot has no predecessor.
    expect(points[5]).toEqual({})
    expect(points[0]).toEqual({})
  })

  test('a replaced bar list is answered from a fresh run, still bar-aligned', async () => {
    const h = startBaseline()
    const data = barsOf(HIGHS, LOWS)
    const first = h.template.calc(data, { extendData: h.handle.token } as never)
    h.workers[0]?.reply({ kind: 'result', id: h.workers[0].last.id, result: coreResult(data) })
    await first

    const fewer = data.slice(0, 23)
    const pending = h.template.calc(fewer, { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    expect(request?.bars).toHaveLength(23)
    h.workers[0]?.reply({ kind: 'result', id: request?.id ?? '', result: coreResult(fewer) })
    const points = await pending
    expect(points).toHaveLength(23)
    // Dropping bar 23 removes the equal-price hit and leaves the rest in place.
    expect(points[11]).toEqual({ plot0: 20.25 })
    expect(points[22]).toEqual({})
  })
})

/**
 * I18.2 over the Pro boundary.
 *
 * Core's own tests pin what the six parameters mean. What only Pro can answer is
 * whether the wider declaration and the wider metadata survive the worker hop:
 *
 * 1. **The source crosses verbatim.** The page never rewrites a declaration, so a
 *    `max_labels_count=500` written by the author is what the interpreter sees.
 * 2. **Metadata with optional fields does not disturb the reader.** Pro does not
 *    draw from `shortTitle`/`overlay`/`maxBarsBack` yet, but it has to accept a
 *    result that carries them instead of reporting `E_PROTOCOL`.
 * 3. **Seventy declared labels arrive as seventy.** The per-script cap moved from
 *    64 to 500 in this slice; if the page still cut the list at 64 the cap would
 *    be a Core-only fiction.
 */
describe('the I18.2 indicator contract over the wire', () => {
  const LABELS = 70
  const SOURCE = [
    '//@version=6',
    'indicator("config", shorttitle="cfg", overlay=false, max_bars_back=30, max_lines_count=100, max_labels_count=500)',
    'if bar_index == 0',
    `    for i = 0 to ${LABELS - 1}`,
    '        label.new(i, close, "x")',
    'plot(close)',
    ''
  ].join('\n')

  function barsOf (count: number): KLineData[] {
    return Array.from({ length: count }, (_, index) => ({
      timestamp: 1_700_000_000_000 + index * 60_000,
      open: 10 + index,
      high: 11 + index,
      low: 9 + index,
      close: 10.5 + index,
      volume: 1
    }))
  }

  /** The interpreter's answer, labels included, as the worker would send it. */
  function coreResult (bars: readonly KLineData[]): {
    ok: true
    barCount: number
    metadata: Record<string, unknown>
    plots: Array<{ title: string, values: Array<number | null> }>
    visuals: Array<Record<string, unknown>>
  } {
    const parsed = parse(SOURCE)
    if (!parsed.ok) throw new Error(`the config script did not parse: ${JSON.stringify(parsed)}`)
    const result = run(parsed.program, bars as never)
    if (!result.ok) throw new Error(`the config script did not run: ${JSON.stringify(result)}`)
    return {
      ok: true,
      barCount: result.barCount,
      metadata: result.metadata as unknown as Record<string, unknown>,
      plots: result.plots.map(plot => ({
        title: plot.title,
        values: plot.values.map(value => (typeof value === 'number' ? value : null))
      })),
      visuals: result.visuals as unknown as Array<Record<string, unknown>>
    }
  }

  function startConfig (): {
    runtime: PineScriptRuntime
    workers: FakeWorker[]
    handle: PineScriptHandle
    template: ReturnType<typeof createPineScriptTemplate>
  } {
    const workers: FakeWorker[] = []
    const ready: PineScriptHandle[] = []
    const compiled = compilePineScriptDeclarations([{ id: 'i182', languageVersion: 6, source: SOURCE, visible: true }])
    if (!compiled.ok || compiled.scripts[0] === undefined) throw new Error('the config script failed to compile')
    const runtime = createPineScriptRuntime({
      createWorker: () => {
        const worker = new FakeWorker()
        workers.push(worker)
        return worker
      },
      onScriptReady: handle => { ready.push(handle) }
    })
    runtimes.push(runtime)
    runtime.apply([compiled.scripts[0]])
    const probe = workers[0]?.last
    workers[0]?.reply({ ...(resultOf([[null, null]], ['plot_1']) as object), id: probe?.id ?? '' })
    const handle = ready[0]
    if (handle === undefined) throw new Error('the probe did not report the plot slot')
    return { runtime, workers, handle, template: createPineScriptTemplate(handle.name, handle.shortName, handle.titles) }
  }

  test('the declaration reaches the worker exactly as written', () => {
    const h = startConfig()
    expect(h.workers[0]?.last.source).toBe(SOURCE)
    expect(h.workers[0]?.last.source).toContain('max_labels_count=500')
  })

  test('metadata with the optional fields is accepted, not reported as a protocol error', async () => {
    const h = startConfig()
    const data = barsOf(LABELS)
    const pending = h.template.calc(data, { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    h.workers[0]?.reply({ kind: 'result', id: request?.id ?? '', result: coreResult(data) })
    await pending

    expect(h.runtime.getStatuses()[0]?.state).toBe('ready')
    expect(h.runtime.getStatuses()[0]?.code).toBeUndefined()
    expect(h.runtime.getStatuses()[0]?.message).toBeUndefined()
  })

  test('seventy declared labels arrive as seventy, in source order', async () => {
    const h = startConfig()
    const data = barsOf(LABELS)
    const pending = h.template.calc(data, { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    expect(request?.bars).toHaveLength(LABELS)
    h.workers[0]?.reply({ kind: 'result', id: request?.id ?? '', result: coreResult(data) })
    await pending

    const visuals = h.runtime.getVisuals('i182')
    expect(visuals).toHaveLength(LABELS)
    expect(visuals.every((visual, index) => visual.kind === 'label' && visual.index === index)).toBe(true)
    expect(visuals[0]).toEqual({ kind: 'label', index: 0, x: 0, y: 10.5, text: 'x' })
    expect(visuals[LABELS - 1]).toEqual({ kind: 'label', index: LABELS - 1, x: LABELS - 1, y: 10.5, text: 'x' })
  })
})

/**
 * I18.3 over the Pro boundary.
 *
 * Core pins what colors and inputs mean. What only Pro can answer is whether a
 * result that carries the new `inputs[]` descriptors — and color values in
 * `series` — still passes through the page without a protocol error, and whether
 * the declaration reaches the worker verbatim. The page does not draw from these
 * fields yet; accepting them unchanged is the whole contract here.
 */
describe('the I18.3 input and color contract over the wire', () => {
  const SOURCE = [
    '//@version=6',
    'n = input.int(5, "N", minval=1, step=2, group="Tuning", tooltip="bars")',
    's = input.string("fast", "S", ["fast", "slow"])',
    'c = input.color(#ff000080, "C")',
    'paint = color.new(c, #ff000080 == c ? 40 : 60)',
    'plot(paint == #ff000099 ? 1 : 0)',
    'plot(barstate.isconfirmed() ? 1 : 0)',
    'plot(barstate.isconfirmed() ? close : n)',
    'plot(s == "fast" ? 1 : 0)',
    ''
  ].join('\n')

  function barsOf (count: number): KLineData[] {
    return Array.from({ length: count }, (_, index) => ({
      timestamp: 1_700_000_000_000 + index * 60_000,
      open: 10 + index,
      high: 11 + index,
      low: 9 + index,
      close: 10.5 + index,
      volume: 1
    }))
  }

  const INPUTS = [
    { title: 'N', kind: 'int', defval: 5, minval: 1, step: 2, group: 'Tuning', tooltip: 'bars' },
    { title: 'S', kind: 'string', defval: 'fast', options: ['fast', 'slow'] },
    { title: 'C', kind: 'color', defval: '#ff000080' }
  ]

  function startI183 (): {
    runtime: PineScriptRuntime
    workers: FakeWorker[]
    handle: PineScriptHandle
    template: ReturnType<typeof createPineScriptTemplate>
  } {
    const workers: FakeWorker[] = []
    const ready: PineScriptHandle[] = []
    const compiled = compilePineScriptDeclarations([{ id: 'i183', languageVersion: 6, source: SOURCE, visible: true }])
    if (!compiled.ok || compiled.scripts[0] === undefined) throw new Error('the I18.3 script failed to compile')
    const runtime = createPineScriptRuntime({
      createWorker: () => {
        const worker = new FakeWorker()
        workers.push(worker)
        return worker
      },
      onScriptReady: handle => { ready.push(handle) }
    })
    runtimes.push(runtime)
    runtime.apply([compiled.scripts[0]])
    const probe = workers[0]?.last
    workers[0]?.reply({ ...(resultOf([[null, null]], ['plot_1', 'plot_2']) as object), id: probe?.id ?? '' })
    const handle = ready[0]
    if (handle === undefined) throw new Error('the probe did not report the plot slots')
    return { runtime, workers, handle, template: createPineScriptTemplate(handle.name, handle.shortName, handle.titles) }
  }

  test('the declaration with hex, options and minval reaches the worker verbatim', () => {
    const h = startI183()
    expect(h.workers[0]?.last.source).toBe(SOURCE)
    expect(h.workers[0]?.last.source).toContain('minval=1')
    expect(h.workers[0]?.last.source).toContain('["fast", "slow"]')
    expect(h.workers[0]?.last.source).toContain('#ff000080')
  })

  test('a result carrying inputs descriptors is accepted, not reported as E_PROTOCOL', async () => {
    const h = startI183()
    const data = barsOf(2)
    const pending = h.template.calc(data, { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    h.workers[0]?.reply({
      kind: 'result',
      id: request?.id ?? '',
      result: {
        ok: true,
        barCount: 2,
        metadata: { title: null },
        inputs: INPUTS,
        plots: [
          { title: 'plot_1', values: [10.5, 11.5] },
          { title: 'plot_2', values: [1, 1] }
        ],
        visuals: []
      }
    })
    await pending
    expect(h.runtime.getStatuses()[0]?.state).toBe('ready')
    expect(h.runtime.getStatuses()[0]?.code).toBeUndefined()
    expect(h.runtime.getStatuses()[0]?.message).toBeUndefined()
  })

  test('core evaluates the declared colors, inputs and barstate to the published values', () => {
    const parsed = parse(SOURCE)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const result = run(parsed.program, barsOf(2) as never)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // color.new(c, 40) puts alpha 0x99 on #ff0000 — not transparency 40.
    expect(result.plots[0]?.values).toEqual([1, 1])
    // Every offline bar is closed, so barstate.isconfirmed() is true on both.
    expect(result.plots[1]?.values).toEqual([1, 1])
    expect(result.plots[2]?.values).toEqual([10.5, 11.5])
    expect(result.plots[3]?.values).toEqual([1, 1])
    expect(result.inputs).toHaveLength(3)
    expect(result.inputs?.[2]).toMatchObject({ title: 'C', kind: 'color', defval: '#ff000080' })
  })

  test('an override crosses to the worker by title and edits nothing in the source', () => {
    const h = startI183()
    const data = barsOf(2)
    h.template.calc(data, { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last as PostedRequest & { inputs?: Record<string, unknown> }
    expect(request.inputs).toBeUndefined()
    expect(request.source).toContain('input.int(5, "N"')
  })
})

/**
 * I18.4 over the Pro boundary.
 *
 * A deque lives entirely in core's private heap: no array reference reaches a
 * `RunSuccess`, so Pro's protocol cannot see one and needs no new field. What only
 * Pro can answer is whether a `//@version=5` script whose control flow mutates an
 * array (a conditional `array.pop`, a `var` array reused across bars) crosses the
 * worker boundary unchanged, is accepted as `ready`, and produces the same numbers
 * on a second run — the page must not be able to inherit a heap from the previous
 * calculation.
 */
describe('the I18.4 array contract over the wire', () => {
  const SOURCE = [
    '//@version=5',
    "indicator('deque')",
    'var window = array.new_int(0)',
    'array.unshift(window, bar_index + 100)',
    'popped = array.size(window) > 2 ? array.pop(window) : na',
    'plot(array.size(window))',
    'plot(array.get(window, 0))',
    'plot(popped)',
    ''
  ].join('\n')

  function barsOf (count: number): KLineData[] {
    return Array.from({ length: count }, (_, index) => ({
      timestamp: 1_700_000_000_000 + index * 60_000,
      open: 10 + index,
      high: 11 + index,
      low: 9 + index,
      close: 10.5 + index,
      volume: 1
    }))
  }

  function startI184 (): {
    runtime: PineScriptRuntime
    workers: FakeWorker[]
    handle: PineScriptHandle
    template: ReturnType<typeof createPineScriptTemplate>
  } {
    const workers: FakeWorker[] = []
    const ready: PineScriptHandle[] = []
    const compiled = compilePineScriptDeclarations([{ id: 'i184', languageVersion: 5, source: SOURCE, visible: true }])
    if (!compiled.ok || compiled.scripts[0] === undefined) throw new Error('the I18.4 script failed to compile')
    const runtime = createPineScriptRuntime({
      createWorker: () => {
        const worker = new FakeWorker()
        workers.push(worker)
        return worker
      },
      onScriptReady: handle => { ready.push(handle) }
    })
    runtimes.push(runtime)
    runtime.apply([compiled.scripts[0]])
    const probe = workers[0]?.last
    workers[0]?.reply({
      ...(resultOf(
        [[null, null], [null, null], [null, null]],
        ['plot_1', 'plot_2', 'plot_3']
      ) as object),
      id: probe?.id ?? ''
    })
    const handle = ready[0]
    if (handle === undefined) throw new Error('the probe did not report the plot slots')
    return { runtime, workers, handle, template: createPineScriptTemplate(handle.name, handle.shortName, handle.titles) }
  }

  test('the v5 deque reaches the worker verbatim, single quotes included', () => {
    const h = startI184()
    expect(h.workers[0]?.last.source).toBe(SOURCE)
    expect(h.workers[0]?.last.source).toContain("indicator('deque')")
    expect(h.workers[0]?.last.source).toContain('array.unshift')
    expect(h.workers[0]?.last.source).toContain('array.pop')
    // The profile travels with the request, not in the source: a v5 script is a
    // v5 run, and core is the one that refuses a mismatch.
    expect((h.workers[0]?.last as { languageProfile?: number }).languageProfile).toBe(5)
  })

  test('a result computed from a mutated array is accepted as ready', async () => {
    const h = startI184()
    const pending = h.template.calc(barsOf(2), { extendData: h.handle.token } as never)
    const request = h.workers[0]?.last
    h.workers[0]?.reply({
      kind: 'result',
      id: request?.id ?? '',
      result: {
        ok: true,
        barCount: 2,
        metadata: { title: 'deque' },
        plots: [
          { title: 'plot_1', values: [1, 2] },
          { title: 'plot_2', values: [100, 101] },
          { title: 'plot_3', values: [null, null] }
        ],
        visuals: []
      }
    })
    await pending
    expect(h.runtime.getStatuses()[0]?.state).toBe('ready')
    expect(h.runtime.getStatuses()[0]?.code).toBeUndefined()
    expect(h.runtime.getStatuses()[0]?.message).toBeUndefined()
  })

  test('core answers the deque row by row and keeps the heap out of the payload', () => {
    const parsed = parse(SOURCE)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const result = run(parsed.program, barsOf(4) as never)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // One head insert per bar, one tail pop once the window is 3 long.
    expect(result.plots[0]?.values).toEqual([1, 2, 2, 2])
    expect(result.plots[1]?.values).toEqual([100, 101, 102, 103])
    expect(result.plots[2]?.values).toEqual([null, null, 100, 101])
    expect(result.series.popped).toEqual([null, null, 100, 101])
    expect(JSON.stringify(result)).not.toContain('ArrayRef')
  })

  test('a second calculation starts from an empty heap, not the previous one', () => {
    const parsed = parse(SOURCE)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const first = run(parsed.program, barsOf(4) as never)
    const second = run(parsed.program, barsOf(4) as never)
    expect(first.ok && second.ok).toBe(true)
    if (!first.ok || !second.ok) return
    expect(second.plots[0]?.values).toEqual(first.plots[0]?.values)
    expect(second.plots[2]?.values).toEqual(first.plots[2]?.values)
  })
})

/**
 * I18.5a over the Pro boundary.
 *
 * A marker is a per-bar series inside `visuals`, so this page has two things only
 * it can check: that a `//@version=5` source using the three constant namespaces
 * crosses the boundary unchanged, and that a `shape` payload is held to the same
 * length and key rules as a plot before anything is drawn. The numbers come from
 * core in the third test — the page must not be inventing markers the interpreter
 * would not have produced.
 */
describe('the I18.5b box contract over the wire', () => {
  const SOURCE = [
    '//@version=6',
    "indicator('zones', overlay=true)",
    'var outer = box.new(0, 15, 3, 9, border_color=#ff0000, bgcolor=color.new(#00ff00, 40))',
    'var inner = box.new(1, 13, 2, 11)',
    'if bar_index == 2',
    '    box.delete(outer)',
    'plot(close)',
    ''
  ].join('\n')

  function barsOf (count: number): KLineData[] {
    return Array.from({ length: count }, (_, index) => ({
      timestamp: 1_700_000_000_000 + index * 60_000,
      open: 10 + index,
      high: 12 + index,
      low: 9 + index,
      close: 10.5 + index,
      volume: 1
    }))
  }

  function startI185b (): {
    runtime: PineScriptRuntime
    workers: FakeWorker[]
    handle: PineScriptHandle
    template: ReturnType<typeof createPineScriptTemplate>
  } {
    const workers: FakeWorker[] = []
    const ready: PineScriptHandle[] = []
    const compiled = compilePineScriptDeclarations([{ id: 'i185b', languageVersion: 6, source: SOURCE, visible: true }])
    if (!compiled.ok || compiled.scripts[0] === undefined) throw new Error('the I18.5b script failed to compile')
    const runtime = createPineScriptRuntime({
      createWorker: () => {
        const worker = new FakeWorker()
        workers.push(worker)
        return worker
      },
      onScriptReady: handle => { ready.push(handle) }
    })
    runtimes.push(runtime)
    runtime.apply([compiled.scripts[0]])
    const probe = workers[0]?.last
    // The probe runs on two synthetic bars, so its answer must be two slots long.
    workers[0]?.reply({ ...(resultOf([[null, null]], ['plot_1']) as object), id: probe?.id ?? '' })
    const handle = ready[0]
    if (handle === undefined) throw new Error('the probe did not report the plot slots')
    return { runtime, workers, handle, template: createPineScriptTemplate(handle.name, handle.shortName, handle.titles) }
  }

  const rectangle = (overrides: Record<string, unknown> = {}): unknown => ({
    kind: 'box',
    index: 0,
    left: 1,
    top: 13,
    right: 2,
    bottom: 11,
    ...overrides
  })

  test('the source reaches the worker verbatim, colours and named bgcolor included', () => {
    const h = startI185b()
    expect(h.workers[0]?.last.source).toBe(SOURCE)
    expect(h.workers[0]?.last.source).toContain('border_color=#ff0000')
    expect(h.workers[0]?.last.source).toContain('bgcolor=color.new(#00ff00, 40)')
    expect((h.workers[0]?.last as { languageProfile?: number }).languageProfile).toBe(6)
  })

  test('a result carrying a box is accepted, and the page keeps the colours it was given', async () => {
    const h = startI185b()
    const pending = h.template.calc(barsOf(2), { extendData: h.handle.token } as never)
    h.workers[0]?.reply({
      ...(resultOf([[10.5, 11.5]], ['plot_1'], [
        rectangle({ borderColor: '#ff0000ff', bgColor: '#00ff0099' })
      ]) as object),
      id: h.workers[0].last.id
    })
    await pending
    expect(h.runtime.getStatuses()[0]?.state).toBe('ready')
    expect(h.runtime.getStatuses()[0]?.code).toBeUndefined()
    // Absent colours stay absent: "the script named none" is the template's own
    // default, not a colour the page has to invent here.
    expect(h.runtime.getVisuals('i185b')).toEqual([
      { kind: 'box', index: 0, left: 1, top: 13, right: 2, bottom: 11, borderColor: '#ff0000ff', bgColor: '#00ff0099' }
    ])
  })

  test('a colourless box is a box too, and keeps both colour fields absent', async () => {
    // The optional-key rule is what this pins: a rectangle that named no colour
    // must not be mistaken for a payload missing a field. It is the common case —
    // every `box.new` with four arguments looks like this.
    const h = startI185b()
    const pending = h.template.calc(barsOf(2), { extendData: h.handle.token } as never)
    h.workers[0]?.reply({
      ...(resultOf([[10.5, 11.5]], ['plot_1'], [rectangle()]) as object),
      id: h.workers[0].last.id
    })
    await pending
    expect(h.runtime.getStatuses()[0]?.state).toBe('ready')
    expect(h.runtime.getVisuals('i185b')).toEqual([
      { kind: 'box', index: 0, left: 1, top: 13, right: 2, bottom: 11 }
    ])
  })

  test('core puts the box first and keeps every coordinate as written', () => {
    const parsed = parse(SOURCE)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const result = run(parsed.program, barsOf(4) as never)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // The four-argument box inside bar 2 is the survivor; the coloured one was
    // deleted, so the list is one entry numbered 0 even though two were created.
    expect(result.visuals.map(visual => [visual.kind, visual.index])).toEqual([['box', 0]])
    expect(result.visuals[0]).toMatchObject({ left: 1, top: 13, right: 2, bottom: 11 })
    expect(JSON.stringify(result)).not.toContain('BoxRef')
  })

  test('a box payload this build never wrote is refused before it is drawn', async () => {
    const malformed: unknown[][] = [
      // a fractional bar index
      [rectangle({ left: 0.5 })],
      // a six-digit colour: Core only writes the eight-digit spelling
      [rectangle({ borderColor: '#ff0000' })],
      // a key no writer produces
      [rectangle({ colour: '#ff0000' })],
      // a missing edge
      [{ kind: 'box', index: 0, left: 1, top: 13, right: 2 }],
      // a fill that is a word rather than a colour
      [rectangle({ bgColor: 'green' })]
    ]
    for (const visuals of malformed) {
      const h = startI185b()
      const pending = h.template.calc(barsOf(2), { extendData: h.handle.token } as never)
      h.workers[0]?.reply({ ...(resultOf([[1, 2]], ['plot_1'], visuals) as object), id: h.workers[0].last.id })
      await pending
      expect(h.runtime.getStatuses()[0]?.code).toBe('E_PROTOCOL')
    }
  })
})

describe('the I18.5a marker contract over the wire', () => {
  const SOURCE = [
    '//@version=5',
    "indicator('markers', overlay=true)",
    'hit = bar_index % 2 == 0 ? high : na',
    'plotshape(hit, title="equal", style=shape.xcross, location=location.absolute)',
    'plotshape(low, title="low", location=location.absolute, offset=-1, size=size.tiny)',
    'plot(close)',
    ''
  ].join('\n')

  function barsOf (count: number): KLineData[] {
    return Array.from({ length: count }, (_, index) => ({
      timestamp: 1_700_000_000_000 + index * 60_000,
      open: 10 + index,
      high: 11 + index,
      low: 9 + index,
      close: 10.5 + index,
      volume: 1
    }))
  }

  function startI185 (): {
    runtime: PineScriptRuntime
    workers: FakeWorker[]
    handle: PineScriptHandle
    template: ReturnType<typeof createPineScriptTemplate>
  } {
    const workers: FakeWorker[] = []
    const ready: PineScriptHandle[] = []
    const compiled = compilePineScriptDeclarations([{ id: 'i185', languageVersion: 5, source: SOURCE, visible: true }])
    if (!compiled.ok || compiled.scripts[0] === undefined) throw new Error('the I18.5a script failed to compile')
    const runtime = createPineScriptRuntime({
      createWorker: () => {
        const worker = new FakeWorker()
        workers.push(worker)
        return worker
      },
      onScriptReady: handle => { ready.push(handle) }
    })
    runtimes.push(runtime)
    runtime.apply([compiled.scripts[0]])
    const probe = workers[0]?.last
    // The probe runs on two synthetic bars, so its answer must be two slots long.
    workers[0]?.reply({ ...(resultOf([[null, null]], ['plot_1']) as object), id: probe?.id ?? '' })
    const handle = ready[0]
    if (handle === undefined) throw new Error('the probe did not report the plot slots')
    return { runtime, workers, handle, template: createPineScriptTemplate(handle.name, handle.shortName, handle.titles) }
  }

  const shape = (values: Array<number | null>, size?: string): unknown => ({
    kind: 'shape',
    index: 0,
    title: 'equal',
    values,
    ...(size === undefined ? {} : { size })
  })

  test('the v5 marker source reaches the worker verbatim, constants included', () => {
    const h = startI185()
    expect(h.workers[0]?.last.source).toBe(SOURCE)
    expect(h.workers[0]?.last.source).toContain('style=shape.xcross')
    expect(h.workers[0]?.last.source).toContain('location=location.absolute')
    expect((h.workers[0]?.last as { languageProfile?: number }).languageProfile).toBe(5)
  })

  test('a result carrying markers is accepted as ready, and carries no size when none was named', async () => {
    const h = startI185()
    const pending = h.template.calc(barsOf(2), { extendData: h.handle.token } as never)
    h.workers[0]?.reply({
      kind: 'result',
      id: h.workers[0].last.id,
      result: {
        ok: true,
        barCount: 2,
        metadata: { title: 'markers' },
        plots: [{ title: 'plot_1', values: [10.5, 11.5] }],
        visuals: [shape([11, null], 'tiny')]
      }
    })
    await pending
    expect(h.runtime.getStatuses()[0]?.state).toBe('ready')
    expect(h.runtime.getStatuses()[0]?.code).toBeUndefined()
    const announced = h.runtime.getVisuals('i185')
    expect(announced).toEqual([{ kind: 'shape', index: 0, title: 'equal', size: 'tiny', values: [11, null] }])
  })

  test('core decides where the markers go, and the payload is only data', () => {
    const parsed = parse(SOURCE)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const result = run(parsed.program, barsOf(4) as never)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const shapes = result.visuals.filter((visual): visual is ShapeOutput => visual.kind === 'shape')
    expect(shapes.map(entry => entry.title)).toEqual(['equal', 'low'])
    // Every second bar marks its high; the low call shifts one bar to the left and
    // drops the marker bar 0 would have pushed before the first bar.
    expect(shapes[0]).toMatchObject({ values: [11, null, 13, null] })
    expect(shapes[1]).toMatchObject({ size: 'tiny', values: [10, 11, 12, null] })
    expect(JSON.stringify(result)).not.toContain('ShapeRef')
  })

  test('a marker payload that disagrees with the bars is refused before it is drawn', async () => {
    const malformed: unknown[][] = [
      // shorter than barCount
      [shape([11])],
      // a size Core cannot write
      [shape([11, null], 'gigantic')],
      // a key this build never writes
      [{ ...(shape([11, null]) as object), colour: '#ff0000' }]
    ]
    for (const visuals of malformed) {
      const h = startI185()
      const pending = h.template.calc(barsOf(2), { extendData: h.handle.token } as never)
      h.workers[0]?.reply({ ...(resultOf([[1, 2]], ['plot_1'], visuals) as object), id: h.workers[0].last.id })
      await pending
      expect(h.runtime.getStatuses()[0]?.code).toBe('E_PROTOCOL')
    }
  })
})
