# API

## Creating chart
```typescript
new KLineChartPro(
  options: {
    container: string | HTMLElement;
    styles?: DeepPartial<Styles>;
    cssVariables?: ProCssVariables;
    watermark?: string | Node;
    theme?: string;
    locale?: string;
    drawingBarVisible?: boolean;
    symbol: SymbolInfo;
    period: Period;
    periods?: Period[];
    timezone?: string;
    mainIndicators?: string[];
    subIndicators?: string[];
    datafeed: Datafeed;
    structureEvents?: StructureEvent[];
    mtfScanResults?: MtfScanResult[];
    pineScripts?: PineScriptDeclaration[];
    pineScriptMarketData?: PineScriptMarketDataInput;
  }
) => KLineChartPro
```
+ `container` Container id or container
+ `styles` Core chart styles
+ `cssVariables` Pro UI CSS variable overrides. Only the documented `--klinecharts-pro-*` tokens are supported.
+ `watermark` Watermark
+ `theme` Theme
+ `locale` Language
+ `drawingBarVisible` Whether to display the drawing toolbar
+ `symbol` Symbol
+ `period` Period
+ `periods` All periods
+ `timezone` Timezone
+ `mainIndicators` Main indicators
+ `subIndicators` Sub indicators
+ `structureEvents` BoS/ChoCH structure facts supplied by the host; validated as a whole, so an invalid entry makes the constructor throw. See `setStructureEvents`.
+ `mtfScanResults` Completed multi-timeframe scan rows supplied by the host; validated as a whole, so an invalid row makes the constructor throw. See `setMtfScanResults`.
+ `pineScripts` Pine v6 indicator script declarations supplied by the host; validated as a whole, so an invalid entry makes the constructor throw. See `setPineScripts`.
+ `pineScriptMarketData` Chart-wide offline data for `request.security` (raw JSON); an invalid value makes the constructor throw. See `setPineScriptMarketData`.
+ `datafeed` Market data source. Pro calls `unsubscribe()` before a `symbol`/`period` switch, a public operation that triggers an internal data reset, or `destroy()`; any bar the source still pushes through the old callback afterwards (including a late first push) is ignored — it is neither written to the current chart nor used to evaluate alerts, so no extra cancellation token is needed.
+ `exportIndicatorTemplates()` Exports templates for the indicators currently on the chart. A template contains only the name, calculation parameters, visibility, and main/sub-pane placement, so it can be JSON serialized.
+ `applyIndicatorTemplate(template)` Applies a template to an existing indicator with the same name and placement on the current chart. It returns `true` on success and `false` if the template is invalid or the indicator does not exist.

```ts
const template = chart.exportIndicatorTemplates().find(item => item.name === 'MA')
if (template) {
  chart.applyIndicatorTemplate(template)
}
```

The first version does not create missing indicators or persist templates. Create the target indicator through the Pro indicator panel before applying a template.

+ `getDrawingObjects()` gets the safe display fields of the current drawings: `id`, `name`, `paneId`, `visible`, and `lock`.
+ `setSeriesStyle(target, style)` edits the minimal style of one line indicator or finished line drawing. `target` uses `{ kind: 'indicator' | 'overlay', id? }`; an indicator may also be matched by a unique `name`. `style` accepts only the JSON-serializable `{ color?, size?, style?, visible? }`: `color` is `#rgb`/`#rrggbb` or a named color, `size` is a finite number from 1 to 20, `style` is `solid`/`dashed`, and `visible` is a boolean. Unsupported figures, unknown fields, or invalid fields return `false` without changing the chart. Edits are applied only through Core public override APIs and read back from the real indicator/overlay. The Setting panel exposes the same controls only for these verified targets.
+ `setDrawingObjectVisible(id, visible)` changes one drawing's visibility.
+ `setDrawingObjectLocked(id, lock)` changes one drawing's lock state.
+ `removeDrawingObject(id)` removes one drawing. The last three methods return whether the operation succeeded.

```ts
const [drawing] = chart.getDrawingObjects()
if (drawing) {
  chart.setDrawingObjectVisible(drawing.id, false)
  chart.setDrawingObjectLocked(drawing.id, true)
  chart.removeDrawingObject(drawing.id)
}
```

The `☷` button in the drawing bar opens the same object list. Right-click a completed, unlocked drawing to show a menu for show/hide, lock/unlock, or remove. Unlock a locked drawing from the object list. Copying, sorting, undo/redo, and cross-chart synchronization are not included.

