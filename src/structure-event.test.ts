import { describe, expect, it } from 'vitest'

import {
  createStructureEventOverlayStyles, createStructureEvents, getStructureEventColor, getStructureEventLabel,
  readStructureEvent, STRUCTURE_EVENT_BEARISH_COLOR, STRUCTURE_EVENT_BULLISH_COLOR, type StructureEvent
} from './structure-event'

const event = (overrides: Partial<StructureEvent> = {}): StructureEvent => ({
  id: 'e1',
  kind: 'bos',
  direction: 'bullish',
  pivotTimestamp: 1_000,
  timestamp: 2_000,
  level: 100.5,
  confirmed: true,
  ...overrides
})

const events = (value: unknown): StructureEvent[] => {
  const compiled = createStructureEvents(value)
  if (!compiled.ok) throw new Error(`unexpected rejection at ${compiled.error.index}: ${compiled.error.message}`)
  return compiled.events
}

const rejection = (value: unknown): { index: number, message: string } => {
  const compiled = createStructureEvents(value)
  if (compiled.ok) throw new Error('expected the list to be rejected')
  return compiled.error
}

describe('createStructureEvents', () => {
  it('normalizes a valid list with only the declared fields', () => {
    const compiled = events([event()])
    expect(compiled).toEqual([event()])
    expect(Object.keys(compiled[0])).toEqual(['id', 'kind', 'direction', 'pivotTimestamp', 'timestamp', 'level', 'confirmed'])
  })

  it('rejects unknown visual or algorithm fields instead of silently dropping them', () => {
    expect(rejection([{ ...event(), styles: { line: { color: 'red' } } }])).toEqual({ index: 0, message: 'event contains an unknown field' })
    expect(rejection([{ ...event(), extra: 'smuggled' }])).toEqual({ index: 0, message: 'event contains an unknown field' })
  })

  it('round-trips through JSON unchanged', () => {
    const list = events([event(), event({ id: 'e2', kind: 'choch', direction: 'bearish', confirmed: false })])
    const parsed = events(JSON.parse(JSON.stringify(list)))
    expect(parsed).toEqual(list)
    expect(JSON.parse(JSON.stringify(list))).toEqual(list)
  })

  it('rejects a non-array at list level', () => {
    expect(rejection(null).index).toBe(-1)
    expect(rejection({}).index).toBe(-1)
    expect(rejection('events').index).toBe(-1)
    expect(rejection(undefined).index).toBe(-1)
  })

  it('rejects an item that is not an object', () => {
    expect(rejection([null])).toMatchObject({ index: 0 })
    expect(rejection([event(), 'bos'])).toMatchObject({ index: 1 })
  })

  it('rejects a missing, empty, over-long or duplicate id', () => {
    expect(rejection([event({ id: '' })])).toMatchObject({ index: 0 })
    expect(rejection([{ ...event(), id: undefined }])).toMatchObject({ index: 0 })
    expect(rejection([event({ id: 'x'.repeat(129) })])).toMatchObject({ index: 0 })
    expect(events([event({ id: 'x'.repeat(128) })])).toHaveLength(1)
    expect(rejection([event(), event({ timestamp: 3_000 })])).toMatchObject({ index: 1 })
  })

  it('rejects unknown kinds and directions', () => {
    expect(rejection([event({ kind: 'mss' as never })])).toMatchObject({ index: 0 })
    expect(rejection([event({ direction: 'sideways' as never })])).toMatchObject({ index: 0 })
    expect(rejection([{ ...event(), kind: undefined }])).toMatchObject({ index: 0 })
  })

  it('rejects non-finite timestamps and levels', () => {
    expect(rejection([event({ pivotTimestamp: NaN })])).toMatchObject({ index: 0 })
    expect(rejection([event({ timestamp: Infinity })])).toMatchObject({ index: 0 })
    expect(rejection([event({ level: NaN })])).toMatchObject({ index: 0 })
    expect(rejection([{ ...event(), level: '100' as never }])).toMatchObject({ index: 0 })
    expect(rejection([{ ...event(), pivotTimestamp: undefined }])).toMatchObject({ index: 0 })
  })

  it('requires the pivot to not come after the break', () => {
    expect(rejection([event({ pivotTimestamp: 2_001 })])).toMatchObject({ index: 0, message: 'pivotTimestamp must not be after timestamp' })
    expect(events([event({ pivotTimestamp: 2_000 })])).toHaveLength(1)
  })

  it('requires an explicit boolean confirmation', () => {
    expect(rejection([{ ...event(), confirmed: undefined }])).toMatchObject({ index: 0 })
    expect(rejection([event({ confirmed: 'true' as never })])).toMatchObject({ index: 0 })
    expect(rejection([event({ confirmed: 1 as never })])).toMatchObject({ index: 0 })
    expect(events([event({ confirmed: false })])[0].confirmed).toBe(false)
  })

  it('rejects the whole list instead of keeping the valid prefix', () => {
    const compiled = createStructureEvents([event(), event({ id: 'e2', level: NaN }), event({ id: 'e3' })])
    expect(compiled.ok).toBe(false)
    if (!compiled.ok) {
      expect(compiled.error.index).toBe(1)
      expect(compiled.error.message).toBe('level must be a finite number')
    }
  })

  it('accepts an empty list', () => {
    expect(events([])).toEqual([])
  })
})

