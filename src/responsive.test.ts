import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const readLess = (relative: string): string => readFileSync(resolve(__dirname, relative), 'utf-8')

describe('narrow-viewport responsive rules', () => {
  const periodBar = readLess('../src/widget/period-bar/index.less')
  const indexLess = readLess('../src/index.less')
  const drawingBar = readLess('../src/widget/drawing-bar/index.less')
  const modal = readLess('../src/component/modal/index.less')

  it('uses a single explicit breakpoint', () => {
    const all = `${periodBar}${indexLess}${drawingBar}`
    const breakpoints = all.match(/@media\s*\([^)]*\)/g) ?? []
    expect(breakpoints).toEqual(['@media (max-width: 640px)'])
  })

  it('keeps the period bar on one row and reachable by horizontal scroll', () => {
    expect(periodBar).toContain('overflow-x: auto')
    expect(periodBar).toContain('overflow-y: hidden')
    expect(periodBar).toContain('flex-shrink: 0')
    expect(periodBar).toContain('min-width: 32px')
    expect(periodBar).toContain('min-height: 32px')
    expect(periodBar).toContain('-webkit-overflow-scrolling: touch')
    expect(periodBar).toMatch(/>\s*\*\s*\{\s*flex-shrink:\s*0;/)
    expect(periodBar).toContain('flex: 0 0 @drawing-bar-width')
  })

  it('does not introduce a new design token in the added breakpoint', () => {
    const block = periodBar.slice(periodBar.indexOf('@media (max-width: 640px)'))
    expect(block).not.toMatch(/--klinecharts-pro-[a-z-]+/)
    expect(block).toContain('@drawing-bar-width')
  })

  it('leaves drawing bar expand/collapse semantics intact', () => {
    expect(drawingBar).not.toMatch(/@media/)
    expect(drawingBar).toContain('.icon-arrow')
    expect(drawingBar).toContain('.drawing-option-button')
  })

  it('keeps a fixed-width modal inside a narrow viewport', () => {
    expect(modal).toContain('max-width: calc(100% - 24px)')
    expect(modal).toContain('max-height: calc(100% - 24px)')
    expect(modal).toContain('overflow: auto')
  })
})
