import { Component } from 'solid-js'

import { Modal } from '../../component'
import type { DrawingObject } from '../../drawing-object'
import i18n from '../../i18n'

export interface DrawingObjectModalProps {
  locale: string
  objects: DrawingObject[]
  onClose: () => void
  onVisibleChange: (id: string, visible: boolean) => void
  onLockChange: (id: string, lock: boolean) => void
  onRemove: (id: string) => void
}

const DrawingObjectModal: Component<DrawingObjectModalProps> = props => {
  return (
    <Modal title={i18n('drawing_objects', props.locale)} width={420} onClose={props.onClose}>
      <ul class="klinecharts-pro-drawing-object-list">
        {props.objects.map(object => (
          <li>
            <span>{i18n(object.name.replace(/([A-Z])/g, '_$1').replace(/^_/, '').toLowerCase(), props.locale)}</span>
            <div>
              <button
                type="button"
                aria-label={`${object.name} ${i18n(object.visible ? 'hide' : 'show', props.locale)}`}
                onClick={() => { props.onVisibleChange(object.id, !object.visible) }}>
                {i18n(object.visible ? 'hide' : 'show', props.locale)}
              </button>
              <button
                type="button"
                aria-label={`${object.name} ${i18n(object.lock ? 'unlock' : 'lock', props.locale)}`}
                onClick={() => { props.onLockChange(object.id, !object.lock) }}>
                {i18n(object.lock ? 'unlock' : 'lock', props.locale)}
              </button>
              <button
                type="button"
                aria-label={`${object.name} ${i18n('remove', props.locale)}`}
                onClick={() => { props.onRemove(object.id) }}>{i18n('remove', props.locale)}</button>
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  )
}

export default DrawingObjectModal
