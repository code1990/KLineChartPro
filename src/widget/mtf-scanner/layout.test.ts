import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const less = readFileSync(resolve(__dirname, 'index.less'), 'utf-8')

/**
 * The scanner never floats over the chart: it is placed in space the chart has
 * already given up. These rules are the whole reason the price axis and the
 * candles stay visible, so they are asserted instead of trusted.
 */
describe('MTF scanner layout contract', () => {
  // Blocks nest, so a block ends at the first closing brace that starts a line.
  const block = (selector: string): string => {
    const start = less.indexOf(selector)
    expect(start).toBeGreaterThan(-1)
    return less.slice(start, less.indexOf('\n}\n', start))
  }

  it('reserves a right column by shrinking the chart, not by covering it', () => {
    const side = block('.klinecharts-pro-content[data-mtf-scanner="side"] {')
    expect(side).toContain('width: calc(100% - @drawing-bar-width - @mtf-scanner-width)')
    expect(side).toContain('.klinecharts-pro-widget[data-drawing-bar-visible="false"]')
    expect(side).toContain('width: calc(100% - @mtf-scanner-width)')
  })

  it('reserves height when the scanner docks under the chart or collapses', () => {
    expect(block('.klinecharts-pro-content[data-mtf-scanner="bottom"] {'))
      .toContain('height: calc(100% - clamp(120px, @mtf-scanner-bottom-height, 320px))')
    expect(block('.klinecharts-pro-content[data-mtf-scanner="strip"] {'))
      .toContain('height: calc(100% - @mtf-scanner-strip-height)')
  })

  it('keeps the docked block beside the drawing bar and scrolls its own rows', () => {
    expect(less).toContain('left: @drawing-bar-width')
    expect(less).toContain('overflow-y: auto')
    expect(less).toContain('flex: 1 1 auto')
  })

  it('does not add a second breakpoint to the project', () => {
    expect(less).not.toMatch(/@media/)
  })
})
