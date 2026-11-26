import type { KLineData, VisibleRange } from 'klinecharts'

export interface VisibleTimeRange {
  from: number
  to: number
}

export interface DateRange {
  from: number
  to: number
}

export function isDateRange (value: unknown): value is DateRange {
  if (typeof value !== 'object' || value === null) return false
  const range = value as Partial<DateRange>
  return Number.isFinite(range.from) && Number.isFinite(range.to) && range.from! <= range.to!
}

export function createVisibleTimeRange (data: KLineData[], range: VisibleRange): VisibleTimeRange | null {
  if (!Number.isInteger(range.from) || !Number.isInteger(range.to) || range.from < 0 || range.to <= range.from || range.to > data.length) return null
  const from = data[range.from]?.timestamp
  const to = data[range.to - 1]?.timestamp
  return typeof from === 'number' && typeof to === 'number' ? { from, to } : null
}

export function getBarCountdown (closeTime: number | null, now = Date.now()): number | null {
  if (closeTime === null || !Number.isFinite(closeTime)) return null
  return Math.max(0, closeTime - now)
}
