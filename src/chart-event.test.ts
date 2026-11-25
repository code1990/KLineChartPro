import { describe, expect, it } from 'vitest'

import { createChartEvents } from './chart-event'

describe('chart events', () => {
  it('keeps only complete events with stable unique ids', () => {
    expect(createChartEvents([{ id: 'news-1', timestamp: 1, type: 'news', title: 'News' }, { id: 'news-1', timestamp: 2, type: 'news', title: 'Duplicate' }, { id: 'bad', timestamp: NaN, type: 'news', title: 'Bad' }])).toEqual([{ id: 'news-1', timestamp: 1, type: 'news', title: 'News' }])
  })
})
