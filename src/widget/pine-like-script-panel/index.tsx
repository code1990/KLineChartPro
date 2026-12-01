/**
 * F1: a read-only run report for host-declared Pine-like scripts.
 *
 * This panel is deliberately dumb. It reads the two public, serializable
 * snapshots the runtime already exposes — the declarations (order and `id`) and
 * the statuses (`loading` / `ready` / `error` plus an optional code and
 * position) — and renders them. It never touches the worker, the runtime
 * entries, the Core store or the Canvas, and it never re-implements the legend:
 * script names, colours and visibility stay where they already are, in the
 * Core legend.
 *
 * The status API is a polling contract (v1.8.3 has no subscription), so the
 * panel polls a short interval only while declarations exist, reads the whole
 * list on every tick and stops on cleanup. A row therefore lags a state change
 * by at most one interval; that delay is the documented trade-off of not
 * growing a public event API for a piece of UI feedback.
 */

import { Component, For, Show, createEffect, createSignal, onCleanup } from 'solid-js'

import type { PineLikeScriptDeclaration } from '../../script/declaration'
import type { PineLikeScriptStatus } from '../../script/runtime'

/** How often the panel re-reads the public status list while scripts exist. */
export const PINE_LIKE_STATUS_POLL_MS = 250

export interface PineLikeScriptPanelProps {
  /** Declaration snapshot; a new array means the script list was replaced. */
  scripts: PineLikeScriptDeclaration[]
  /** Public `getPineLikeScriptStatuses()` reader. */
  getStatuses: () => PineLikeScriptStatus[]
}

const PineLikeScriptPanel: Component<PineLikeScriptPanelProps> = props => {
  const [statuses, setStatuses] = createSignal<PineLikeScriptStatus[]>([])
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
    timer = setInterval(read, PINE_LIKE_STATUS_POLL_MS)
  })

  onCleanup(stop)

  /**
   * The panel must never attribute one script's error to another. A status list
   * that is briefly shorter than the declarations (mid replacement) still
   * renders one row per declaration, with a safe loading fallback.
   */
  const statusOf = (id: string, index: number): PineLikeScriptStatus => {
    const list = statuses()
    return list.find(status => status.id === id) ?? { id, state: 'loading' }
  }

  return (
    <Show when={props.scripts.length > 0}>
      <section class="klinecharts-pro-pine-like-script-panel" aria-label="Pine-like scripts">
        <ul class="script-list" aria-live="polite">
          <For each={props.scripts}>{(script, index) => {
            const status = () => statusOf(script.id, index())
            return (
              <li class="script-item" data-state={status().state}>
                <span class="script-id">{script.id}</span>
                <span class="script-state">{status().state}</span>
                <Show when={status().state === 'error'}>
                  <span class="script-detail">{status().code ?? 'E_UNKNOWN'}{
                    status().line === undefined ? '' : ` ${status().line}${status().column === undefined ? '' : `:${status().column}`}`
                  }</span>
                </Show>
              </li>
            )
          }}</For>
        </ul>
      </section>
    </Show>
  )
}

export default PineLikeScriptPanel
