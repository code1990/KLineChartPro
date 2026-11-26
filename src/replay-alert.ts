import type { KLineData } from 'klinecharts'

export type ReplayStatus = 'idle' | 'paused' | 'playing' | 'ended' | 'error'

export interface ReplayConfig {
  from: number
  to: number
  cursor?: number
  speed?: number
}

export interface ReplayState {
  status: ReplayStatus
  config: ReplayConfig | null
  cursor: number | null
}

export type AlertDirection = 'crossUp' | 'crossDown'

export interface AlertRule {
  id: string
  enabled?: boolean
  direction: AlertDirection
  threshold: number
}

export interface AlertEvent {
  ruleId: string
  timestamp: number
  value: number
  direction: AlertDirection
}

export function createReplayConfig (value: unknown): ReplayConfig | null {
  if (typeof value !== 'object' || value === null) return null
  const config = value as Partial<ReplayConfig>
  return Number.isFinite(config.from) && Number.isFinite(config.to) && config.from! <= config.to! &&
    (config.cursor === undefined || (Number.isFinite(config.cursor) && config.cursor! >= config.from! && config.cursor! <= config.to!)) &&
    (config.speed === undefined || (Number.isFinite(config.speed) && config.speed! > 0))
    ? { from: config.from!, to: config.to!, ...(config.cursor === undefined ? {} : { cursor: config.cursor }), ...(config.speed === undefined ? {} : { speed: config.speed }) } : null
}

export function createAlertRules (value: unknown): AlertRule[] {
  if (!Array.isArray(value)) return []
  const ids = new Set<string>()
  return value.flatMap(item => {
    if (typeof item !== 'object' || item === null) return []
    const rule = item as Partial<AlertRule>
    if (typeof rule.id !== 'string' || rule.id.length === 0 || ids.has(rule.id) || !['crossUp', 'crossDown'].includes(rule.direction ?? '') || !Number.isFinite(rule.threshold)) return []
    ids.add(rule.id)
    return [{ id: rule.id, enabled: rule.enabled !== false, direction: rule.direction as AlertDirection, threshold: rule.threshold! }]
  })
}

export function createReplayData (value: KLineData[]): KLineData[] {
  return value.filter(data => Number.isFinite(data.timestamp)).sort((left, right) => left.timestamp - right.timestamp)
}

export function getReplayCursor (data: Array<Pick<KLineData, 'timestamp'>>, timestamp: number): number {
  return Number.isFinite(timestamp) ? data.findIndex(item => item.timestamp >= timestamp) : -1
}

export function getAlertEvents (rules: AlertRule[], previous: number | null, data: KLineData, triggered: Set<string>): AlertEvent[] {
  if (previous === null || !Number.isFinite(data.close)) return []
  return rules.flatMap(rule => {
    const key = `${rule.id}:${data.timestamp}`
    const crossed = rule.enabled !== false && !triggered.has(key) &&
      ((rule.direction === 'crossUp' && previous < rule.threshold && data.close >= rule.threshold) ||
        (rule.direction === 'crossDown' && previous > rule.threshold && data.close <= rule.threshold))
    if (!crossed) return []
    triggered.add(key)
    return [{ ruleId: rule.id, timestamp: data.timestamp, value: data.close, direction: rule.direction }]
  })
}
