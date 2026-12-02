/**
 * P6: the status panel renders the public snapshots and nothing else.
 *
 * It is a polling reader, so the test advances the clock instead of waiting for
 * real time; a state change is expected to appear after at most one interval.
 */

import { render, screen } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PineScriptDeclaration } from '../../script/declaration'
import type { PineScriptStatus } from '../../script/runtime'
import PineScriptPanel, { PINE_SCRIPT_STATUS_POLL_MS } from './index'

const declaration: PineScriptDeclaration = { id: 'sma', languageVersion: 6, source: '//@version=6\nplot(close)\n', visible: true }
const scripts: PineScriptDeclaration[] = [declaration]

const statuses = (value: PineScriptStatus[]): (() => PineScriptStatus[]) => () => value

afterEach(() => {
  vi.useRealTimers()
})

describe('PineScriptPanel', () => {
  it('renders nothing when the host declared no scripts', () => {
    render(() => <PineScriptPanel scripts={[]} getStatuses={statuses([])} />)
    expect(screen.queryByText('sma')).toBeNull()
  })

  it('renders one row per status with its state and code', () => {
    render(() => (
      <PineScriptPanel
        scripts={scripts}
        getStatuses={statuses([
          { id: 'sma', state: 'ready' },
          { id: 'slow', state: 'error', code: 'E_UNKNOWN_IDENTIFIER', message: 'unknown', line: 2, column: 7 }
        ])}/>
    ))
    expect(screen.getByText('sma')).toBeTruthy()
    expect(screen.getByText('ready')).toBeTruthy()
    expect(screen.getByText('slow')).toBeTruthy()
    expect(screen.getByText('E_UNKNOWN_IDENTIFIER')).toBeTruthy()
    expect(screen.getByText('2:7')).toBeTruthy()
  })

  it('re-reads the status list on the documented interval', () => {
    vi.useFakeTimers()
    let current: PineScriptStatus[] = [{ id: 'sma', state: 'loading' }]
    render(() => <PineScriptPanel scripts={scripts} getStatuses={() => current} />)
    expect(screen.getByText('loading')).toBeTruthy()

    current = [{ id: 'sma', state: 'ready' }]
    vi.advanceTimersByTime(PINE_SCRIPT_STATUS_POLL_MS)
    expect(screen.getByText('ready')).toBeTruthy()
    expect(screen.queryByText('loading')).toBeNull()
  })

  it('omits the position when the runtime reported none', () => {
    render(() => <PineScriptPanel scripts={scripts} getStatuses={statuses([{ id: 'sma', state: 'loading' }])} />)
    expect(document.querySelector('.klinecharts-pro-pine-script-position')).toBeNull()
  })
})
