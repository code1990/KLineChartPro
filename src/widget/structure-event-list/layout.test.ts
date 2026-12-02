import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const less = readFileSync(resolve(__dirname, 'index.less'), 'utf-8')
const base = readFileSync(resolve(__dirname, '../../index.less'), 'utf-8')

/**
 * The list and the scanner both take space from the chart. Each one declares
 * only its own axis here; the subtraction lives in `src/index.less`, so the two
 * add up instead of the later rule overwriting the earlier width.
 */
describe('structure event list layout contract', () => {
  const block = (selector: string): string => {
    const start = less.indexOf(selector)
    expect(start).toBeGreaterThan(-1)
    return less.slice(start, less.indexOf('\n}\n', start))
  }

  it('declares a column width on a wide container and a block height when narrow', () => {
    expect(block('.klinecharts-pro-content[data-structure-list="side"] {'))
      .toContain('--pro-panel-list-width: @structure-list-width')
    expect(block('.klinecharts-pro-content[data-structure-list="bottom"] {'))
      .toContain('--pro-panel-list-height: @structure-list-bottom-height')
  })

  it('collapses along the axis it already occupies', () => {
    expect(block('.klinecharts-pro-content[data-structure-list="side-strip"] {'))
      .toContain('--pro-panel-list-width: @structure-list-strip-size')
    expect(block('.klinecharts-pro-content[data-structure-list="bottom-strip"] {'))
      .toContain('--pro-panel-list-height: @structure-list-strip-size')
  })

  it('anchors its own box between the drawing bar and whatever the scanner took', () => {
    const panel = less.slice(less.indexOf('.klinecharts-pro-structure-event-list {'))
    expect(panel).toContain('left: var(--pro-drawing-width)')
    expect(panel).toContain('width: var(--pro-panel-list-width)')
    expect(panel).toContain('right: var(--pro-panel-scan-width)')
    expect(panel).toContain('bottom: var(--pro-panel-scan-height)')
    expect(panel).toContain('height: var(--pro-panel-list-height)')
  })

  it('leaves the single reservation rule to the shared content variables', () => {
    // The chart is sized once, by every panel's variable at the same time.
    expect(base).toContain('--pro-panel-list-width: 0px')
    expect(base).toContain('--pro-panel-scan-width: 0px')
    expect(base).toContain('width: calc(100% - var(--pro-drawing-width) - var(--pro-panel-list-width) - var(--pro-panel-scan-width))')
    expect(base).toContain('height: calc(100% - var(--pro-panel-list-height) - var(--pro-panel-scan-height))')
    expect(base).toContain('margin-left: var(--pro-panel-list-width)')
    expect(base).toContain('--pro-drawing-width: 0px')
    expect(less).not.toContain('.klinecharts-pro-widget')
  })

  it('does not add a second breakpoint to the project', () => {
    expect(less).not.toMatch(/@media/)
  })
})
