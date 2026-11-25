import type { Overlay } from 'klinecharts'

export interface DrawingObject {
  id: string
  name: string
  paneId: string
  visible: boolean
  lock: boolean
}

export function createDrawingObject (overlay: Overlay): DrawingObject {
  return {
    id: overlay.id,
    name: overlay.name,
    paneId: overlay.paneId,
    visible: overlay.visible,
    lock: overlay.lock
  }
}

export function isDrawingObjectId (value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}
