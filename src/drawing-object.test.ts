import { describe, expect, it } from 'vitest'

import { createDrawingObject, isDrawingObjectId } from './drawing-object'

describe('drawing objects', () => {
  it('exports only the fields needed by the object list', () => {
    expect(createDrawingObject({
      id: 'overlay_1', name: 'horizontalStraightLine', paneId: 'candle_pane', visible: true, lock: false
    } as never)).toEqual({
      id: 'overlay_1', name: 'horizontalStraightLine', paneId: 'candle_pane', visible: true, lock: false
    })
  })

  it('rejects an empty drawing object id', () => {
    expect(isDrawingObjectId('')).toBe(false)
    expect(isDrawingObjectId('overlay_1')).toBe(true)
  })
})