+ `option` can pass `ChartOption`, the currently supported serializable core Option subset, at construction: one `title`, index-range `dataZoom`, `tooltip.show`, and `axisPointer.show/horizontal/vertical`. Title is hidden by default; an omitted Option does not change existing Pro pages.

### exportWorkspace()
```typescript
() => Workspace
```
Exports a JSON-serializable v1 workspace containing the symbol, period, theme, locale, timezone, chart styles, Pro CSS variables, completed indicators, and completed drawings.
When the core Option is non-empty, it also includes the serializable `option` (for example, title). Importing an old workspace without that field clears the current core Option. An invalid Option never reaches the core and falls back to an empty Option during import.

### destroy()
```typescript
() => void
```
Destroys this Pro instance and its core chart resources. It is safe to call repeatedly; a new `KLineChartPro` may then be created in the same container.

### importWorkspace(workspace)
```typescript
(workspace: unknown) => boolean
```
Validates and restores a v1 workspace. It returns `false` for an invalid root object. Invalid indicators or drawings are skipped so other valid state can still restore. Workspace v1 does not persist datafeeds, callbacks, internal IDs, in-progress drawings, cloud storage, or multi-chart layouts.

### addComparison(symbol, options)
```typescript
(symbol: SymbolInfo, options?: ComparisonSeriesOptions) => Promise<boolean>
```
Loads a secondary-symbol comparison line. Its first common bar is normalized to the primary price axis. Up to five lines are supported; tickers must be unique and cannot equal the primary symbol. It returns `false` if primary data is unavailable, the series have no common timestamp, loading fails, the ticker is invalid or duplicate, or the limit is reached.

### getComparisons() / setComparisonVisible(ticker, visible) / removeComparison(ticker)
Gets, shows/hides, or removes a comparison by ticker. Comparison configuration is stored in Workspace and restored asynchronously once primary init data is available; failed entries are skipped without affecting other workspace state. Changing the primary symbol or period still removes all comparisons. `getComparison()`, `setComparisonVisible(visible)`, and `removeComparison()` remain as compatibility APIs for the first-added comparison.

### getVisibleTimeRange() / setVisibleTimeRange(range) / goToDate(timestamp)
```typescript
() => VisibleTimeRange | null
(range: VisibleTimeRange) => boolean
(timestamp: number) => boolean
```
Gets the timestamps of the first and last visible bars, sets an exact loaded visible range, or moves to the nearest loaded bar for a timestamp. Range setting and navigation return `false` for empty data or invalid timestamps.

### setDateRange({ from, to })
```typescript
(range: DateRange) => Promise<boolean>
```
Loads and navigates to an explicit epoch-millisecond range. It only navigates when the range is already loaded; otherwise it reloads through the existing `Datafeed.getHistoryKLineData()` and public core `resetData()` path. Invalid ranges, empty data, and datafeed failures return `false`; it never infers a trading calendar or closed dates.

### startReplay(config) / playReplay() / pauseReplay() / seekReplay(timestamp) / stopReplay() / getReplayState()
```typescript
(config: ReplayConfig) => Promise<boolean>
() => boolean
() => boolean
(timestamp: number) => boolean
() => void
() => ReplayState
```
Runs a local cached replay from a finite Datafeed history range. It starts `paused`, advances one bar at a time at `speed`, and ends in `ended`; stopping clears the cache and restores the regular live subscription. No live bar is subscribed while replay is active. `seekReplay` is available only while `paused` or `ended`, seeks to the first cached bar not earlier than the timestamp, and keeps the replay paused; it does not emit alerts or clear alert deduplication. Workspace stores only config and cursor and always restores `paused`, without automatically loading or playing.

### setAlertRules(rules) / getAlertRules() / onAlert(callback)
```typescript
(rules: AlertRule[]) => void
() => AlertRule[]
(callback: (event: AlertEvent) => void) => () => void
```
The first version supports close-price `crossUp` and `crossDown` only. The first value establishes a baseline, and a rule may fire once per timestamp. Events only call the local host callback; no notification or network request is sent.

### getBarCountdown()
```typescript
() => Promise<number | null>
```
Returns milliseconds until the current bar close supplied explicitly by `Datafeed.getBarCloseTime()`. It returns `null` when the datafeed does not implement that method and never guesses a market schedule from the period or local clock.

### setChartType(type) / getChartType()
```typescript
(type: ChartType) => void
() => ChartType
```

