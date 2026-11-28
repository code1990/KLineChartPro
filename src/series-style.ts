/**
 * Minimal, JSON-serializable style editing for indicators and finished
 * overlays. Only fields already public on Core styles are accepted; unknown,
 * function-valued or CSS-injection values are rejected. Never stores a second
 * style state: callers apply patches through Core public override APIs and
 * read the result back from getIndicators()/getOverlays().
 */

export interface SeriesStyleEdit {
  color?: string
  size?: number
  style?: 'solid' | 'dashed'
  visible?: boolean
}

const EDIT_KEYS = ['color', 'size', 'style', 'visible']
const NAMED_COLORS = new Set([
  'black', 'white', 'red', 'green', 'blue', 'yellow', 'orange', 'purple', 'gray', 'grey',
  'cyan', 'magenta', 'lime', 'navy', 'teal', 'olive', 'maroon', 'silver', 'gold', 'transparent'
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype
}

export function isValidColor(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false
  }
  if (/^#[0-9a-fA-F]{3}$/.test(value) || /^#[0-9a-fA-F]{6}$/.test(value)) {
    return true
  }
  return NAMED_COLORS.has(value.toLowerCase())
}

/** Validate a whole edit; returns null for any unknown key or invalid value. */
export function normalizeSeriesStyle(value: unknown): SeriesStyleEdit | null {
  if (!isRecord(value) || Object.keys(value).some(key => !EDIT_KEYS.includes(key))) {
    return null
  }
  const edit: SeriesStyleEdit = {}
  if (value.color !== undefined) {
    if (!isValidColor(value.color)) return null
    edit.color = value.color
  }
  if (value.size !== undefined) {
    if (typeof value.size !== 'number' || !Number.isFinite(value.size) || value.size < 1 || value.size > 20) return null
    edit.size = value.size
  }
  if (value.style !== undefined) {
    if (value.style !== 'solid' && value.style !== 'dashed') return null
    edit.style = value.style
  }
  if (value.visible !== undefined) {
    if (typeof value.visible !== 'boolean') return null
    edit.visible = value.visible
  }
  return edit
}

/**
 * Drop invalid fields individually. Used on Workspace import so one bad style
 * field cannot fail the whole restore.
 */
export function pickValidSeriesStyle(value: unknown): SeriesStyleEdit {
  const edit: SeriesStyleEdit = {}
  if (!isRecord(value)) {
    return edit
  }
  if (isValidColor(value.color)) edit.color = value.color
  if (typeof value.size === 'number' && Number.isFinite(value.size) && value.size >= 1 && value.size <= 20) edit.size = value.size
  if (value.style === 'solid' || value.style === 'dashed') edit.style = value.style
  if (typeof value.visible === 'boolean') edit.visible = value.visible
  return edit
}

export interface IndicatorStylePatch {
  [key: string]: unknown
  lines?: Array<{ color?: string, size?: number, style?: 'solid' | 'dashed' }>
  bars?: Array<{ color?: string, borderSize?: number, style?: 'stroke' | 'fill' | 'stroke_fill' }>
}

/**
 * Build a Core override patch. `figureType` must be a real figure type. Line
 * figures accept size/style; bar figures use borderSize and PolygonType, so
 * the linear style value is not applied there.
 */
export function toIndicatorStylePatch(edit: SeriesStyleEdit, figureType: 'line' | 'bar'): IndicatorStylePatch {
  if (figureType === 'bar') {
    return {
      bars: [{
        ...(edit.color === undefined ? {} : { color: edit.color }),
        ...(edit.size === undefined ? {} : { borderSize: edit.size })
      }]
    }
  }
  return {
    lines: [{
      ...(edit.color === undefined ? {} : { color: edit.color }),
      ...(edit.size === undefined ? {} : { size: edit.size }),
      ...(edit.style === undefined ? {} : { style: edit.style })
    }]
  }
}

export interface OverlayStylePatch {
  [key: string]: unknown
  line?: { color?: string, size?: number, style?: 'solid' | 'dashed' }
}

export function toOverlayStylePatch(edit: SeriesStyleEdit): OverlayStylePatch {
  return {
    line: {
      ...(edit.color === undefined ? {} : { color: edit.color }),
      ...(edit.size === undefined ? {} : { size: edit.size }),
      ...(edit.style === undefined ? {} : { style: edit.style })
    }
  }
}

export function isSeriesStyleEmpty(edit: SeriesStyleEdit): boolean {
  return Object.keys(edit).length === 0
}

function readValidSize(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 20) return value
  return undefined
}

function readLineStyle(value: unknown, edit: SeriesStyleEdit): void {
  if (!isRecord(value)) {
    return
  }
  if (isValidColor(value.color)) edit.color = value.color
  const size = readValidSize(value.size) ?? readValidSize(value.borderSize)
  if (size !== undefined) edit.size = size
  if (value.style === 'solid' || value.style === 'dashed') edit.style = value.style
}

/**
 * Read the restricted edit back from a real indicator's merged styles. Core
 * stores per-figure-type arrays; the first line/bar is the representative one.
 * Function-valued or unknown fields are ignored.
 */
export function readIndicatorStyleEdit(styles: unknown, visible: boolean): SeriesStyleEdit {
  const edit: SeriesStyleEdit = { visible }
  if (isRecord(styles)) {
    if (Array.isArray(styles.lines)) readLineStyle(styles.lines[0], edit)
    if (edit.color === undefined && Array.isArray(styles.bars)) readLineStyle(styles.bars[0], edit)
  }
  return edit
}

/** Read the restricted edit back from a real overlay's merged styles. */
export function readOverlayStyleEdit(styles: unknown, visible: boolean): SeriesStyleEdit {
  const edit: SeriesStyleEdit = { visible }
  if (isRecord(styles)) readLineStyle(styles.line, edit)
  return edit
}

/** Confirm Core retained every requested restricted field before persisting it. */
export function hasSeriesStyleEdit (current: SeriesStyleEdit, expected: SeriesStyleEdit): boolean {
  return Object.entries(expected).every(([key, value]) => current[key as keyof SeriesStyleEdit] === value)
}
