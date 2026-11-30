/**
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at

 * http://www.apache.org/licenses/LICENSE-2.0

 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { Component, createEffect, For, createSignal, Show } from 'solid-js'
import { utils, type Styles, type DeepPartial } from 'klinecharts'

import lodashSet from 'lodash/set'

import { Input, Modal, Select, Switch } from '../../component'
import type { SelectDataSourceItem } from '../../component'

import i18n from '../../i18n'
import { getOptions } from './data'
import { DEFAULT_CANDLE_COMPARE_RULE, HOLLOW_CANDLES_COMPARE_RULE, HOLLOW_CANDLES_CORE_TYPE, HOLLOW_CANDLES_PRESET_KEY, isHollowCandlesPresetKey, toCoreStylePatch, type ChartType } from '../../chart-type'
import type { AxisPriceScale, PriceScaleOptions } from '../../price-scale'
import type { SeriesStyleEdit } from '../../series-style'

export interface SeriesStyleTarget {
  key: string
  text: string
  kind: 'indicator' | 'overlay'
  id: string
}

export interface SettingModalProps {
  locale: string
  chartType?: ChartType
  currentStyles: Styles
  priceScales: AxisPriceScale[]
  onClose: () => void
  onChange: (style: DeepPartial<Styles>) => void
  onPriceScaleChange: (target: Pick<AxisPriceScale, 'paneId' | 'axisId'>, options: Partial<PriceScaleOptions>) => boolean
  onRestoreDefault: (options: SelectDataSourceItem[]) => void
  seriesTargets?: SeriesStyleTarget[]
  getSeriesStyle?: (key: string) => SeriesStyleEdit
  onSeriesStyleChange?: (key: string, edit: SeriesStyleEdit) => boolean
}

const SettingModal: Component<SettingModalProps> = props => {
  const [styles, setStyles] = createSignal(props.currentStyles)
  const [axisKey, setAxisKey] = createSignal(props.priceScales[0] ? `${props.priceScales[0].paneId}:${props.priceScales[0].axisId}` : '')
  const [priceScale, setPriceScale] = createSignal<PriceScaleOptions>(props.priceScales[0] ?? { mode: 'normal', inverted: false, locked: false })
  const [options, setOptions] = createSignal(getOptions(props.locale))
  const [seriesKey, setSeriesKey] = createSignal(props.seriesTargets?.[0]?.key ?? '')

  createEffect(() => {
    setOptions(getOptions(props.locale))
  })

  const currentTarget = (): SeriesStyleTarget | undefined => props.seriesTargets?.find(target => target.key === seriesKey())
  const currentSeriesStyle = (): SeriesStyleEdit => {
    const target = currentTarget()
    return target && props.getSeriesStyle ? props.getSeriesStyle(target.key) : {}
  }
  const updateSeriesStyle = (patch: SeriesStyleEdit) => {
    const target = currentTarget()
    if (!target || !props.onSeriesStyleChange) return
    props.onSeriesStyleChange(target.key, { ...currentSeriesStyle(), ...patch })
  }

  const currentAxis = (): AxisPriceScale | undefined => props.priceScales.find(axis => `${axis.paneId}:${axis.axisId}` === axisKey())

  // Read the preset from the modal's own style mirror. The host chart type is a
  // derived value that can lag one render behind, and a stale Select value makes
  // re-selecting the same preset a no-op.
  const presetFromStyles = (): ChartType | string => {
    const candle = (styles() as { candle?: { type?: unknown, bar?: { compareRule?: unknown } } }).candle
    const type = candle?.type
    const compareRule = candle?.bar?.compareRule
    if (type === HOLLOW_CANDLES_CORE_TYPE && compareRule === HOLLOW_CANDLES_COMPARE_RULE) return HOLLOW_CANDLES_PRESET_KEY
    return typeof type === 'string' ? type : props.chartType ?? ''
  }

  const update = (option: SelectDataSourceItem, newValue: any) => {
    if (option.key === 'yAxis.type' || option.key === 'yAxis.reverse' || option.key === 'yAxis.locked') {
      const patch = option.key === 'yAxis.type' ? { mode: newValue } : option.key === 'yAxis.reverse' ? { inverted: newValue } : { locked: newValue }
      const axis = currentAxis()
      // A mode rejected by core (for example indexed with no valid base) must
      // not leave the Select showing a state the axis never accepted.
      if (!axis || props.onPriceScaleChange(axis, patch)) {
        setPriceScale(current => ({ ...current, ...patch }))
      }
      return
    }
    const style = {}
    const ss = utils.clone(styles())
    if (option.key === 'candle.type' && isHollowCandlesPresetKey(newValue)) {
      // The preset is a named Pro type, not a core candle.type. Applying it
      // must write both core fields in one patch, otherwise the chart is left
      // with a half-preset whose colors still use the wrong comparison rule.
      const patch = toCoreStylePatch(HOLLOW_CANDLES_PRESET_KEY)
      lodashSet(style, 'candle.type', patch.candle.type)
      lodashSet(style, 'candle.bar.compareRule', patch.candle.bar?.compareRule)
      lodashSet(ss, 'candle.type', patch.candle.type)
      lodashSet(ss, 'candle.bar.compareRule', patch.candle.bar?.compareRule)
    } else {
      lodashSet(style, option.key, newValue)
      lodashSet(ss, option.key, newValue)
      // Leaving the preset restores the default comparison rule in the same
      // patch the host applies, so the local mirror cannot keep showing the
      // preset's previous-close colors.
      if (option.key === 'candle.type' && presetFromStyles() === HOLLOW_CANDLES_PRESET_KEY) {
        lodashSet(style, 'candle.bar.compareRule', DEFAULT_CANDLE_COMPARE_RULE)
        lodashSet(ss, 'candle.bar.compareRule', DEFAULT_CANDLE_COMPARE_RULE)
      }
    }
    setStyles(ss)
    setOptions(options().map(op => ({ ...op })))
    props.onChange(style as DeepPartial<Styles>)
  }

  return (
    <Modal
      title={i18n('setting', props.locale)}
      width={560}
      buttons={[
        {
          children: i18n('restore_default', props.locale),
          onClick: () => {
            setPriceScale({ mode: 'normal', inverted: false, locked: false })
            props.onRestoreDefault(options())
            props.onClose()
          }
        }
      ]}
      onClose={props.onClose}>
      <div
        class="klinecharts-pro-setting-modal-content">
        <Show when={props.priceScales.length > 1}>
          <span>Axis</span>
          <Select
            style={{ width: '240px' }}
            value={currentAxis() ? `${currentAxis()!.paneId} / ${currentAxis()!.axisId}` : ''}
            dataSource={props.priceScales.map(axis => ({ key: `${axis.paneId}:${axis.axisId}`, text: `${axis.paneId} / ${axis.axisId}` }))}
            onSelected={data => {
              const key = (data as SelectDataSourceItem).key
              const axis = props.priceScales.find(item => `${item.paneId}:${item.axisId}` === key)
              if (axis) { setAxisKey(key); setPriceScale(axis) }
            }}/>
        </Show>
        <For each={options()}>
          {
            option => {
              let component
              const value = option.key === 'yAxis.type'
                ? priceScale().mode
                : option.key === 'yAxis.reverse'
                  ? priceScale().inverted
                  : option.key === 'yAxis.locked'
                    ? priceScale().locked
                    : utils.formatValue(styles(), option.key)
              // A preset has no single core candle.type, so its Select must be
              // driven by the complete style pair, not by the raw core value.
              const selectValue = option.key === 'candle.type' ? presetFromStyles() : value
              switch (option.component) {
                case 'select': {
                  component = (
                    <Select
                      style={{ width: '120px' }}
                      value={option.dataSource?.find(item => item.key === selectValue)?.text ?? i18n(selectValue as string, props.locale)}
                      dataSource={option.dataSource}
                      onSelected={(data) => {
                        const newValue = (data as SelectDataSourceItem).key
                        update(option, newValue)
                      }}/>
                  )
                  break
                }
                case 'switch': {
                  const open = !!value
                  component = (
                    <Switch
                      open={open}
                      onChange={() => {
                        const newValue = !open
                        update(option, newValue)
                      }}/>
                  )
                  break
                }
              }
              return (
                <>
                  <span>{option.text}</span>
                  {component}
                </>
              )
            }
          }
        </For>
        <Show when={props.seriesTargets && props.seriesTargets.length > 0}>
          <span class="klinecharts-pro-series-style-title">Series Style</span>
          <Select
            style={{ width: '240px' }}
            value={currentTarget()?.text ?? ''}
            dataSource={props.seriesTargets!.map(target => ({ key: target.key, text: target.text }))}
            onSelected={data => setSeriesKey((data as SelectDataSourceItem).key)}/>
          <Show when={currentTarget() !== undefined}>
            <span>Color</span>
            <Input
              style={{ width: '240px' }}
              value={currentSeriesStyle().color ?? ''}
              placeholder="#ff0000"
              onChange={value => { if (typeof value === 'string') updateSeriesStyle({ color: value }) }}/>
            <span>Line width</span>
            <Input
              style={{ width: '240px' }}
              precision={0}
              min={1}
              max={20}
              value={currentSeriesStyle().size ?? 1}
              onChange={value => updateSeriesStyle({ size: Number(value) })}/>
            <span>Line style</span>
            <Select
              style={{ width: '240px' }}
              value={currentSeriesStyle().style ?? 'solid'}
              dataSource={[{ key: 'solid', text: 'Solid' }, { key: 'dashed', text: 'Dashed' }]}
              onSelected={data => updateSeriesStyle({ style: (data as SelectDataSourceItem).key as 'solid' | 'dashed' })}/>
            <span>Visible</span>
            <Switch
              open={currentSeriesStyle().visible !== false}
              onChange={() => updateSeriesStyle({ visible: currentSeriesStyle().visible === false })}/>
          </Show>
        </Show>
      </div>
    </Modal>
  )
}

export default SettingModal