Sets or reads the main chart type: `candlestick`, `bar`, `hlc_bars`, `high_low`, `hlc_area`, `area`, `line`, `line_with_markers`, `step_line`, `baseline`, `column`, or `hollow_candles`. `line_with_markers` draws a filled circle at every visible valid point of the line, reusing `candle.area.point.color` and a `candle.area.point.radius` clipped by the current bar spacing; the last-price ripple is disabled. `step_line` draws a step path: the price holds the previous value from the prior bar to the current bar's time (horizontal segment) and jumps to the current value at that time (vertical segment). It ignores `candle.area.smooth`, never fills an area or draws per-point markers, and keeps the ordinary `line` last-price point/ripple. Both types change only the core rendering style and never transform OHLC data. Workspace restores them through core `styles.candle.type`.

`hlc_bars` maps to core `styles.candle.type = 'hlc'`: each bar draws only the `high`–`low` vertical line and a short `close` tick extending right from the centre, with no left `open` tick and no body. Colors reuse the existing core `CandleBarColor` and `compareRule` (default `current_open`) semantics; `open` is only an input to the color comparison and is never drawn. `high`, `low` and `close` still feed the price axis range, tooltip, crosshair, export and live last-bar updates in full. The type changes rendering only: it never transforms data and adds no style field. Workspace restores it through core `styles.candle.type`.

`high_low` maps to the core type of the same name, `styles.candle.type = 'high_low'`: each bar draws only the `high`–`low` vertical line, with no `open` or `close` tick and no body, so it can never be confused with `ohlc` or `hlc_bars`. The line reuses the `candle.bar` wick color, the same source as the `hlc_bars` high-low line, so switching between the two differs only by the `close` tick; colors still come from the existing `compareRule`, with `open`/`close` used only as color inputs. `high`/`low` drive the price axis range, and tooltip, crosshair, export and live updates are unchanged. The type changes rendering only: it never transforms data and adds no style field. Workspace restores it through core `styles.candle.type`.

`hlc_area` maps to the core type of the same name, `styles.candle.type = 'hlc_area'`: every contiguous run of valid bars draws a high-low range band (the `high` edge, the `low` edge and the fill between them) and then the `close` line on top of it; it is never filled down to the price-axis baseline. `high`, `low` and `close` must all be finite with `low ≤ close ≤ high`, otherwise that bar is a break: no line crosses the gap, no nearest value is guessed and no zero is substituted. A single isolated bar with breaks on both sides has a zero-width band and gets no extra vertical line. The band is styled by `candle.hlcArea.rangeColor` (opaque boundary) and `candle.hlcArea.rangeFillColor` (semi-transparent fill), while the `close` line reuses `candle.area.lineColor` and `candle.area.lineSize`. The type is always straight, ignores `candle.area.smooth` and never draws per-point markers or the last-price ripple. The price axis takes the full valid `high`/`low`, tooltip and crosshair still report the original OHLC, data is neither derived nor overridden, and the last-price line still follows `close`. The type changes only the Canvas rendering of the same OHLC, and Workspace restores it through core `styles.candle.type` and `styles.candle.hlcArea`.

`hollow_candles` is a Pro named preset, not a new core `CandleType`: applying it writes two core fields in one patch, `styles.candle.type = 'candle_up_stroke'` and `styles.candle.bar.compareRule = 'previous_close'`. A rising body (`close > open`) is hollow, while a flat or falling body is solid; its color is decided by the current `close` versus the previous bar's `close` (up / down / unchanged), and the first bar with no previous close falls back to its own `close` as the unchanged color. Both fields must take effect for the preset to be recognized: after `setStyles()` or the settings modal changes either field, `getChartType()` re-resolves from the complete `getStyles()` result and falls back, so a half-preset or a plain `candle_up_stroke` is never reported as the preset. Leaving the preset also restores the default comparison rule so the previous-close rule does not leak into an ordinary candle type. Workspace adds no field: it exports the complete core `styles` and re-resolves the preset from those complete styles on import. The preset only composes existing core styles and never changes OHLC, the time or price axis, tooltip, crosshair, indicators, drawings, export, or the core package.

### setPriceScale(options) / getPriceScale()
```typescript
(options: Partial<PriceScaleOptions>) => void
() => PriceScaleOptions
```

