import { fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { describe, expect, it, vi } from 'vitest'

import ReplayModal from '.'
import type { ReplayState } from '../../replay-alert'

describe('ReplayModal', () => {
  it('keeps the current state on a failed start and refreshes after successful actions', async () => {
    let state: ReplayState = { status: 'idle', config: null, cursor: null }
    const start = vi.fn(async () => false)
    const view = render(() => <ReplayModal onClose={() => {}} onStart={start} onPlay={() => false} onPause={() => false} onSeek={() => false} onStop={() => {}} getState={() => state}/>)
    const inputs = view.container.querySelectorAll('input')
    fireEvent.change(inputs[0], { target: { value: '1' } }); fireEvent.change(inputs[1], { target: { value: '2' } }); fireEvent.change(inputs[2], { target: { value: '3' } })
    fireEvent.click(screen.getByText('Start'))
    await waitFor(() => expect(start).toHaveBeenCalledWith({ from: 1, to: 2, speed: 3 }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Invalid replay action'))

    state = { status: 'paused', config: { from: 1, to: 2 }, cursor: 1 }
    view.unmount()
    render(() => <ReplayModal onClose={() => {}} onStart={async () => true} onPlay={() => { state = { ...state, status: 'playing' }; return true }} onPause={() => false} onSeek={() => false} onStop={() => {}} getState={() => state}/>)
    fireEvent.click(screen.getByText('Play'))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('playing: 1'))
  })
})
