/**
 * v1.10 MTF scanner sidebar.
 *
 * Read-only by construction: it renders the rows the host already finished
 * scanning and reports a click. It never switches symbol or period, never asks
 * for a timeframe, never jumps to unloaded data and never starts a scan, so
 * there is no data source, no timer and nothing to retry here. `status` is the
 * host's own freshness verdict — the panel prints the word and does not turn a
 * row into `stale` from its local clock.
 *
 * Every row is a native `button`, so Enter and Space work without a key
 * handler, and the visible text is the accessible name (symbol, timeframe,
 * trend, status, time). It is not a second legend: nothing here duplicates the
 * Core legend or the Pine-like script panel.
 */

import { Component, For, Show } from 'solid-js'

import i18n from '../../i18n'
import { formatMtfScanTime, type MtfScanResult } from '../../mtf-scan'

export type MtfScannerLayout = 'side' | 'bottom' | 'strip'

export interface MtfScannerProps {
  locale: string
  results: MtfScanResult[]
  layout: MtfScannerLayout
  onToggleCollapse: () => void
  onSelect: (result: MtfScanResult) => void
}

const MtfScanner: Component<MtfScannerProps> = props => {
  const collapsed = (): boolean => props.layout === 'strip'
  const label = (key: string): string => i18n(key, props.locale)

  return (
    <Show when={props.results.length > 0}>
      <section
        class="klinecharts-pro-mtf-scanner"
        data-layout={props.layout}
        aria-label={label('mtf_scanner')}>
        <div class="scanner-header">
          <span class="scanner-title">
            <span class="scanner-title-text">{label('mtf_scanner')}</span>
            <span class="scanner-count">{props.results.length}</span>
          </span>
          <button
            type="button"
            class="scanner-toggle"
            aria-expanded={collapsed() ? 'false' : 'true'}
            aria-label={collapsed() ? label('mtf_expand') : label('mtf_collapse')}
            onClick={() => { props.onToggleCollapse() }}>
            <span class="scanner-toggle-icon">{collapsed() ? '\u25B8' : '\u25BE'}</span>
          </button>
        </div>
        <Show when={!collapsed()}>
          <div class="scanner-body">
            <div class="scanner-cell-row scanner-head" aria-hidden="true">
              <span class="scanner-cell symbol">{label('mtf_symbol')}</span>
              <span class="scanner-cell timeframe">{label('mtf_timeframe')}</span>
              <span class="scanner-cell trend">{label('mtf_trend')}</span>
              <span class="scanner-cell status">{label('mtf_status')}</span>
              <span class="scanner-cell updated">{label('mtf_updated')}</span>
            </div>
            <ul class="scanner-rows">
              <For each={props.results}>{result => (
                <li class="scanner-row">
                  <button
                    type="button"
                    class="scanner-cell-row scanner-row-button"
                    data-trend={result.trend}
                    data-status={result.status}
                    title={`${result.symbol} ${result.timeframe} ${result.trend} ${result.status} ${formatMtfScanTime(result.updatedAt)}`}
                    onClick={() => { props.onSelect({ ...result }) }}>
                    <span class="scanner-cell symbol">{result.symbol}</span>
                    <span class="scanner-cell timeframe">{result.timeframe}</span>
                    <span class="scanner-cell trend">{result.trend}</span>
                    <span class="scanner-cell status">{result.status}</span>
                    <span class="scanner-cell updated">{formatMtfScanTime(result.updatedAt)}</span>
                  </button>
                </li>
              )}</For>
            </ul>
          </div>
        </Show>
      </section>
    </Show>
  )
}

export default MtfScanner
