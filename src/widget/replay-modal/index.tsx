import { Component, Show, createSignal, onCleanup, onMount } from 'solid-js'

import { Button, Input, Modal } from '../../component'
import type { ReplayConfig, ReplayState } from '../../replay-alert'

export interface ReplayModalProps {
  onClose: () => void
  onStart: (config: ReplayConfig) => Promise<boolean>
  onPlay: () => boolean
  onPause: () => boolean
  onSeek: (timestamp: number) => boolean
  onStop: () => void
  getState: () => ReplayState
}

const ReplayModal: Component<ReplayModalProps> = props => {
  const [from, setFrom] = createSignal('')
  const [to, setTo] = createSignal('')
  const [speed, setSpeed] = createSignal('')
  const [seek, setSeek] = createSignal('')
  const [state, setState] = createSignal(props.getState())
  const [invalid, setInvalid] = createSignal(false)
  const refresh = (): void => { setState(props.getState()) }
  onMount(() => {
    const timer = window.setInterval(refresh, 100)
    onCleanup(() => { window.clearInterval(timer) })
  })
  const start = async (): Promise<void> => {
    const config = { from: Number(from()), to: Number(to()), ...(speed() === '' ? {} : { speed: Number(speed()) }) }
    if (!Number.isFinite(config.from) || !Number.isFinite(config.to) || config.from > config.to || !await props.onStart(config)) setInvalid(true)
    else { setInvalid(false); refresh() }
  }
  const seekTo = (): void => {
    if (!props.onSeek(Number(seek()))) setInvalid(true)
    else { setInvalid(false); refresh() }
  }
  const action = (run: () => boolean): void => { if (!run()) setInvalid(true); else { setInvalid(false); refresh() } }
  return <Modal title="Replay" width={420} onClose={props.onClose}>
    <div class="klinecharts-pro-replay-modal">
      <p role="status">{state().status}{state().cursor === null ? '' : `: ${state().cursor}`}</p>
      <Show when={state().status === 'idle' || state().status === 'error'}>
        <label>From<Input value={from()} onChange={value => setFrom(String(value))}/></label>
        <label>To<Input value={to()} onChange={value => setTo(String(value))}/></label>
        <label>Speed<Input value={speed()} onChange={value => setSpeed(String(value))}/></label>
        <Button onClick={() => { void start() }}>Start</Button>
      </Show>
      <Show when={state().status === 'paused' || state().status === 'ended'}>
        <label>Seek<Input value={seek()} onChange={value => setSeek(String(value))}/></label>
        <Button onClick={() => action(props.onPlay)}>Play</Button><Button onClick={seekTo}>Seek</Button>
      </Show>
      <Show when={state().status === 'playing'}><Button onClick={() => action(props.onPause)}>Pause</Button></Show>
      <Show when={state().status !== 'idle'}><Button type="cancel" onClick={() => { props.onStop(); setInvalid(false); refresh() }}>Stop</Button></Show>
      <Show when={invalid()}><p role="alert">Invalid replay action or no data available</p></Show>
    </div>
  </Modal>
}

export default ReplayModal
