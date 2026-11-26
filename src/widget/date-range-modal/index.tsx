import { Component, createSignal } from 'solid-js'

import { Button, Input, Modal } from '../../component'
import i18n from '../../i18n'
import type { DateRange, VisibleTimeRange } from '../../time-navigation'

export interface DateRangeModalProps {
  locale: string
  visibleRange: VisibleTimeRange | null
  onClose: () => void
  onSubmit: (range: DateRange) => Promise<boolean>
}

const DateRangeModal: Component<DateRangeModalProps> = props => {
  const [from, setFrom] = createSignal(String(props.visibleRange?.from ?? ''))
  const [to, setTo] = createSignal(String(props.visibleRange?.to ?? ''))
  const [loading, setLoading] = createSignal(false)
  const [invalid, setInvalid] = createSignal(false)
  const submit = async (): Promise<void> => {
    const range = { from: Number(from()), to: Number(to()) }
    if (!Number.isFinite(range.from) || !Number.isFinite(range.to) || range.from > range.to) { setInvalid(true); return }
    setInvalid(false); setLoading(true)
    if (await props.onSubmit(range)) props.onClose()
    else setInvalid(true)
    setLoading(false)
  }
  return <Modal title={i18n('date_range', props.locale)} width={420} onClose={props.onClose}>
    <div class="klinecharts-pro-date-range-modal">
      <label>{i18n('from', props.locale)}<Input value={from()} onChange={value => setFrom(String(value))}/></label>
      <label>{i18n('to', props.locale)}<Input value={to()} onChange={value => setTo(String(value))}/></label>
      <p role="status">{loading() ? i18n('loading', props.locale) : invalid() ? i18n('invalid_date_range', props.locale) : i18n('epoch_milliseconds', props.locale)}</p>
      <div><Button type="cancel" onClick={props.onClose}>{i18n('cancel', props.locale)}</Button><Button onClick={() => { void submit() }}>{i18n('confirm', props.locale)}</Button></div>
    </div>
  </Modal>
}

export default DateRangeModal
