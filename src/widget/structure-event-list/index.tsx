/**
 * v1.11 Structure event list.
 *
 * Read-only projection of the facts F2 already received: it sorts them newest
 * first, filters them with three multi-select groups and reports a click. It
 * never recomputes a break, never edits or removes a fact, and never asks the
 * chart for anything beyond the public `goToDate` the caller provides. Every
 * row is a native `button`, so Enter and Space work without a key handler and
 * the visible text is the accessible name.
 */

import { Component, For, Show } from 'solid-js'

import i18n from '../../i18n'
import { getStructureEventLabel, type StructureEvent, type StructureEventKind } from '../../structure-event'
import {
  formatStructureEventLevel, formatStructureEventTime, getStructureEventConfirmation, selectStructureEvents,
  STRUCTURE_EVENT_DIRECTIONS, STRUCTURE_EVENT_KINDS, type StructureEventConfirmation, type StructureEventFilter,
  type StructureEventFilterToggle, type StructureEventListLayout
} from '../../structure-event-list'

export interface StructureEventListProps {
  locale: string
  events: StructureEvent[]
  filter: StructureEventFilter
  selectedId: string | null
  layout: StructureEventListLayout
  /** Symbol precision used to print a level; the list does not own price formatting. */
  pricePrecision: number
  onToggleFilter: (toggle: StructureEventFilterToggle) => void
  onToggleCollapse: () => void
  onSelect: (event: StructureEvent) => void
}

const kindText = (kind: StructureEventKind): string => kind === 'bos' ? 'BoS' : 'ChoCH'

const StructureEventList: Component<StructureEventListProps> = props => {
  const collapsed = (): boolean => props.layout === 'side-strip' || props.layout === 'bottom-strip'
  const label = (key: string): string => i18n(key, props.locale)
  const rows = (): StructureEvent[] => selectStructureEvents(props.events, props.filter)

  return (
    <Show when={props.events.length > 0}>
      <section
        class="klinecharts-pro-structure-event-list"
        data-layout={props.layout}
        aria-label={label('structure_events')}>
        <div class="structure-header">
          <span class="structure-title">
            <span class="structure-title-text">{label('structure_events')}</span>
            <span class="structure-count">{rows().length}/{props.events.length}</span>
          </span>
          <button
            type="button"
            class="structure-toggle"
            aria-expanded={collapsed() ? 'false' : 'true'}
            aria-label={collapsed() ? label('structure_expand') : label('structure_collapse')}
            onClick={() => { props.onToggleCollapse() }}>
            <span class="structure-toggle-icon">{collapsed() ? '\u25B8' : '\u25BE'}</span>
          </button>
        </div>
        <Show when={!collapsed()}>
          <div class="structure-filters">
            <div class="structure-filter" role="group" aria-label={label('structure_kind')}>
              <span class="structure-filter-label">{label('structure_kind')}</span>
              <For each={STRUCTURE_EVENT_KINDS}>{kind => (
                <button
                  type="button"
                  class="structure-chip"
                  data-kind={kind}
                  aria-pressed={props.filter.kinds.includes(kind) ? 'true' : 'false'}
                  onClick={() => { props.onToggleFilter({ group: 'kinds', value: kind }) }}>
                  {kindText(kind)}
                </button>
              )}</For>
            </div>
            <div class="structure-filter" role="group" aria-label={label('structure_direction')}>
              <span class="structure-filter-label">{label('structure_direction')}</span>
              <For each={STRUCTURE_EVENT_DIRECTIONS}>{direction => (
                <button
                  type="button"
                  class="structure-chip"
                  data-direction={direction}
                  aria-pressed={props.filter.directions.includes(direction) ? 'true' : 'false'}
                  onClick={() => { props.onToggleFilter({ group: 'directions', value: direction }) }}>
                  {direction}
                </button>
              )}</For>
            </div>
            <div class="structure-filter" role="group" aria-label={label('structure_state')}>
              <span class="structure-filter-label">{label('structure_state')}</span>
              <For each={['confirmed', 'provisional'] as StructureEventConfirmation[]}>{confirmation => (
                <button
                  type="button"
                  class="structure-chip"
                  data-confirmation={confirmation}
                  aria-pressed={props.filter.confirmations.includes(confirmation) ? 'true' : 'false'}
                  onClick={() => { props.onToggleFilter({ group: 'confirmations', value: confirmation }) }}>
                  {confirmation}
                </button>
              )}</For>
            </div>
          </div>
          <div class="structure-body">
            <div class="structure-cell-row structure-head" aria-hidden="true">
              <span class="structure-cell label">{label('structure_event')}</span>
              <span class="structure-cell direction">{label('structure_direction')}</span>
              <span class="structure-cell state">{label('structure_state')}</span>
              <span class="structure-cell level">{label('structure_level')}</span>
              <span class="structure-cell time">{label('structure_time')}</span>
            </div>
            <ul class="structure-rows">
              <For each={rows()}>{event => {
                const text = (): string => `${getStructureEventLabel(event)} ${event.direction} ${getStructureEventConfirmation(event)} ${formatStructureEventLevel(event.level, props.pricePrecision)} ${formatStructureEventTime(event.timestamp)}`
                return (
                  <li class="structure-row">
                    <button
                      type="button"
                      class="structure-cell-row structure-row-button"
                      data-direction={event.direction}
                      data-confirmation={getStructureEventConfirmation(event)}
                      data-selected={props.selectedId === event.id ? 'true' : 'false'}
                      aria-current={props.selectedId === event.id ? 'true' : undefined}
                      title={text()}
                      onClick={() => { props.onSelect(event) }}>
                      <span class="structure-cell label">{getStructureEventLabel(event)}</span>
                      <span class="structure-cell direction">{event.direction}</span>
                      <span class="structure-cell state">{getStructureEventConfirmation(event)}</span>
                      <span class="structure-cell level">{formatStructureEventLevel(event.level, props.pricePrecision)}</span>
                      <span class="structure-cell time">{formatStructureEventTime(event.timestamp)}</span>
                    </button>
                  </li>
                )
              }}</For>
            </ul>
            <Show when={rows().length === 0}>
              <p class="structure-empty">{label('structure_empty')}</p>
            </Show>
          </div>
        </Show>
      </section>
    </Show>
  )
}

export default StructureEventList
