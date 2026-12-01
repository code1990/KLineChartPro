import { render } from '@solidjs/testing-library'
import { createSignal } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import PineLikeScriptPanel, { PINE_LIKE_STATUS_POLL_MS } from '.'
import type { PineLikeScriptDeclaration } from '../../script/declaration'
import type { PineLikeScriptStatus } from '../../script/runtime'

const declaration = (id: string, source?: string): PineLikeScriptDeclaration => ({
  id,
  languageVersion: 1,
  source: source ?? `indicator("${id}", overlay = true)\nlength = 20\nplot(sma(close, length))\n`,
  visible: true
})

interface Row {
  id: string | null
  state: string | null
  detail: string | null
}

const rows = (container: HTMLElement): Row[] => [...container.querySelectorAll('.script-item')].map(row => ({
  id: row.querySelector('.script-id')?.textContent ?? null,
  state: row.getAttribute('data-state'),
  detail: row.querySelector('.script-detail')?.textContent ?? null
}))

const flush = async (): Promise<void> => { await Promise.resolve(); await Promise.resolve() }

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('PineLikeScriptPanel', () => {
  it('renders nothing and never polls when the chart declares no script', async () => {
    const getStatuses = vi.fn(() => [] as PineLikeScriptStatus[])
    const view = render(() => <PineLikeScriptPanel scripts={[]} getStatuses={getStatuses}/>)
    await flush()
    expect(view.container.querySelector('.klinecharts-pro-pine-like-script-panel')).toBeNull()
    expect(getStatuses).not.toHaveBeenCalled()
    vi.advanceTimersByTime(PINE_LIKE_STATUS_POLL_MS * 4)
    expect(getStatuses).not.toHaveBeenCalled()
    view.unmount()
  })

  it('keeps declaration order and matches statuses by id instead of position', async () => {
    const getStatuses = () => [
      { id: 'rsi', state: 'error', code: 'E_WORKER' },
      { id: 'sma', state: 'ready' },
      { id: 'ema', state: 'loading' }
    ] as PineLikeScriptStatus[]
    const view = render(() => (
      <PineLikeScriptPanel scripts={[declaration('sma'), declaration('ema'), declaration('rsi')]} getStatuses={getStatuses}/>
    ))
    await flush()
    expect(rows(view.container)).toEqual([
      { id: 'sma', state: 'ready', detail: null },
      { id: 'ema', state: 'loading', detail: null },
      { id: 'rsi', state: 'error', detail: 'E_WORKER' }
    ])
    view.unmount()
  })

  it('shows the stable error code with an optional line and column only on an error row', async () => {
    const getStatuses = () => [
      { id: 'sma', state: 'loading' },
      { id: 'ema', state: 'ready' },
      { id: 'rsi', state: 'error', code: 'E_DECLARATION_PARSE', line: 2, column: 7 }
    ] as PineLikeScriptStatus[]
    const view = render(() => (
      <PineLikeScriptPanel scripts={[declaration('sma'), declaration('ema'), declaration('rsi')]} getStatuses={getStatuses}/>
    ))
    await flush()
    expect(rows(view.container)).toEqual([
      { id: 'sma', state: 'loading', detail: null },
      { id: 'ema', state: 'ready', detail: null },
      { id: 'rsi', state: 'error', detail: 'E_DECLARATION_PARSE 2:7' }
    ])
    // The readable text carries the state; data-state is only a styling hook.
    const states = [...view.container.querySelectorAll('.script-state')].map(node => node.textContent)
    expect(states).toEqual(['loading', 'ready', 'error'])
    view.unmount()
  })

  it('shows a whole-number position without inventing a column', async () => {
    const getStatuses = () => [{ id: 'sma', state: 'error', code: 'E_WORKER', line: 3 }] as PineLikeScriptStatus[]
    const view = render(() => <PineLikeScriptPanel scripts={[declaration('sma')]} getStatuses={getStatuses}/>)
    await flush()
    expect(rows(view.container)[0].detail).toBe('E_WORKER 3')
    view.unmount()
  })

  it('renders one row per declaration while a status is missing', async () => {
    const getStatuses = () => [{ id: 'sma', state: 'ready' }] as PineLikeScriptStatus[]
    const view = render(() => <PineLikeScriptPanel scripts={[declaration('sma'), declaration('ema')]} getStatuses={getStatuses}/>)
    await flush()
    expect(rows(view.container)).toEqual([
      { id: 'sma', state: 'ready', detail: null },
      { id: 'ema', state: 'loading', detail: null }
    ])
    view.unmount()
  })

  it('does not assign an unknown status to a declaration by position', async () => {
    const getStatuses = () => [{ id: 'unknown', state: 'error', code: 'E_WORKER' }] as PineLikeScriptStatus[]
    const view = render(() => <PineLikeScriptPanel scripts={[declaration('sma')]} getStatuses={getStatuses}/>)
    await flush()
    expect(rows(view.container)).toEqual([{ id: 'sma', state: 'loading', detail: null }])
    view.unmount()
  })

  it('refreshes the rows from the polling reader', async () => {
    let statuses: PineLikeScriptStatus[] = [{ id: 'sma', state: 'loading' }]
    const view = render(() => <PineLikeScriptPanel scripts={[declaration('sma')]} getStatuses={() => statuses}/>)
    await flush()
    expect(rows(view.container)[0].state).toBe('loading')
    statuses = [{ id: 'sma', state: 'ready' }]
    vi.advanceTimersByTime(PINE_LIKE_STATUS_POLL_MS)
    await flush()
    expect(rows(view.container)[0].state).toBe('ready')
    view.unmount()
  })

  it('re-arms and renders a replaced declaration list without waiting for a tick', async () => {
    const [scripts, setScripts] = createSignal([declaration('sma')])
    const getStatuses = () => [{ id: 'sma', state: 'ready' }, { id: 'ema', state: 'ready' }] as PineLikeScriptStatus[]
    const view = render(() => <PineLikeScriptPanel scripts={scripts()} getStatuses={getStatuses}/>)
    await flush()
    expect(rows(view.container).map(row => row.id)).toEqual(['sma'])
    setScripts([declaration('sma'), declaration('ema')])
    await flush()
    expect(rows(view.container).map(row => row.id)).toEqual(['sma', 'ema'])
    setScripts([])
    await flush()
    expect(view.container.querySelector('.klinecharts-pro-pine-like-script-panel')).toBeNull()
    view.unmount()
  })

  it('stops polling on cleanup', async () => {
    const getStatuses = vi.fn(() => [{ id: 'sma', state: 'ready' }] as PineLikeScriptStatus[])
    const view = render(() => <PineLikeScriptPanel scripts={[declaration('sma')]} getStatuses={getStatuses}/>)
    await flush()
    const calls = getStatuses.mock.calls.length
    expect(calls).toBeGreaterThan(0)
    vi.advanceTimersByTime(PINE_LIKE_STATUS_POLL_MS)
    expect(getStatuses.mock.calls.length).toBe(calls + 1)
    view.unmount()
    vi.advanceTimersByTime(PINE_LIKE_STATUS_POLL_MS * 4)
    expect(getStatuses.mock.calls.length).toBe(calls + 1)
  })

  it('never renders the script source, only the id and the state', async () => {
    const source = 'indicator("SECRET_MARKER", overlay = true)\nlength = 20\nplot(sma(close, length))\n'
    const getStatuses = () => [{ id: 'sma', state: 'error', code: 'E_WORKER' }] as PineLikeScriptStatus[]
    const view = render(() => <PineLikeScriptPanel scripts={[declaration('sma', source)]} getStatuses={getStatuses}/>)
    await flush()
    expect(view.container.innerHTML).not.toContain('SECRET_MARKER')
    expect(view.container.textContent).not.toContain('plot(')
    view.unmount()
  })
})
