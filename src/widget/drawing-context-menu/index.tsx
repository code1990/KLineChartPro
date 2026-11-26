import { Component, onCleanup, onMount } from 'solid-js'

import type { DrawingObject } from '../../drawing-object'
import i18n from '../../i18n'

export interface DrawingContextMenuProps {
  locale: string
  object: DrawingObject
  x: number
  y: number
  onClose: () => void
  onVisibleChange: (visible: boolean) => void
  onLockChange: (lock: boolean) => void
  onRemove: () => void
}

const DrawingContextMenu: Component<DrawingContextMenuProps> = props => {
  let menu: HTMLDivElement | undefined
  let outsideListenerId: number | undefined
  const close = () => props.onClose()

  onMount(() => {
    menu?.querySelector<HTMLButtonElement>('button')?.focus()
    outsideListenerId = window.setTimeout(() => document.addEventListener('mousedown', close))
  })
  onCleanup(() => {
    if (outsideListenerId !== undefined) window.clearTimeout(outsideListenerId)
    document.removeEventListener('mousedown', close)
  })

  return (
    <div
      ref={menu}
      class="klinecharts-pro-drawing-context-menu"
      role="menu"
      style={{ left: `${props.x}px`, top: `${props.y}px` }}
      onMouseDown={event => event.stopPropagation()}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          close()
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          const target = event.target as HTMLButtonElement
          target.click()
        }
      }}>
      <button role="menuitem" onClick={() => { props.onVisibleChange(!props.object.visible); close() }}>
        {i18n(props.object.visible ? 'hide' : 'show', props.locale)}
      </button>
      <button role="menuitem" onClick={() => { props.onLockChange(!props.object.lock); close() }}>
        {i18n(props.object.lock ? 'unlock' : 'lock', props.locale)}
      </button>
      <button role="menuitem" onClick={() => { props.onRemove(); close() }}>
        {i18n('remove', props.locale)}
      </button>
    </div>
  )
}

export default DrawingContextMenu