Sets or reads the main price scale. `mode` supports `normal`, `percentage`, `logarithm`, and `indexed`. `indexed` uses the close of the first visible main-series bar as its base and displays `100 * price / base` (the base bar shows `100.00`, a doubled price shows `200.00`, with no `%` suffix); it recomputes when the visible start or that close changes. With no finite non-zero base, core rejects the switch atomically and the Pro state is unchanged. `inverted` reverses the price axis; `locked` only disables price-axis scaling and dragging—it does not pause data, indicators, or the time axis. Workspace export persists this state; older workspaces or older cores without `indexed` safely fall back to normal, non-inverted, unlocked.

### getPriceScales() / setAxisPriceScale(target, options)
```typescript
() => AxisPriceScale[]
(target: { paneId: string, axisId: string }, options: Partial<PriceScaleOptions>) => boolean
```

Reads or changes a Y axis that actually exists in core. `AxisPriceScale` contains stable `paneId`, `axisId`, and the same mode/inverted/locked fields. A missing target returns `false` and changes no other axis. Workspace persists these axis states; older workspaces still restore only the main price scale.

### setPineScripts(declarations) / getPineScripts() / getPineScriptStatuses()
```typescript
(declarations: PineScriptDeclaration[]) => boolean
() => PineScriptDeclaration[]
() => PineScriptStatus[]
```

Declares Pine v6 indicator scripts supplied by the host. `PineScriptDeclaration` is plain JSON — `{ id, languageVersion: 6, source, visible }` — where `source` is v6 text the interpreter parses and runs bar by bar inside a worker. The available syntax and functions are exactly the `pine-script-ts` whitelist; anything else becomes a diagnostic at parse or run time, never a silent downgrade and never a main-thread fallback.

- Limits: at most 4 scripts; `id` is 1–64 characters from `A-Z a-z 0-9 _ -` and must be unique; `source` is at most 16 KiB of UTF-8; `languageVersion` only accepts `6`. One calculation covers at most 2,000 bars, 128 statements and 32 `plot` calls within a 1 second budget; exceeding any of them only turns that script into `error`.
- Atomic replacement: there is no per-item append. `setPineScripts` validates the whole list first, then replaces every script and returns `true`; if any script is invalid it returns `false` and leaves the chart, the workers and the statuses untouched.
- Registration key: the internal name is built from a fixed prefix, the language version, the `id` and a content fingerprint of `source`; the legend shows `Pine: <title>`. Changing the source of an `id` produces a new key, so an old line is never reused by a new script.
- Execution: each chart instance owns one module worker per script; nothing is shared, nothing is `eval`ed, and a superseded request is discarded so a late answer cannot paint an old state. Script indicators are not user indicators: they have no Pro tooltip buttons, never appear in `exportIndicatorTemplates()` or in the Workspace `indicators` list, and do not accept style edits.
- `getPineScriptStatuses()` returns serializable statuses `{ id, state: 'ready' | 'loading' | 'error', code?, message?, line?, column? }` and never exposes a worker, a promise, an AST, a bar or a stack. A failing script only affects itself.

```ts
chart.setPineScripts([
  { id: 'fast', languageVersion: 6, source: '//@version=6\nindicator("EMA 9")\nplot(ta.ema(close, 9))\n', visible: true }
])
chart.getPineScriptStatuses() // [{ id: 'fast', state: 'ready' }]
```

#### Visual outputs: `hline`, `line` and `label`

Besides `plot`, a script can return a list of `visuals`. Pro does not draw them as indicator figures; it draws them into one private overlay group per script (`__pro_pine_visual:<token>`, `lock: true`):

