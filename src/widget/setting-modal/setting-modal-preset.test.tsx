import { fireEvent, render } from '@solidjs/testing-library'
import { describe, expect, it, vi } from 'vitest'
import type { Styles } from 'klinecharts'

import SettingModal from '.'
import type { ChartType } from '../../chart-type'
import type { AxisPriceScale } from '../../price-scale'

const candleStyles = (type: string, compareRule: string): Styles => ({ candle: { type, bar: { compareRule } } } as unknown as Styles)

const axis: AxisPriceScale = { paneId: 'candle_pane', axisId: 'candle_pane_y_axis', mode: 'normal', inverted: false, locked: false }

const setup = (styles: Styles, chartType?: ChartType) => {
  const onChange = vi.fn()
  render(() => (
    <SettingModal
      locale="en-US"
      chartType={chartType}
      currentStyles={styles}
      priceScales={[axis]}
      onClose={() => {}}
      onChange={onChange}
      onPriceScaleChange={() => true}
      onRestoreDefault={() => {}}
    />
  ))
  const select = (): HTMLElement => {
    const label = [...document.querySelectorAll('.klinecharts-pro-setting-modal-content span')]
      .find(span => span.textContent?.trim() === 'Candle Type')
    return label?.nextElementSibling as HTMLElement
  }
  const shownValue = (): string => select().querySelector('span.value')?.textContent?.trim() ?? ''
  const choose = (text: string): void => {
    fireEvent.click(select())
    const option = [...document.querySelectorAll('.klinecharts-pro-setting-modal-content li[role="option"]')]
      .find(item => item.textContent?.trim() === text)
    fireEvent.click(option as HTMLElement)
  }
  return { onChange, select, shownValue, choose }
}

describe('setting modal hollow candles preset', () => {
  it('writes both core fields when the preset is selected', () => {
    const { onChange, choose } = setup(candleStyles('candle_solid', 'current_open'))
    choose('Hollow candles')
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0][0]).toEqual({ candle: { type: 'candle_up_stroke', bar: { compareRule: 'previous_close' } } })
  })

  it('restores the default comparison rule when leaving the preset', () => {
    const { onChange, choose } = setup(candleStyles('candle_up_stroke', 'previous_close'))
    choose('Candle Solid')
    expect(onChange.mock.calls[0][0]).toEqual({ candle: { type: 'candle_solid', bar: { compareRule: 'current_open' } } })
  })

  it('shows the fresh value and re-applies the preset after leaving it', () => {
    // Regression: the displayed value used to come from a host prop that lags
    // one render behind, so the Select still read "Hollow candles" after
    // leaving the preset and re-selecting it was treated as a no-op. The stale
    // host value is passed explicitly here.
    const { onChange, shownValue, choose } = setup(candleStyles('candle_up_stroke', 'previous_close'), 'hollow_candles')
    choose('Candle Solid')
    expect(shownValue()).toBe('Candle Solid')
    choose('Hollow candles')
    expect(shownValue()).toBe('Hollow candles')
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange.mock.calls[1][0]).toEqual({ candle: { type: 'candle_up_stroke', bar: { compareRule: 'previous_close' } } })
  })

  it('shows the preset only when both core fields match', () => {
    // A half preset is not the preset: core type alone must read as its own
    // candle type, not as "Hollow candles", even if the host says otherwise.
    const { shownValue } = setup(candleStyles('candle_up_stroke', 'current_open'), 'hollow_candles')
    expect(shownValue()).toBe('Candle Up Stroke')
  })
})
