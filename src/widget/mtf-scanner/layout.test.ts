import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const less = readFileSync(resolve(__dirname, 'index.less'), 'utf-8')

/**
 * The scanner never floats over the chart: it is placed in space the chart has
 * already given up. It now declares that space as a variable of its own axis and
 * `src/index.less` subtracts it, so the structure event list can reserve space
 * at the same time. These rules are the whole reason the price axis and the
 * candles stay visible, so they are asserted instead of trusted.
 */
describe('MTF scanner layout contract', () => {
  // Blocks nest, so a block ends at the first closing brace that starts a line.
  const block = (selector: string): string => {
    const start = less.indexOf(selector)
    expect(start).toBeGreaterThan(-1)
    return less.slice(start, less.indexOf('\n}\n', start))
  }

  it('reserves a right column by declaring its width, not by covering the chart', () => {
    expect(block('.klinecharts-pro-content[data-mtf-scanner="side"] {'))
      .toContain('--pro-panel-scan-width: @mtf-scanner-width')
  })

  it('reserves height when the scanner docks under the chart or collapses', () => {
    expect(block('.klinecharts-pro-content[data-mtf-scanner="bottom"] {'))
      .toContain('--pro-panel-scan-height: clamp(120px, @mtf-scanner-bottom-height, 320px)')
    expect(block('.klinecharts-pro-content[data-mtf-scanner="strip"] {'))
      .toContain('--pro-panel-scan-height: @mtf-scanner-strip-height')
  })

  it('anchors its own box on the variables it declares', () => {
    const panel = less.slice(less.indexOf('.klinecharts-pro-mtf-scanner {'))
    expect(panel).toContain('width: var(--pro-panel-scan-width)')
    expect(panel).toContain('height: var(--pro-panel-scan-height)')
    expect(panel).toContain('left: calc(var(--pro-drawing-width) + var(--pro-panel-list-width))')
    expect(panel).toContain('right: 0')
  })

  it('keeps the docked block scrolling its own rows', () => {
    expect(less).toContain('overflow-y: auto')
    expect(less).toContain('flex: 1 1 auto')
  })

  it('does not size the chart widget itself, and adds no breakpoint', () => {
    expect(less).not.toContain('.klinecharts-pro-widget')
    expect(less).not.toMatch(/@media/)
  })
})