- `hline(price[, title])` becomes a dashed level in `#9AA4B2` with its title at the left end. `price` must be a finite number that does not change across bars; `na` and a per-bar value are both refused.
- `line` is created by `line.new(x1, y1, x2, y2)`, moved by `line.set_xy1`/`line.set_xy2` and removed by `line.delete`; a run reports only the segments still alive when it ends, drawn as solid lines in the same colour. `x` is a `bar_index` (equal to Core's `dataIndex`), may be negative and may lead the current bar by at most 500; `y` must be a finite price. One run may hold at most 64 lines, and the 65th fails the whole run with `E_RESOURCE_LIMIT` instead of being silently dropped. Note that a top-level `line.new` runs once per bar, so a long chart really can reach that limit — use `var` or a condition.
- `label` is created by `label.new(x, y, text)` and removed by `label.delete(id)`; a run reports only the anchors still alive, drawn as a third private overlay (`__pro_pine_label`): the text sits four pixels above its point, centred, bottom-aligned, ten pixels, in the same `#9AA4B2`. `x` is a `bar_index` (the chart's `dataIndex`), may be negative and may lead the current bar by at most 500; `y` must be a finite price; `text` must be a non-empty string — an empty one fails the whole run with `E_LABEL_TEXT`, because it is invisible yet still holds a slot. A run keeps at most 64 live labels, a budget separate from the 64 lines, and a repeated `label.delete` is an idempotent no-op. A script may rewrite the same anchor on later bars with `label.set_xy(id, x, y)` and `label.set_text(id, text)`: an update changes the existing `{ x, y, text }` in the snapshot without adding an entry or reordering it, so Pro always draws the last values and never the old position or the old text. A script may also read an anchor back with `label.get_x(id)`, `label.get_y(id)` and `label.get_text(id)`: all three are read-only and return scalars, adding no entry and changing no snapshot, so what they report is exactly the value Pro draws on that frame — a condition or a second `plot` built on them cannot drift from it. Reading a deleted anchor fails with `E_LABEL_DELETED`. Pro does not avoid collisions, reflow edges, clip text, or read the text as HTML/Markdown.
- Every successful calculation rebuilds the whole layer: a replaced source, a removed script or a failed calculation leaves nothing behind, and a failed run has no half-filled `visuals`.
- The layer is derived, not user-owned: it never appears in `getDrawingObjects()`, `exportDrawingObjects()` or `exportWorkspace().overlays`, and a private-group overlay forged into a workspace is dropped on import. Colour, width and line style are fixed and not editable; lines do not take part in price-axis auto-scaling, so an endpoint outside the candle range is simply off-screen.

Workspace stores the declarations (including the source text) in the `pineScripts` field. The source is user-exported configuration data; Pro never writes it to logs, events or screenshots. An import validates the field as a whole first and returns `false` before removing indicators/overlays or stopping a replay when any script is invalid. A legacy `pineLikeScripts` (v1) field is rewritten into v6 declarations once; a script with no equivalent keeps its source and surfaces as an `error` status instead of disappearing.

### setPineScriptMarketData(input)

```typescript
(input: PineScriptMarketDataInput | undefined) => boolean
```

Hands the chart-wide offline market data to the script worker, which is what makes `request.security(symbol, "1D", ...)` runnable. `PineScriptMarketDataInput` is `{ marketDataBundle, dailyMarketData? }`, and both are **raw JSON**: the object you would *pass to* `createMarketDataBundle()` / `readDailyBundle()`, not the object they return.

- **Why raw JSON.** Those two factories add derived fields (`timeframeMs`, `barCount`, `firstTimestamp`, `lastTimestamp`, `hash`) that their own readers refuse on the way back in. A host that returns factory output fails inside the worker with `E_CONTEXT_SHAPE` / `E_DAILY_SHAPE`, far from the mistake. Pro therefore refuses it at the boundary with `E_MARKET_DATA_RAW`, names the field, and says to pass raw JSON. Pro does not strip those fields for you.
- **What is checked.** Only whether the value can cross into a worker: the key set at every level, `schemaVersion === 1`, a non-negative safe integer `closedThrough`, non-empty `symbol`/`timeframe`, a non-empty `bars` array, and refusal of functions, symbols, cycles, class instances, `NaN`/`Infinity`, `BigInt`, sparse arrays, symbol keys and non-enumerable properties. Prices, bar times, session geometry, calendar agreement and hashes stay with the interpreter inside the worker; Pro does not restate them, because two validators drift.
- **Atomic.** An invalid constructor argument throws before anything is mounted (`Invalid pineScriptMarketData: …`); an invalid `setPineScriptMarketData()` argument returns `false` and leaves the runtime data, the scripts, the statuses and every drawn line untouched. Passing `undefined` clears the data: a script that calls `request.security` immediately becomes `error` (`E_REQUEST_CONTEXT`) instead of keeping a line built from data the host no longer vouches for.
- **Cloned and frozen.** A valid input is deep-copied and frozen once, at construction or set time; `-0` becomes `0` and an `undefined` property is omitted the way JSON omits it. Mutating the original object afterwards changes nothing.
- **`primary` must match the chart's bars.** `marketDataBundle.primary` is a minute primary and must agree with the chart's symbol, period and per-bar `timestamp`; a daily or weekly chart cannot be used as a primary. When it disagrees, the interpreter refuses with `E_REQUEST_CONTEXT` and the script shows `error`; Pro does not fall back, pad bars or aggregate. After new bars, a period change or a replay that alters the bars, the host must call `setPineScriptMarketData()` again.
- **The probe is synthetic.** Plot slots are discovered on two synthetic one-minute bars, only to learn the legend titles. That probe carries a bundle Pro builds itself, which shares no session with the real daily series, so no future value is read; the real calculation still uses the chart's bars and the host's data.
- **Not in the Workspace.** The data is not written to `PineScriptDeclaration`, `exportWorkspace()`, events or screenshots. Importing a workspace replaces the scripts only; the host supplies the data again.
- **Not included.** `1W`/`1M`, intraday or realtime daily bars, cross-market requests, aggregating minutes into days inside Pro, and any network or provider access.

```typescript
const chart = new KLineChartPro({
  container: 'chart', symbol, period, datafeed,
  pineScripts: [{
    id: 'daily', languageVersion: 6, visible: true,
    source: '//@version=6\nindicator("Daily close")\nplot(request.security("600000.SH", "1D", close), "d")\n'
  }],
  // raw JSON: the primary matches the chart bars bar for bar; the daily side joins by calendarId
  pineScriptMarketData: {
    marketDataBundle: {
      schemaVersion: 1, closedThrough,
      primary: { symbol: '600000.SH', timeframe: '1', bars },
      contexts: []
    },
    dailyMarketData: {
      primaryCalendarId, snapshot,
      dailyBundle: {
        schemaVersion: 1, closedThrough,
        context: { symbol: '600000.SH', timeframe: '1D', calendarId, bars: dailyBars }
      }
    }
  }
})

// call again after the chart bars change; pass undefined to clear
chart.setPineScriptMarketData(nextInput) // false means invalid input, nothing changed
```

### Script status panel

The chart container holds one read-only script status panel: it renders nothing while no declaration exists, and otherwise lists one row per declaration, in declaration order, showing the `id` and `loading`, `ready` or `error`. It is run feedback, not a second legend: script names, colours and visibility stay with the Core legend on the Canvas, and the panel neither duplicates nor covers it, nor adds colours or persisted fields.

The panel only reads the serializable results of `getPineScripts()` and `getPineScriptStatuses()`, so it cannot show a worker, a promise, an AST, a bar or a stack. The status API is a polling contract, so the panel re-reads the whole status list on a fixed interval (250 ms) while scripts exist and stops when they are all removed or the chart is destroyed; a state can therefore lag by at most one interval. A host that needs immediate notification rather than UI feedback needs a separately reviewed subscription API, which this version does not add.

An error row shows only the stable error code and the line/column when one exists (for example `E_UNAVAILABLE` or `E_DECLARATION_PARSE 2:7`), never the script text, a title, an AST or any bar data. The panel is a `pointer-events: none` overlay, so it cannot swallow a chart drag, wheel or click. It is absent from the Workspace, from `getConvertPictureUrl()` images and from every event, because the export path is Canvas only. The panel has no per-script visibility switch: the only write entry point remains the atomic whole-list replacement in `setPineScripts()`.

### setStructureEvents(events) / getStructureEvents() / onStructureEventClick(callback)
```typescript
(events: StructureEvent[]) => boolean
() => StructureEvent[]
(callback: StructureEventClickCallback) => () => void
```

BoS/ChoCH structure facts supplied by the host and drawn read-only by Pro. `StructureEvent` is a closed, JSON-serializable DTO: `{ id, kind: 'bos' | 'choch', direction: 'bullish' | 'bearish', pivotTimestamp, timestamp, level, confirmed }`. `pivotTimestamp` is the swing point that was broken and `timestamp` is where the break was identified, so `pivotTimestamp <= timestamp`; `level` must be a finite price and `confirmed` must be an explicit boolean. It is not a container for analysis results: styles, callbacks, HTML, formulas, bar arrays, script text or any unknown field reject the whole list.

- Atomic replacement: `setStructureEvents` validates the whole list and only then replaces the private layer. Any invalid entry (empty, over-long or duplicate `id`; unknown enum value; non-finite timestamp or price; `pivotTimestamp` after `timestamp`; non-boolean `confirmed`) returns `false` and leaves the existing lines, tags, reported facts and workspace untouched. An invalid list passed to the constructor throws.
- Rendering: each fact draws one horizontal line from `pivotTimestamp/level` to `timestamp/level` plus a tag above its right end. The tag text is derived by Pro: `BoS` or `ChoCH`, an `▲`/`▼` for the direction, and a `?` while unconfirmed. Direction uses fixed colours (bullish `#089981`, bearish `#F23645`); unconfirmed breaks are fixed dashed lines and confirmed ones are solid. The host cannot customise colour, line type, tag or arrow.
- Read-only: the layer lives in a private group of locked overlays, so it cannot be dragged, edited or deleted and never appears as a style target in the settings panel. It is excluded from `getDrawingObjects()`, `exportDrawingObjects()` and the workspace `overlays`. Clicking either the line or the tag reports an immutable copy of the fact through `onStructureEventClick`; Pro never mutates the event or infers an algorithm conclusion from the drawing.
- Data range: `pivotTimestamp` and `timestamp` should fall inside the loaded bar range. Outside it the core extrapolates by period, so the line may be drawn off-screen.
- List and filters: as soon as there is one fact, a read-only list appears inside the container, newest `timestamp` first, with the label, direction, confirmation state, level and time. Three multi-select groups (`kind`, `direction`, `confirmed`/`provisional`) decide which rows are listed and which lines are faded; they never delete, recompute or rewrite a fact. Emptying a whole group means "show nothing" and the list says so explicitly. The filter is instance state and is not written to the workspace. Like the MTF scanner the list takes space instead of covering the chart: from 1024px of container width it is a 288px column on the left (the chart gets narrower), below that a scrollable block under the chart (the chart gets shorter), and the header button collapses it to a 30px strip.
- Selection and navigation: clicking a row marks that fact as current, draws its line heavier and asks the public `goToDate` to bring the event time into view; a timestamp that is not loaded simply cannot be found, so the selection stays and nothing throws. Clicking a line or a tag on the layer updates the same selection first and only then reports the fact through `onStructureEventClick`; a row click is navigation only and does not report. Selection is instance state, is not written to the workspace, and after `setStructureEvents` only the facts that still exist stay selected.
- Workspace stores the facts in a dedicated `structureEvents` field. An import validates that field first and returns `false` before removing the structure layer, indicators or overlays when any event is invalid; an older workspace without the field is treated as having no structure events, like `chartEvents` and the other optional fields. This version stores the facts and their fixed visuals only; layer display preferences belong to a later version.

```ts
chart.setStructureEvents([
  { id: 'bos-1', kind: 'bos', direction: 'bullish', pivotTimestamp: 1700004800000, timestamp: 1700006600000, level: 200, confirmed: true }
])
chart.onStructureEventClick(event => console.log(event.kind, event.level))
```

### setMtfScanResults(results) / getMtfScanResults() / onMtfScanResultClick(callback)
```typescript
(results: MtfScanResult[]) => boolean
() => MtfScanResult[]
(callback: MtfScanResultClickCallback) => () => void
```

Completed multi-timeframe scan rows, rendered read-only by Pro. `MtfScanResult` is a closed and JSON-serializable DTO: `{ id, symbol, timeframe, trend: 'bullish' | 'bearish' | 'neutral', status: 'ready' | 'loading' | 'stale' | 'error', updatedAt }`. `symbol` and `timeframe` are single-line display text owned by the host (at most 32 and 16 characters), and `updatedAt` is the epoch milliseconds of the last completed scan. `trend` is a display-only market direction, not a trade signal, and the freshness of a row is entirely the host's verdict: Pro never turns a row into `stale` from its local clock.

- Atomic replacement: `setMtfScanResults` validates the whole list before replacing it. Any invalid row (empty, over-long or duplicate `id`; blank, multi-line or over-long `symbol`/`timeframe`; unknown enum value; non-finite `updatedAt`; any unknown field such as `score`, `signal` or `stack`) returns `false` and leaves the rows already on screen untouched. An invalid list passed to the constructor throws.
- Read-only: Pro never switches symbol or period, never requests a timeframe, never scrolls to unloaded data and never starts a scan; there is no sorting, searching, editing or per-row refresh. Each row is a native `button`, so a mouse click, Enter and Space all report that row's immutable copy through `onMtfScanResultClick`. The keyboard order is the header collapse button followed by the row buttons.
- Layout: with rows present the scanner renders inside the chart container. In a wide container it is a 248px column on the right and the chart gives up that column instead of being covered; `stale` and `error` rows colour the status word but the word is what carries the meaning. Below a 720px container the scanner docks under the chart as a scrollable block, so the chart gives up height instead of width and the price axis stays visible. The header collapses the panel to a 30px strip, and the chart takes back the rest. An empty list renders nothing and the chart returns to its original size.
- Lifetime: the rows are transient session data. They are not written to the Workspace, and importing a Workspace neither restores, caches nor re-requests them (the current rows are left as they are). The panel creates no timer, does not poll and does not touch `localStorage`; after `destroy()` no node, callback or timer remains. It is absent from `getConvertPictureUrl()` images because that path only renders Canvas.

```ts
chart.setMtfScanResults([
  { id: 'btc-4h', symbol: 'BTCUSDT', timeframe: '4H', trend: 'bullish', status: 'ready', updatedAt: Date.now() }
])
chart.onMtfScanResultClick(result => console.log(result.symbol, result.timeframe, result.trend))
```

### setChartEvents(events) / getChartEvents() / onChartEventClick(callback)
```typescript
(events: ChartEvent[]) => void
() => ChartEvent[]
(callback: ChartEventClickCallback) => () => void
```

Sets or reads host-provided time-scale events. Each item needs a stable `id`, an epoch-milliseconds `timestamp`, an `idea`, `corporate_action`, or `news` type, and a title. Clicking a marker returns the original event; the returned function unsubscribes the callback. Invalid events and duplicate ids are ignored individually. Events are persisted in Workspace, but Pro never fetches news, corporate actions, or other external data.

### ChartSyncGroup
```typescript
const group = new ChartSyncGroup()
group.add(chartA)
group.add(chartB)
group.remove(chartB)
group.destroy()
```

Synchronizes existing Pro instances' symbol, period, and complete visible time range. A source lock prevents feedback loops. DOM layout, datafeeds, and zoom ratios remain host-owned.

The visible range is strictly single-source: the first `add()`ed instance publishes its range and the others receive it; a target's own range events are never written back. The range is the same closed interval with exactly matching timestamps at both ends — pixel width, `barSpace`, and zoom ratio are never copied, so targets of a different width lay out under the existing core constraints. When a target rejects the range because its asynchronous `Datafeed` has not returned data yet, or because of `resetData()`, zooming, or resizing, the coordinator keeps the **latest** pending range per target and retries once for that target alone the next time it reports a visible range. Data arrival therefore converges on its own with "latest source range wins"; a target that keeps rejecting keeps its current range, and nothing guesses the nearest bar, issues extra data requests, or affects other targets. `remove()` drops that instance's pending range; removing the source clears the ranges left by the old source before the existing rule picks the next source. `ChartPro` exposes no destroy lifecycle to subscribe to, so hosts must still call `remove(chart)` or `group.destroy()` before destroying an instance.
+ `datafeed` Data access API implementation

## Chart API
### setOption(option, options?) / getOption()
```typescript
(option: ChartOption, options?: SetChartOptionOptions) => boolean
() => ChartOption
```
Proxies the public core Option API. Title, dataZoom, tooltip, and axisPointer are currently available; success returns `true`, while invalid Option returns `false` and preserves the current value. `getOption()` returns a copy. Pro does not duplicate core rendering or add component editors.

### setTheme(theme)
```typescript
(theme: string) => void
```
Set theme.

### getTheme()
```typescript
() => string
```
Get theme.

### setStyles(styles)
```typescript
(styles: DeepPartial<Styles>) => void
```
Set core chart styles.

### getStyles()
```typescript
() => Styles
```
Get core chart styles.

### setCssVariables(variables)
```typescript
(variables: ProCssVariables) => void
```
Updates Pro UI CSS variables. Use `null` to remove an API-provided override and fall back to the current theme.

### getCssVariables()
```typescript
() => ProCssVariables
```
Gets CSS variables set through the Pro API.

### setLocale(locale)
```typescript
(locale: string) => void
```
Set language.

### getLocale()
```typescript
() => string
```
Get language.

### setTimezone(timezone)
```typescript
(timezone: string) => void
```
Set timezone.

### getTimezone()
```typescript
() => string
```
Get timezone.

### setSymbol(symbol)
```typescript
(symbol: SymbolInfo) => void
```
Set symbol

### getSymbol()
```typescript
() => SymbolInfo
```
Get symbol.

### setPeriod(period)
```typescript
(period: Period) => void
```
Set period.

### getPeriod()
```typescript
() => Period
```
Get period.
