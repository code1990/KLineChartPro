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

import { Component, createEffect, For, createSignal } from 'solid-js'
import { utils, type Styles, type DeepPartial } from 'klinecharts'

import lodashSet from 'lodash/set'

import { Modal, Select, Switch } from '../../component'
import type { SelectDataSourceItem } from '../../component'

import i18n from '../../i18n'
import { getOptions } from './data'
import type { PriceScaleOptions } from '../../price-scale'

export interface SettingModalProps {
  locale: string
  currentStyles: Styles
  currentPriceScale: PriceScaleOptions
  onClose: () => void
  onChange: (style: DeepPartial<Styles>) => void
  onPriceScaleChange: (options: Partial<PriceScaleOptions>) => void
  onRestoreDefault: (options: SelectDataSourceItem[]) => void
}

const SettingModal: Component<SettingModalProps> = props => {
  const [styles, setStyles] = createSignal(props.currentStyles)
  const [priceScale, setPriceScale] = createSignal(props.currentPriceScale)
  const [options, setOptions] = createSignal(getOptions(props.locale))

  createEffect(() => {
    setOptions(getOptions(props.locale))
  })

  const update = (option: SelectDataSourceItem, newValue: any) => {
    if (option.key === 'yAxis.type' || option.key === 'yAxis.reverse' || option.key === 'yAxis.locked') {
      const patch = option.key === 'yAxis.type' ? { mode: newValue } : option.key === 'yAxis.reverse' ? { inverted: newValue } : { locked: newValue }
      setPriceScale(current => ({ ...current, ...patch }))
      props.onPriceScaleChange(patch)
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
      </div> 
    </Modal>
  )
}

export default SettingModal
