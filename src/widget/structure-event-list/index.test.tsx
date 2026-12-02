import { render } from '@solidjs/testing-library'
import { describe, expect, it, vi } from 'vitest'

import type { StructureEvent } from '../../structure-event'
import { createStructureEventFilter, type StructureEventFilter } from '../../structure-event-list'
import StructureEventList from '.'

const event = (overrides: Partial<StructureEvent> = {}): StructureEvent => ({
  id: 'e1',
  kind: 'bos',
  direction: 'bullish',
  pivotTimestamp: new Date(2026, 11, 1, 9, 0).getTime(),
  timestamp: new Date(2026, 11, 1, 10, 30).getTime(),
  level: 200,
  confirmed: true,
  ...overrides
})

const rows = (container: HTMLElement): Array<{ cells: string[], selected: string | null, title: string | null }> =>
  [...container.querySelectorAll('button.structure-row-button')].map(row => ({
    cells: [...row.querySelectorAll('.structure-cell')].map(cell => cell.textContent ?? ''),
    selected: row.getAttribute('data-selected'),
    title: row.getAttribute('title')
  }))

const chips = (container: HTMLElement): Array<{ text: string, pressed: string | null, group: string | null }> =>
  [...container.querySelectorAll('button.structure-chip')].map(chip => ({
    text: chip.textContent ?? '',
    pressed: chip.getAttribute('aria-pressed'),
    group: chip.closest('.structure-filter')?.getAttribute('aria-label') ?? null
  }))

const panel = (container: HTMLElement): Element | null => container.querySelector('.klinecharts-pro-structure-event-list')

const renderPanel = (overrides: {
  events?: StructureEvent[]
  filter?: StructureEventFilter
  selectedId?: string | null
  layout?: 'side' | 'side-strip' | 'bottom' | 'bottom-strip'
  locale?: string
  pricePrecision?: number
  onSelect?: (event: StructureEvent) => void
  onToggleFilter?: (toggle: unknown) => void
  onToggleCollapse?: () => void
} = {}): ReturnType<typeof render> => render(() => (
  <StructureEventList
    locale={overrides.locale ?? 'en-US'}
    events={overrides.events ?? [event()]}
    filter={overrides.filter ?? createStructureEventFilter()}
    selectedId={overrides.selectedId ?? null}
    layout={overrides.layout ?? 'side'}
    pricePrecision={overrides.pricePrecision ?? 2}
    onToggleFilter={overrides.onToggleFilter ?? (() => {})}
    onToggleCollapse={overrides.onToggleCollapse ?? (() => {})}
    onSelect={overrides.onSelect ?? (() => {})}/>
))

