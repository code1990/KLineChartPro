import { fireEvent, render, screen } from '@solidjs/testing-library'
import type { Styles } from 'klinecharts'
import { describe, expect, it, vi } from 'vitest'

import SettingModal from './setting-modal'
import { getOptions } from './setting-modal/data'

const mainAxis = { paneId: 'candle_pane', axisId: 'candle_pane_y_axis', mode: 'indexed' as const, inverted: false, locked: false }

describe('indexed price scale setting', () => {
  it('offers a localized Indexed option in the y-axis type select', () => {
    const en = getOptions('en-US').find(option => option.key === 'yAxis.type')!
    const zh = getOptions('zh-CN').find(option => option.key === 'yAxis.type')!
    expect(en.dataSource).toContainEqual({ key: 'indexed', text: 'Indexed to 100' })
    expect(zh.dataSource).toContainEqual({ key: 'indexed', text: '归一百值轴' })
    expect(en.dataSource?.map(item => (item as { key: string }).key)).toEqual(['normal', 'percentage', 'logarithm', 'indexed'])
  })

  it('keeps the select in sync when core rejects a mode change', () => {
    const onPriceScaleChange = vi.fn(() => false)
    render(() => (
      <SettingModal
        locale="en-US"
        currentStyles={{} as Styles}
        priceScales={[mainAxis]}
        onClose={() => {}}
        onChange={() => {}}
        onPriceScaleChange={onPriceScaleChange}
        onRestoreDefault={() => {}}/>
    ))
    const select = screen.getAllByText('Indexed to 100')[0].closest('.klinecharts-pro-select')!
    fireEvent.click(select)
    fireEvent.click(screen.getByRole('option', { name: 'Normal' }))
    expect(onPriceScaleChange).toHaveBeenCalledWith(mainAxis, { mode: 'normal' })
    expect(select.querySelector('.value')?.textContent).toBe('Indexed to 100')
  })
})
