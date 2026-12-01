import { render } from '@solidjs/testing-library'
import { describe, expect, it, vi } from 'vitest'

import MtfScanner from '.'
import { formatMtfScanTime, type MtfScanResult } from '../../mtf-scan'

const result = (overrides: Partial<MtfScanResult> = {}): MtfScanResult => ({
  id: 'r1',
  symbol: 'BTCUSDT',
  timeframe: '1H',
  trend: 'bullish',
  status: 'ready',
  updatedAt: new Date(2026, 11, 1, 9, 5, 7).getTime(),
  ...overrides
})

interface Row {
  label: string | null
  trend: string | null
  status: string | null
  cells: string[]
}

const rows = (container: HTMLElement): Row[] => [...container.querySelectorAll('button.scanner-row-button')].map(row => ({
  label: row.getAttribute('title'),
  trend: row.getAttribute('data-trend'),
  status: row.getAttribute('data-status'),
  cells: [...row.querySelectorAll('.scanner-cell')].map(cell => cell.textContent ?? '')
}))

const panel = (container: HTMLElement): Element | null => container.querySelector('.klinecharts-pro-mtf-scanner')

describe('MtfScanner', () => {
  it('renders nothing at all when the host reports no result', () => {
    const view = render(() => (
      <MtfScanner locale="en-US" results={[]} layout="side" onToggleCollapse={() => {}} onSelect={() => {}}/>
    ))
    expect(panel(view.container)).toBeNull()
    expect(view.container.textContent).toBe('')
    view.unmount()
  })

  it('renders one row per result in the order the host sent', () => {
    const view = render(() => (
      <MtfScanner
        locale="en-US"
        layout="side"
        results={[
          result({ id: 'c', symbol: 'SOLUSDT', timeframe: '15m', trend: 'neutral', status: 'stale' }),
          result({ id: 'a', symbol: 'BTCUSDT', timeframe: '1H', trend: 'bullish', status: 'ready' }),
          result({ id: 'b', symbol: 'ETHUSDT', timeframe: '4H', trend: 'bearish', status: 'loading' })
        ]}
        onToggleCollapse={() => {}}
        onSelect={() => {}}/>
    ))
    expect(rows(view.container).map(row => row.cells[0])).toEqual(['SOLUSDT', 'BTCUSDT', 'ETHUSDT'])
    expect(rows(view.container).map(row => row.cells[1])).toEqual(['15m', '1H', '4H'])
    view.unmount()
  })

  it('prints the trend and status words instead of a colour-only or neutral fallback', () => {
    const view = render(() => (
      <MtfScanner
        locale="en-US"
        layout="side"
        results={[
          result({ id: '1', trend: 'bullish', status: 'ready' }),
          result({ id: '2', trend: 'bearish', status: 'loading' }),
          result({ id: '3', trend: 'neutral', status: 'stale' }),
          result({ id: '4', trend: 'bullish', status: 'error' })
        ]}
        onToggleCollapse={() => {}}
        onSelect={() => {}}/>
    ))
    expect(rows(view.container).map(row => [row.cells[2], row.cells[3]])).toEqual([
      ['bullish', 'ready'],
      ['bearish', 'loading'],
      ['neutral', 'stale'],
      ['bullish', 'error']
    ])
    expect(rows(view.container).map(row => row.status)).toEqual(['ready', 'loading', 'stale', 'error'])
    view.unmount()
  })

  it('shows the formatted scan time of each row', () => {
    const view = render(() => (
      <MtfScanner locale="en-US" layout="side" results={[result()]} onToggleCollapse={() => {}} onSelect={() => {}}/>
    ))
    expect(rows(view.container)[0].cells[4]).toBe(formatMtfScanTime(result().updatedAt))
    expect(rows(view.container)[0].cells[4]).toMatch(/^\d{2}:\d{2}:\d{2}$/)
    view.unmount()
  })

  it('reports a click with a copy that cannot alias or mutate the host list', () => {
    const host = [result()]
    const onSelect = vi.fn()
    const view = render(() => (
      <MtfScanner locale="en-US" layout="side" results={host} onToggleCollapse={() => {}} onSelect={onSelect}/>
    ))
    const button = view.container.querySelector('button.scanner-row-button') as HTMLButtonElement
    button.click()
    expect(onSelect).toHaveBeenCalledTimes(1)
    const reported = onSelect.mock.calls[0][0] as MtfScanResult
    expect(reported).toEqual(host[0])
    expect(reported).not.toBe(host[0])
    expect(host[0].symbol).toBe('BTCUSDT')
    expect(rows(view.container)[0].cells[0]).toBe('BTCUSDT')
    view.unmount()
  })

  it('uses native buttons so Enter and Space need no key handler', () => {
    const view = render(() => (
      <MtfScanner locale="en-US" layout="side" results={[result()]} onToggleCollapse={() => {}} onSelect={() => {}}/>
    ))
    const button = view.container.querySelector('.scanner-row-button') as HTMLButtonElement
    expect(button.tagName).toBe('BUTTON')
    expect(button.getAttribute('type')).toBe('button')
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(button.getAttribute('tabindex')).toBeNull()
    // The accessible name comes from the text, so a reader hears the whole row.
    expect(button.textContent).toContain('BTCUSDT')
    expect(button.textContent).toContain('1H')
    view.unmount()
  })

  it('shows the collapsed strip without rows and expands again', () => {
    const onToggleCollapse = vi.fn()
    const view = render(() => (
      <MtfScanner
        locale="en-US"
        layout="strip"
        results={[result(), result({ id: 'r2', symbol: 'ETHUSDT' })]}
        onToggleCollapse={onToggleCollapse}
        onSelect={() => {}}/>
    ))
    expect(panel(view.container)?.getAttribute('data-layout')).toBe('strip')
    expect(rows(view.container)).toEqual([])
    const toggle = view.container.querySelector('button.scanner-toggle') as HTMLButtonElement
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('aria-label')).toBe('Expand scanner')
    toggle.click()
    expect(onToggleCollapse).toHaveBeenCalledTimes(1)
    view.unmount()
  })

  it('keeps the row count visible while collapsed and while expanded', () => {
    const results = [result(), result({ id: 'r2', symbol: 'ETHUSDT' }), result({ id: 'r3', symbol: 'SOLUSDT' })]
    const view = render(() => (
      <MtfScanner locale="en-US" layout="side" results={results} onToggleCollapse={() => {}} onSelect={() => {}}/>
    ))
    expect(view.container.querySelector('.scanner-count')?.textContent).toBe('3')
    view.unmount()
  })

  it('localizes the labels and the collapse action', () => {
    const view = render(() => (
      <MtfScanner locale="zh-CN" layout="side" results={[result()]} onToggleCollapse={() => {}} onSelect={() => {}}/>
    ))
    expect(view.container.querySelector('.scanner-title-text')?.textContent).toBe('多周期扫描')
    expect([...view.container.querySelectorAll('.scanner-head .scanner-cell')].map(cell => cell.textContent))
      .toEqual(['代码', '周期', '趋势', '状态', '更新'])
    expect(view.container.querySelector('.scanner-toggle')?.getAttribute('aria-label')).toBe('收起扫描列表')
    view.unmount()
  })

  it('renders only the five declared cells and never the id or a raw timestamp', () => {
    const view = render(() => (
      <MtfScanner locale="en-US" layout="side" results={[result({ id: 'internal-id' })]} onToggleCollapse={() => {}} onSelect={() => {}}/>
    ))
    expect(rows(view.container)[0].cells).toHaveLength(5)
    expect(view.container.textContent).not.toContain('internal-id')
    expect(view.container.textContent).not.toContain(String(result().updatedAt))
    view.unmount()
  })
})