describe('structure event projection', () => {
  it('derives a fixed label from kind, direction and confirmation', () => {
    expect(getStructureEventLabel(event())).toBe('BoS \u25B2')
    expect(getStructureEventLabel(event({ kind: 'choch' }))).toBe('ChoCH \u25B2')
    expect(getStructureEventLabel(event({ direction: 'bearish', confirmed: false }))).toBe('BoS \u25BC?')
    expect(getStructureEventLabel(event({ kind: 'choch', direction: 'bearish' }))).toBe('ChoCH \u25BC')
  })

  it('uses fixed bullish and bearish colours', () => {
    expect(getStructureEventColor(event())).toBe(STRUCTURE_EVENT_BULLISH_COLOR)
    expect(getStructureEventColor(event({ direction: 'bearish' }))).toBe(STRUCTURE_EVENT_BEARISH_COLOR)
    expect(STRUCTURE_EVENT_BULLISH_COLOR).not.toBe(STRUCTURE_EVENT_BEARISH_COLOR)
  })

  it('draws confirmed breaks solid and provisional ones dashed', () => {
    const solid = createStructureEventOverlayStyles(event())!
    const dashed = createStructureEventOverlayStyles(event({ confirmed: false }))!
    expect(solid.line).toMatchObject({ style: 'solid', color: STRUCTURE_EVENT_BULLISH_COLOR })
    expect(dashed.line).toMatchObject({ style: 'dashed', color: STRUCTURE_EVENT_BULLISH_COLOR })
    expect(dashed.line!.dashedValue).toEqual([4, 4])
  })

  it('keeps the tag readable on the fixed background', () => {
    const styles = createStructureEventOverlayStyles(event({ direction: 'bearish' }))!
    expect(styles.text).toMatchObject({ color: '#FFFFFF', backgroundColor: STRUCTURE_EVENT_BEARISH_COLOR })
    expect(styles.line!.color).toBe(styles.text!.backgroundColor)
  })

  it('highlights without changing the fixed colour', () => {
    const normal = createStructureEventOverlayStyles(event())!
    const highlighted = createStructureEventOverlayStyles(event(), 'highlight')!
    expect(highlighted.line).toMatchObject({ color: STRUCTURE_EVENT_BULLISH_COLOR, size: 2 })
    expect(highlighted.text).toMatchObject({ backgroundColor: STRUCTURE_EVENT_BULLISH_COLOR, size: 11 })
    expect(highlighted.line!.style).toBe(normal.line!.style)
  })

  it('dims to a translucent version of the same hue and keeps the line type', () => {
    const dimmed = createStructureEventOverlayStyles(event({ confirmed: false, direction: 'bearish' }), 'dim')!
    expect(dimmed.line!.color).toBe('rgba(242, 54, 69, 0.32)')
    expect(dimmed.line!.style).toBe('dashed')
    expect(dimmed.text!.backgroundColor).toBe('rgba(242, 54, 69, 0.32)')
    expect(dimmed.text!.color).toBe('rgba(255, 255, 255, 0.62)')
  })

  it('names the same style keys in every state, so restoring overwrites all of them', () => {
    const states = ['normal', 'highlight', 'dim'] as const
    const shapes = states.map(state => {
      const styles = createStructureEventOverlayStyles(event(), state)!
      return { line: Object.keys(styles.line!).sort(), text: Object.keys(styles.text!).sort() }
    })
    expect(shapes[1]).toEqual(shapes[0])
    expect(shapes[2]).toEqual(shapes[0])
  })

  it('reads an immutable snapshot back from overlay extendData', () => {
    const source = event()
    const read = readStructureEvent({ label: getStructureEventLabel(source), event: { ...source } })
    expect(read).toEqual(source)
    expect(read).not.toBe(source)
  })

  it('returns null for missing or partial payloads', () => {
    expect(readStructureEvent(null)).toBeNull()
    expect(readStructureEvent({})).toBeNull()
    expect(readStructureEvent({ event: { id: 'e1' } })).toBeNull()
    expect(readStructureEvent({ event: { ...event(), confirmed: undefined } })).toBeNull()
  })
})
