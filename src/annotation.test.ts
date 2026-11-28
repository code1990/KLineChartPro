import { describe, expect, it } from 'vitest'

import { DEFAULT_ANNOTATION_GROUP } from 'klinecharts'

import type { ChartAnnotationOption, ChartOption } from './types'
import { filterManagedWorkspaceOverlays, getManagedAnnotationGroups, isValidWorkspaceAnnotation, type WorkspaceOverlay } from './workspace'

const overlay = (groupId: string, name: string): WorkspaceOverlay => ({
  name, groupId, paneId: 'candle_pane', points: [{ timestamp: 1600000000000, value: 100 }],
  visible: true, lock: false, mode: 'normal', styles: null, extendData: undefined
})

describe('annotation option mirror', () => {
  it('keeps the annotation option a serializable subset of the core contract', () => {
    const annotation: ChartAnnotationOption = {
      show: true,
      group: 'levels',
      data: [
        { type: 'priceLine', points: [{ timestamp: 1600000000000, value: 100 }] },
        { type: 'horizontalSegment', points: [{ dataIndex: 0, value: 90 }, { dataIndex: 10, value: 90 }] },
        { type: 'simpleTag', points: [{ dataIndex: 5, value: 95 }], text: '支撑', visible: false }
      ]
    }
    const option: ChartOption = { annotation }
    const roundTrip = JSON.parse(JSON.stringify(option)) as ChartOption
    expect(roundTrip.annotation).toEqual(annotation)
    expect(Object.keys(roundTrip.annotation?.data?.[0] ?? {})).toEqual(['type', 'points'])
  })

  it('does not expose styles, lock, zLevel or statistic marker fields', () => {
    const annotation: ChartAnnotationOption = {
      data: [{ type: 'simpleAnnotation', points: [{ dataIndex: 0, value: 1 }], text: 'note' }]
    }
    const item = annotation.data?.[0] as unknown as Record<string, unknown>
    expect(Object.keys(item).sort()).toEqual(['points', 'text', 'type'])
    expect('styles' in item).toBe(false)
    expect('zLevel' in item).toBe(false)
    expect('coord' in item).toBe(false)
  })
})

describe('annotation workspace de-duplication', () => {
  it('derives the managed group from option.annotation including the default', () => {
    expect(getManagedAnnotationGroups(undefined)).toEqual([])
    expect(getManagedAnnotationGroups({})).toEqual([])
    expect(getManagedAnnotationGroups({ annotation: { data: [] } })).toEqual([DEFAULT_ANNOTATION_GROUP])
    expect(getManagedAnnotationGroups({ annotation: { group: 'levels', data: [] } })).toEqual(['levels'])
  })

  it('rejects an invalid workspace annotation before import mutates the chart', () => {
    expect(isValidWorkspaceAnnotation({ annotation: { data: [{ type: 'average', points: [] }] } as never })).toBe(false)
    expect(isValidWorkspaceAnnotation({ annotation: { data: [] } })).toBe(true)
  })

  it('removes managed overlays so option.annotation is the only source', () => {
    const overlays = [
      overlay('levels', 'priceLine'),
      overlay('manual-group', 'segment'),
      overlay(DEFAULT_ANNOTATION_GROUP, 'simpleTag')
    ]
    const kept = filterManagedWorkspaceOverlays(overlays, ['levels'])
    expect(kept.map(item => item.groupId)).toEqual(['manual-group', DEFAULT_ANNOTATION_GROUP])
  })

  it('keeps all overlays when there is no managed annotation group', () => {
    const overlays = [overlay('manual-group', 'segment')]
    expect(filterManagedWorkspaceOverlays(overlays, [])).toBe(overlays)
  })

  it('survives a repeated workspace round-trip without duplicating managed annotations', () => {
    const option: ChartOption = { annotation: { group: 'levels', data: [{ type: 'priceLine', points: [{ dataIndex: 0, value: 100 }] }] } }
    const groups = getManagedAnnotationGroups(option)
    const exported = filterManagedWorkspaceOverlays([overlay('levels', 'priceLine'), overlay('manual-group', 'segment')], groups)
    const reExported = filterManagedWorkspaceOverlays(exported, groups)
    expect(exported).toEqual(reExported)
    expect(exported.filter(item => item.groupId === 'levels')).toHaveLength(0)
  })
})
