import { afterEach, describe, expect, it, vi } from 'vitest'

import type { KLineData } from 'klinecharts'

import { compilePineLikeDeclarations, type PineLikeCompiledScript, type PineLikeScriptDeclaration } from './declaration'
import {
  createPineLikeRuntime,
  createPineLikeScriptTemplate,
  type PineLikeRuntime,
  type PineLikeScriptHandle,
  type PineLikeWorkerPort
} from './runtime'
import { MAX_PINE_LIKE_BARS, PINE_LIKE_WORKER_DEADLINE_MS } from './limits'

const SMA = ['indicator("SMA close", overlay = true)', 'length = 3', 'plot(sma(close, length))', ''].join('\n')
const EMA = ['indicator("EMA close", overlay = true)', 'length = 3', 'plot(ema(close, length))', ''].join('\n')

const bars = (closes: number[]): KLineData[] => closes.map((close, index) => ({
  timestamp: 1700000000000 + index * 60000, open: close, high: close + 1, low: close - 1, close, volume: 1
}))

const declaration = (overrides: Partial<PineLikeScriptDeclaration> = {}): PineLikeScriptDeclaration => ({
  id: 'sma',
  languageVersion: 1,
  source: SMA,
  visible: true,
  ...overrides
})

const compile = (declarations: PineLikeScriptDeclaration[]): PineLikeCompiledScript[] => {
  const result = compilePineLikeDeclarations(declarations)
  if (!result.ok) throw new Error(result.error.message)
  return result.scripts
}

interface FakeWorker extends PineLikeWorkerPort {
  posted: Array<Record<string, unknown>>
  terminated: number
  respond: (data: unknown) => void
  emitError: () => void
}

function createFakeWorker (): FakeWorker {
  const messageListeners: Array<(event: unknown) => void> = []
  const errorListeners: Array<(event: unknown) => void> = []
  const worker: FakeWorker = {
    posted: [],
    terminated: 0,
    postMessage: message => { worker.posted.push(message as Record<string, unknown>) },
    addEventListener: (type, listener) => {
      if (type === 'message') messageListeners.push(listener as (event: unknown) => void)
      else errorListeners.push(listener as (event: unknown) => void)
    },
    removeEventListener: (type, listener) => {
      const list = type === 'message' ? messageListeners : errorListeners
      const index = list.indexOf(listener as (event: unknown) => void)
      if (index >= 0) list.splice(index, 1)
    },
    terminate: () => { worker.terminated++ },
    respond: data => { [...messageListeners].forEach(listener => { listener({ data }) }) },
    emitError: () => { [...errorListeners].forEach(listener => { listener({}) }) }
  }
  return worker
}

/** Same `calc` Core calls: the template is stateless and resolves through the token. */
const templateCalc = createPineLikeScriptTemplate('probe', 'probe', '#fff').calc

function calculate (handle: PineLikeScriptHandle, closeList: number[]): Promise<Array<{ value?: number }>> {
  return Promise.resolve(templateCalc(bars(closeList), { extendData: handle.token } as never))
}

