import { fireEvent, render, screen } from '@solidjs/testing-library'
import { describe, expect, it, vi } from 'vitest'

import Modal from '../component/modal'
import Select from '../component/select'
import PeriodBar from './period-bar'
import DrawingBar from './drawing-bar'
import IndicatorModal from './indicator-modal'
import DrawingContextMenu from './drawing-context-menu'

const locale = 'en-US'

describe('Modal focus management', () => {
  it('focuses the first control, closes on Escape and restores the trigger focus', async () => {
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()
    const onClose = vi.fn()
    const view = render(() => (
      <Modal title="Test" onClose={onClose}>
        <button type="button">First</button>
      </Modal>
    ))
    await Promise.resolve()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }))

    fireEvent.keyDown(view.container.querySelector('.klinecharts-pro-modal')!, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    view.unmount()
    expect(trigger.isConnected).toBe(true)
    expect(document.activeElement).toBe(trigger)
    trigger.remove()
  })

  it('exposes a native close button with an accessible name', () => {
    render(() => <Modal title="Test" closeLabel="Close dialog" onClose={() => {}}>content</Modal>)
    const close = screen.getByRole('button', { name: 'Close dialog' })
    expect(close.tagName).toBe('BUTTON')
  })

  it('does not close the modal when an inner Select handles Escape', () => {
    const onClose = vi.fn()
    render(() => <Modal title="Test" onClose={onClose}><Select value="Choice" dataSource={['Choice']}/></Modal>)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Choice' }), { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
})

describe('PeriodBar keyboard actions', () => {
  const periods = [
    { multiplier: 1, timespan: 'minute', text: '1m' },
    { multiplier: 5, timespan: 'minute', text: '5m' }
  ]
  const baseProps = {
    locale, spread: false, symbol: { ticker: 'BTC', name: 'Bitcoin', pricePrecision: 2, volumePrecision: 2 },
    period: periods[0], periods,
    onMenuClick: () => {}, onSymbolClick: () => {}, onPeriodChange: () => {},
    onDateRangeClick: () => {}, onReplayClick: () => {}, onIndicatorClick: () => {},
    onTimezoneClick: () => {}, onSettingClick: () => {}, onScreenshotClick: () => {}
  }

  it('uses native buttons and reports the selected period with aria-pressed', () => {
    render(() => <PeriodBar {...baseProps}/>)
    const selected = screen.getByRole('button', { name: 'Period 1m' }) as HTMLButtonElement
    const other = screen.getByRole('button', { name: 'Period 5m' }) as HTMLButtonElement
    expect(selected.tagName).toBe('BUTTON')
    expect(selected.getAttribute('aria-pressed')).toBe('true')
    expect(other.getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: 'Menu' }).tagName).toBe('BUTTON')
    expect(screen.getByRole('button', { name: 'Replay' }).tagName).toBe('BUTTON')
  })

  it('activates a period with Enter exactly once', () => {
    const onPeriodChange = vi.fn()
    render(() => <PeriodBar {...baseProps} onPeriodChange={onPeriodChange}/>)
    const target = screen.getByRole('button', { name: 'Period 5m' })
    fireEvent.keyDown(target, { key: 'Enter' })
    // jsdom does not synthesise click from Enter on a button; fire click to verify hookup.
    fireEvent.click(target)
    expect(onPeriodChange).toHaveBeenCalledTimes(1)
  })
})

describe('DrawingBar keyboard actions', () => {
  const baseProps = {
    locale,
    onDrawingItemClick: () => {}, onModeChange: () => {}, onLockChange: () => {},
    onVisibleChange: () => {}, onRemoveClick: () => {}, onManageClick: () => {}
  }

  it('uses native buttons for tools and closes the submenu on Escape', () => {
    render(() => <DrawingBar {...baseProps}/>)
    const options = screen.getAllByRole('button', { name: 'Drawing options' })
    expect(options.length).toBeGreaterThan(0)
    expect(options[0].tagName).toBe('BUTTON')
    fireEvent.click(options[0])
    expect(options[0].getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(options[0].closest('.item')!, { key: 'Escape' })
    expect(options[0].getAttribute('aria-expanded')).toBe('false')
  })

  it('keeps an open submenu while focus moves to one of its options', () => {
    const view = render(() => <DrawingBar {...baseProps}/>)
    const options = screen.getAllByRole('button', { name: 'Drawing options' })[0]
    fireEvent.click(options)
    const item = options.closest('.item')!
    const option = item.querySelector<HTMLButtonElement>('.drawing-option-button')!
    fireEvent.focusOut(item, { relatedTarget: option })
    expect(options.getAttribute('aria-expanded')).toBe('true')
    view.unmount()
  })

  it('exposes lock, visibility and remove as native buttons', () => {
    render(() => <DrawingBar {...baseProps}/>)
    expect(screen.getByRole('button', { name: 'Lock' }).tagName).toBe('BUTTON')
    expect(screen.getByRole('button', { name: 'Hide' }).tagName).toBe('BUTTON')
    expect(screen.getByRole('button', { name: 'Remove' }).tagName).toBe('BUTTON')
  })
})

describe('IndicatorModal single keyboard action', () => {
  it('toggles an indicator exactly once through the checkbox', () => {
    const onMainIndicatorChange = vi.fn()
    render(() => (
      <IndicatorModal
        locale={locale}
        mainIndicators={[]}
        subIndicators={{}}
        onMainIndicatorChange={onMainIndicatorChange}
        onSubIndicatorChange={() => {}}
        onClose={() => {}}/>
    ))
    const checkbox = screen.getAllByRole('checkbox')[0]
    fireEvent.keyDown(checkbox, { key: ' ' })
    expect(onMainIndicatorChange).toHaveBeenCalledTimes(1)
    expect(onMainIndicatorChange).toHaveBeenCalledWith(expect.objectContaining({ name: 'MA', added: true }))
  })
})

describe('DrawingContextMenu keyboard actions', () => {
  it('focuses the first item, executes an action and closes on Escape', () => {
    const onRemove = vi.fn()
    const onClose = vi.fn()
    const view = render(() => (
      <DrawingContextMenu
        locale={locale}
        object={{ id: 'x', name: 'segment', paneId: 'candle_pane', visible: true, lock: false }}
        x={10} y={10}
        onVisibleChange={() => {}}
        onLockChange={() => {}}
        onRemove={onRemove}
        onClose={onClose}/>
    ))
    expect(document.activeElement?.tagName).toBe('BUTTON')
    fireEvent.click(screen.getByText('Remove'))
    expect(onRemove).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(view.container, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})