describe('StructureEventList', () => {
  it('renders nothing at all when the host reported no event', () => {
    const view = renderPanel({ events: [] })
    expect(panel(view.container)).toBeNull()
    expect(view.container.textContent).toBe('')
    view.unmount()
  })

  it('lists the newest timestamp first with the five fixed fields', () => {
    const view = renderPanel({
      events: [
        event({ id: 'old', timestamp: new Date(2026, 11, 1, 9, 5).getTime(), level: 95, kind: 'bos', direction: 'bearish', confirmed: false }),
        event({ id: 'new', timestamp: new Date(2026, 11, 1, 10, 30).getTime(), level: 200, kind: 'choch', direction: 'bullish', confirmed: true })
      ]
    })
    const list = rows(view.container)
    expect(list.map(row => row.cells)).toEqual([
      ['ChoCH \u25B2', 'bullish', 'confirmed', '200.00', '12-01 10:30'],
      ['BoS \u25BC?', 'bearish', 'provisional', '95.00', '12-01 09:05']
    ])
    view.unmount()
  })

  it('starts with every chip pressed and the whole list visible', () => {
    const view = renderPanel()
    expect(chips(view.container).map(chip => [chip.text, chip.pressed])).toEqual([
      ['BoS', 'true'], ['ChoCH', 'true'],
      ['bullish', 'true'], ['bearish', 'true'],
      ['confirmed', 'true'], ['provisional', 'true']
    ])
    expect(rows(view.container)).toHaveLength(1)
    expect(view.container.querySelector('.structure-count')?.textContent).toBe('1/1')
    view.unmount()
  })

  it('reports a chip press with its group and value instead of filtering on its own', () => {
    const onToggleFilter = vi.fn()
    const view = renderPanel({ onToggleFilter })
    const target = [...view.container.querySelectorAll('button.structure-chip')]
      .find(chip => chip.textContent === 'provisional') as HTMLButtonElement
    target.click()
    expect(onToggleFilter).toHaveBeenCalledWith({ group: 'confirmations', value: 'provisional' })
    view.unmount()
  })

  it('shows only the rows the filter keeps and counts them against the total', () => {
    const view = renderPanel({
      events: [
        event({ id: 'a', direction: 'bullish' }),
        event({ id: 'b', direction: 'bearish', timestamp: new Date(2026, 11, 1, 11, 0).getTime() })
      ],
      filter: { ...createStructureEventFilter(), directions: ['bearish'] }
    })
    expect(rows(view.container)).toHaveLength(1)
    expect(rows(view.container)[0].cells[1]).toBe('bearish')
    expect(view.container.querySelector('.structure-count')?.textContent).toBe('1/2')
    view.unmount()
  })

  it('explains an empty result instead of rendering a bare table', () => {
    const view = renderPanel({ filter: { ...createStructureEventFilter(), kinds: [] } })
    expect(rows(view.container)).toHaveLength(0)
    expect(view.container.querySelector('.structure-empty')?.textContent).toBe('No events match the filters')
    expect(view.container.querySelector('.structure-count')?.textContent).toBe('0/1')
    view.unmount()
  })

  it('marks exactly the selected row and reports the event it clicked', () => {
    const onSelect = vi.fn()
    const view = renderPanel({ events: [event({ id: 'a' }), event({ id: 'b', timestamp: 1 })], selectedId: 'b', onSelect })
    const list = rows(view.container)
    expect(list.map(row => row.selected)).toEqual(['false', 'true'])
    expect([...view.container.querySelectorAll('button.structure-row-button')].map(row => row.getAttribute('aria-current'))).toEqual([null, 'true'])
    ;(view.container.querySelectorAll('button.structure-row-button')[0] as HTMLButtonElement).click()
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect.mock.calls[0][0]).toMatchObject({ id: 'a' })
    view.unmount()
  })

  it('keeps the row a real button whose name is the whole row text', () => {
    const view = renderPanel()
    const row = view.container.querySelector('button.structure-row-button') as HTMLButtonElement
    expect(row.type).toBe('button')
    expect(row.getAttribute('title')).toBe('BoS \u25B2 bullish confirmed 200.00 12-01 10:30')
    expect(row.textContent).toBe('BoS \u25B2bullishconfirmed200.0012-01 10:30')
    view.unmount()
  })

  it('collapses to a header that keeps the count and reports the toggle', () => {
    for (const layout of ['side-strip', 'bottom-strip'] as const) {
      const onToggleCollapse = vi.fn()
      const view = renderPanel({ layout, onToggleCollapse })
      expect(rows(view.container)).toHaveLength(0)
      expect(view.container.querySelector('.structure-filters')).toBeNull()
      expect(view.container.querySelector('.structure-count')?.textContent).toBe('1/1')
      const toggle = view.container.querySelector('button.structure-toggle') as HTMLButtonElement
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      toggle.click()
      expect(onToggleCollapse).toHaveBeenCalledTimes(1)
      view.unmount()
    }
  })

  it('marks the expanded header as expanded', () => {
    const view = renderPanel()
    const toggle = view.container.querySelector('button.structure-toggle') as HTMLButtonElement
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.getAttribute('aria-label')).toBe('Collapse structure events')
    view.unmount()
  })

  it('localises the panel text while leaving the enum words as the API spells them', () => {
    const view = renderPanel({ locale: 'zh-CN', events: [event({ id: 'a' }), event({ id: 'b', kind: 'choch', direction: 'bearish', timestamp: new Date(2026, 11, 1, 11, 0).getTime() })] })
    const heads = [...view.container.querySelectorAll('.structure-head .structure-cell')].map(cell => cell.textContent)
    expect(heads).toEqual(['事件', '方向', '状态', '价位', '时间'])
    expect(view.container.querySelector('.structure-title-text')?.textContent).toBe('结构事件')
    expect(chips(view.container).map(chip => chip.text)).toEqual(['BoS', 'ChoCH', 'bullish', 'bearish', 'confirmed', 'provisional'])
    expect(rows(view.container)[0].cells.slice(1, 3)).toEqual(['bearish', 'confirmed'])
    view.unmount()
  })

  it('prints the level with the symbol precision it was given', () => {
    const view = renderPanel({ events: [event({ level: 1.23456 })], pricePrecision: 4 })
    expect(rows(view.container)[0].cells[3]).toBe('1.2346')
    view.unmount()
  })
})
