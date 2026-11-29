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
    lodashSet(style, option.key, newValue)
    const ss = utils.clone(styles())
    lodashSet(ss, option.key, newValue)
    setStyles(ss)
    setOptions(options().map(op => ({ ...op })))
    props.onChange(style)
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
              switch (option.component) {
                case 'select': {
                  component = (
                    <Select
                      style={{ width: '120px' }}
                      value={option.dataSource?.find(item => item.key === value)?.text ?? i18n(value as string, props.locale)}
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
