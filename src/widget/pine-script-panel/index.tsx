/**
 * P6: a read-only run report for host-declared Pine v6 scripts.
 *
 * This panel is deliberately dumb. It reads the two public, serializable
 * snapshots the runtime already exposes — the declarations (order and `id`) and
 * the statuses (`loading` / `ready` / `error` plus an optional code, message and
 * position) — and renders them. It never touches a worker, the runtime entries,
 * the Core store or the Canvas, and it never re-implements the legend: script
 * names, colours and visibility stay where they already are, in the Core legend.
 *
 * The status API is a polling contract, so the panel polls a short interval only
 * while declarations exist, reads the whole list on every tick and stops on
 * cleanup. A row therefore lags a state change by at most one interval; that
 * delay is the documented trade-off of not growing a public event API for a
 * piece of UI feedback.
 */

import { Component, For, Show, createEffect, createSignal, onCleanup } from 'solid-js'

import type { PineScriptDeclaration } from '../../script/declaration'
import type { PineScriptStatus } from '../../script/runtime'

/** How often the panel re-reads the public status list while scripts exist. */
export const PINE_SCRIPT_STATUS_POLL_MS = 250

export interface PineScriptPanelProps {
  /** Declaration snapshot; a new array means the script list was replaced. */
  scripts: PineScriptDeclaration[]
  /** Public `getPineScriptStatuses()` reader. */
  getStatuses: () => PineScriptStatus[]
}

const STATE_LABEL: Record<PineScriptStatus['state'], string> = {
  loading: 'loading',
  ready: 'ready',
  error: 'error'
}

const PineScriptPanel: Component<PineScriptPanelProps> = props => {
  const [statuses, setStatuses] = createSignal<PineScriptStatus[]>([])
  let timer: ReturnType<typeof setInterval> | null = null

  const read = (): void => { setStatuses(props.getStatuses()) }
  const stop = (): void => {
    if (timer !== null) clearInterval(timer)
    timer = null
  }

  // Re-arm on every replacement: a different list may come from another chart
  // state (workspace import, destroy/rebuild) or from the same host editing one
  // script, which rebuilds every script anyway.
  createEffect(() => {
    const count = props.scripts.length
    stop()
    if (count === 0) {
      setStatuses([])
      return
    }
    read()
    timer = setInterval(read, PINE_SCRIPT_STATUS_POLL_MS)
  })

  onCleanup(stop)

  const position = (status: PineScriptStatus): string => {
    if (status.line === undefined) return ''
    return status.column === undefined ? `${status.line}` : `${status.line}:${status.column}`
  }

  return (
    <Show when={statuses().length > 0}>
      <div class="klinecharts-pro-pine-script-panel">
        <For each={statuses()}>{status => (
          <div class="klinecharts-pro-pine-script-row" data-state={status.state}>
            <span class="klinecharts-pro-pine-script-id">{status.id}</span>
            <span class="klinecharts-pro-pine-script-state">{STATE_LABEL[status.state]}</span>
            <Show when={status.code !== undefined}>
              <span class="klinecharts-pro-pine-script-code" title={status.message ?? ''}>{status.code}</span>
            </Show>
            <Show when={position(status) !== ''}>
              <span class="klinecharts-pro-pine-script-position">{position(status)}</span>
            </Show>
          </div>
        )}</For>
      </div>
    </Show>
  )
}

export default PineScriptPanel