function setup (declarations: PineLikeScriptDeclaration[] = [declaration()], deadlineMs = 20): {
  runtime: PineLikeRuntime
  workers: FakeWorker[]
  handles: PineLikeScriptHandle[]
} {
  const workers: FakeWorker[] = []
  const runtime = createPineLikeRuntime({
    // A short deadline keeps tests that leave a request pending from waiting for
    // the production budget; the deadline case opts back into the real value.
    deadlineMs,
    createWorker: () => {
      const worker = createFakeWorker()
      workers.push(worker)
      return worker
    }
  })
  return { runtime, workers, handles: runtime.apply(compile(declarations)) }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('pine-like runtime: declaration surface', () => {
  it('returns one handle per script without leaking the source or the AST', () => {
    const { runtime, handles } = setup()
    expect(handles).toHaveLength(1)
    const [handle] = handles
    expect(Object.keys(handle).sort()).toEqual(['id', 'name', 'shortName', 'token', 'visible'])
    expect(handle.name.startsWith('__pro_pine_like_v1_sma_')).toBe(true)
    expect(handle.shortName).toBe('Pine: SMA close')
    expect(handle.visible).toBe(true)
    expect(runtime.getDeclarations()).toEqual([declaration()])
    expect(runtime.getStatuses()).toEqual([{ id: 'sma', state: 'loading' }])
  })

  it('rejects an invalid list without touching the active scripts', async () => {
    const { runtime, handles } = setup()
    const before = runtime.getDeclarations()
    expect(runtime.compile([declaration({ id: 'bad id' })]).ok).toBe(false)
    expect(runtime.getDeclarations()).toEqual(before)
    expect(runtime.getStatuses()).toEqual([{ id: 'sma', state: 'loading' }])
    // The still-active script keeps working: validation never half-applies.
    await expect(calculate(handles[0], [1, 2, 3])).resolves.toEqual([{}, {}, {}])
  })
})

describe('pine-like runtime: calculation', () => {
  it('posts the protocol message and maps the answer to one point per bar', async () => {
    const { workers, handles } = setup()
    const [handle] = handles
    const pending = calculate(handle, [10, 11, 12])
    const worker = workers[0]
    expect(worker.posted).toHaveLength(1)
    const request = worker.posted[0]
    expect(request.type).toBe('calc')
    expect(request.id).toBe('sma')
    expect(request.revision).toBe(handle.name.split('_').pop())
    expect(request.generation).toBe(1)
    expect(request.closes).toEqual([10, 11, 12])
    expect(typeof request.program).toBe('object')

    worker.respond({ type: 'result', id: 'sma', revision: request.revision, generation: 1, values: [null, 10.5, 11] })
    await expect(pending).resolves.toEqual([{}, { value: 10.5 }, { value: 11 }])
  })

  it('keeps exactly one request in flight and lets the newest queued request win', async () => {
    const { workers, handles } = setup()
    // The worker is created on the first calculation, not when the runtime does.
    const first = calculate(handles[0], [1, 2, 3])
    const worker = workers[0]
    const second = calculate(handles[0], [1, 2, 4])
    const third = calculate(handles[0], [1, 2, 5])
    expect(worker.posted).toHaveLength(1)

    // The middle request is superseded and settles empty right away.
    await expect(second).resolves.toEqual([{}, {}, {}])
    expect(worker.posted).toHaveLength(1)

    worker.respond({ type: 'result', id: 'sma', revision: worker.posted[0].revision, generation: 1, values: [null, null, 2] })
    await expect(first).resolves.toEqual([{}, {}, { value: 2 }])
    expect(worker.posted).toHaveLength(2)
    expect(worker.posted[1].closes).toEqual([1, 2, 5])
    expect(worker.posted[1].generation).toBe(3)

    worker.respond({ type: 'result', id: 'sma', revision: worker.posted[1].revision, generation: 3, values: [null, null, 5] })
    await expect(third).resolves.toEqual([{}, {}, { value: 5 }])
  })

  it('ignores a late answer for an already settled generation', async () => {
    const { workers, runtime, handles } = setup()
    const pending = calculate(handles[0], [1, 2, 3])
    const worker = workers[0]
    const revision = worker.posted[0].revision
    worker.respond({ type: 'result', id: 'sma', revision, generation: 1, values: [1, 2, 3] })
    await expect(pending).resolves.toEqual([{ value: 1 }, { value: 2 }, { value: 3 }])
    // A duplicate of the same answer must not change the status or resolve anything else.
    worker.respond({ type: 'result', id: 'sma', revision, generation: 1, values: [9, 9, 9] })
    expect(runtime.getStatuses()).toEqual([{ id: 'sma', state: 'ready' }])
  })

  it('turns an answer of the wrong length into an error and empty points', async () => {
    const { workers, runtime, handles } = setup()
    const pending = calculate(handles[0], [1, 2, 3])
    const worker = workers[0]
    worker.respond({ type: 'result', id: 'sma', revision: worker.posted[0].revision, generation: 1, values: [1] })
    await expect(pending).resolves.toEqual([{}, {}, {}])
    expect(runtime.getStatuses()[0]).toMatchObject({ state: 'error', code: 'E_PROTOCOL' })
  })

  it('reports a worker error, settles the request and recreates the worker on the next call', async () => {
    const { workers, runtime, handles } = setup()
    const pending = calculate(handles[0], [1, 2, 3])
    workers[0].emitError()
    await expect(pending).resolves.toEqual([{}, {}, {}])
    expect(workers[0].terminated).toBe(1)
    expect(runtime.getStatuses()[0]).toMatchObject({ state: 'error', code: 'E_WORKER' })

    const retry = calculate(handles[0], [1, 2, 3])
    expect(workers).toHaveLength(2)
    workers[1].respond({ type: 'result', id: 'sma', revision: workers[1].posted[0].revision, generation: workers[1].posted[0].generation, values: [1, 2, 3] })
    await expect(retry).resolves.toEqual([{ value: 1 }, { value: 2 }, { value: 3 }])
    expect(runtime.getStatuses()).toEqual([{ id: 'sma', state: 'ready' }])
  })

  it('kills a stuck worker at the deadline and retries the newest queued request on a new one', async () => {
    vi.useFakeTimers()
    const { workers, runtime, handles } = setup([declaration()], PINE_LIKE_WORKER_DEADLINE_MS)
    const stuck = calculate(handles[0], [1, 2, 3])
    vi.advanceTimersByTime(PINE_LIKE_WORKER_DEADLINE_MS + 1)
    await expect(stuck).resolves.toEqual([{}, {}, {}])
    expect(workers[0].terminated).toBe(1)
    expect(runtime.getStatuses()[0]).toMatchObject({ state: 'error', code: 'E_TIMEOUT' })
    expect(workers).toHaveLength(2)

    const retry = calculate(handles[0], [4, 5, 6])
    const worker = workers[1]
    expect(worker.posted).toHaveLength(1)
    worker.respond({ type: 'result', id: 'sma', revision: worker.posted[0].revision, generation: worker.posted[0].generation, values: [4, 5, 6] })
    await expect(retry).resolves.toEqual([{ value: 4 }, { value: 5 }, { value: 6 }])
  })

  it('marks every active script as timed out when their shared worker is terminated', async () => {
    vi.useFakeTimers()
    const { runtime, handles } = setup([declaration(), declaration({ id: 'ema', source: EMA })], PINE_LIKE_WORKER_DEADLINE_MS)
    const sma = calculate(handles[0], [1, 2, 3])
    const ema = calculate(handles[1], [1, 2, 3])

    vi.advanceTimersByTime(PINE_LIKE_WORKER_DEADLINE_MS + 1)
    await expect(sma).resolves.toEqual([{}, {}, {}])
    await expect(ema).resolves.toEqual([{}, {}, {}])
    expect(runtime.getStatuses()).toEqual([
      { id: 'sma', state: 'error', code: 'E_TIMEOUT' },
      { id: 'ema', state: 'error', code: 'E_TIMEOUT' }
    ])
  })

  it('settles every pending request on dispose and never posts afterwards', async () => {
    const { workers, runtime, handles } = setup()
    const pending = calculate(handles[0], [1, 2, 3])
    const queued = calculate(handles[0], [1, 2, 4])
    runtime.dispose()
    await expect(pending).resolves.toEqual([{}, {}, {}])
    await expect(queued).resolves.toEqual([{}, {}, {}])
    expect(workers[0].terminated).toBe(1)
    expect(runtime.getStatuses()).toEqual([])
    await expect(calculate(handles[0], [1, 2, 3])).resolves.toEqual([{}, {}, {}])
    expect(workers[0].posted).toHaveLength(1)
  })

  it('refuses a chart with more bars than the budget instead of computing a slice', async () => {
    const { workers, runtime, handles } = setup()
    const oversized = new Array(MAX_PINE_LIKE_BARS + 1).fill(1)
    const points = await calculate(handles[0], oversized)
    expect(points).toHaveLength(MAX_PINE_LIKE_BARS + 1)
    expect(points.every(point => point.value === undefined)).toBe(true)
    expect(workers).toHaveLength(0)
    expect(runtime.getStatuses()[0]).toMatchObject({ state: 'error', code: 'E_LIMIT' })
  })

  it('reports an unavailable worker instead of computing on the main thread', async () => {
    const runtime = createPineLikeRuntime({ createWorker: () => null })
    const [handle] = runtime.apply(compile([declaration()]))
    await expect(calculate(handle, [1, 2, 3])).resolves.toEqual([{}, {}, {}])
    expect(runtime.getStatuses()[0]).toMatchObject({ state: 'error', code: 'E_UNAVAILABLE' })
  })

  it('drops the token of a replaced script so its old indicator cannot compute', async () => {
    const { runtime, workers, handles } = setup()
    const stale = handles[0]
    const replacement = runtime.apply(compile([declaration({ source: EMA })]))
    expect(replacement[0].token).not.toBe(stale.token)
    await expect(calculate(stale, [1, 2, 3])).resolves.toEqual([{}, {}, {}])
    expect(workers).toHaveLength(0)
  })

  it('keeps the public status free of worker, promise and AST details', async () => {
    const { workers, runtime, handles } = setup()
    const pending = calculate(handles[0], [1, 2, 3])
    workers[0].respond({ type: 'error', id: 'sma', revision: workers[0].posted[0].revision, generation: 1, error: { code: 'E_RUNTIME', line: 3, column: 5 } })
    await pending
    const [status] = runtime.getStatuses()
    expect(Object.keys(status).sort()).toEqual(['code', 'column', 'id', 'line', 'state'])
    expect(JSON.parse(JSON.stringify(status))).toEqual(status)
  })
})
