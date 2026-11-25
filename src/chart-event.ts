export type ChartEventType = 'idea' | 'corporate_action' | 'news'

export interface ChartEvent {
  id: string
  timestamp: number
  type: ChartEventType
  title: string
  description?: string
  color?: string
  payload?: unknown
}

export type ChartEventClickCallback = (event: ChartEvent) => void

const EVENT_TYPES: ChartEventType[] = ['idea', 'corporate_action', 'news']

export function createChartEvents (value: unknown): ChartEvent[] {
  if (!Array.isArray(value)) return []
  const ids = new Set<string>()
  return value.flatMap(item => {
    if (typeof item !== 'object' || item === null) return []
    const event = item as Partial<ChartEvent>
    if (typeof event.id !== 'string' || event.id.length === 0 || ids.has(event.id) || !Number.isFinite(event.timestamp) || !EVENT_TYPES.includes(event.type as ChartEventType) || typeof event.title !== 'string' || event.title.length === 0) return []
    ids.add(event.id)
    return [{ id: event.id, timestamp: event.timestamp!, type: event.type as ChartEventType, title: event.title, ...(typeof event.description === 'string' ? { description: event.description } : {}), ...(typeof event.color === 'string' ? { color: event.color } : {}), ...(event.payload === undefined ? {} : { payload: event.payload }) }]
  })
}
