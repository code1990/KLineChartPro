# API

## 创建图表对象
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
+ `container` 容器id或者容器
+ `styles` 核心图表样式
+ `cssVariables` Pro UI 的 CSS 变量覆盖；仅支持文档列出的 `--klinecharts-pro-*` token。
+ `watermark` 水印
+ `theme` 主题
+ `locale` 语言类型
+ `drawingBarVisible` 是否显示画线工具栏
+ `symbol` 标的
+ `period` 当前周期
+ `periods` 所以周期
+ `timezone` 时区
+ `mainIndicators` 主图指标
+ `subIndicators` 副图指标
+ `structureEvents` 宿主提供的 BoS/ChoCH 结构事实；整体校验，任一事件非法时构造函数抛错。详见 `setStructureEvents`。
+ `mtfScanResults` 宿主已完成的多周期扫描结果；整体校验，任一行非法时构造函数抛错。详见 `setMtfScanResults`。
+ `pineScripts` 宿主提供的 Pine v6 指标脚本声明；整体校验，任一脚本非法时构造函数抛错。详见 `setPineScripts`。
+ `pineScriptMarketData` 图表级的 `request.security` 离线数据（raw JSON）；非法时构造函数抛错。详见 `setPineScriptMarketData`。
+ `datafeed` 行情数据源。切换 `symbol`/`period`、触发内部数据重置的公开操作或 `destroy()` 时 Pro 会先调用 `unsubscribe()`；此后数据源再通过旧回调推送的 bar（包括迟到的一次）会被忽略，既不写入当前图表也不评估告警，因此无需额外的取消令牌。
+ `exportIndicatorTemplates()` 导出当前已存在指标的模板列表。模板仅包含名称、计算参数、可见状态和主图/副图位置，可直接 JSON 序列化。
+ `applyIndicatorTemplate(template)` 将模板应用到当前图表中同名、同位置的已存在指标；成功返回 `true`，指标不存在或模板无效时返回 `false`。

```ts
const template = chart.exportIndicatorTemplates().find(item => item.name === 'MA')
if (template) {
  chart.applyIndicatorTemplate(template)
}
```

首版不会自动创建缺失指标，也不保存模板；应用模板前请先通过 Pro 指标面板创建对应指标。

+ `getDrawingObjects()` 获取当前绘图对象的安全展示字段：`id`、`name`、`paneId`、`visible`、`lock`。
+ `setSeriesStyle(target, style)` 为单个线型指标或已完成线型绘图编辑最小样式。`target` 用 `{ kind: 'indicator' | 'overlay', id? }` 定位，指标也可按唯一 `name` 定位；`style` 只接受可 JSON 序列化的 `{ color?, size?, style?, visible? }`：`color` 为 `#rgb`/`#rrggbb` 或具名色，`size` 为 1–20 的有限数值，`style` 为 `solid`/`dashed`，`visible` 为布尔。不支持的图形、未知或非法字段返回 `false` 且不改动图表；编辑只经核心公开 override API 应用，并从真实指标/覆盖物回读。设置面板仅为这些可验证目标提供同一组控件。
+ `setDrawingObjectVisible(id, visible)` 设置单个绘图对象的显示状态。
+ `setDrawingObjectLocked(id, lock)` 设置单个绘图对象的锁定状态。
+ `removeDrawingObject(id)` 删除单个绘图对象。后三个方法均返回操作是否成功。

```ts
const [drawing] = chart.getDrawingObjects()
if (drawing) {
  chart.setDrawingObjectVisible(drawing.id, false)
  chart.setDrawingObjectLocked(drawing.id, true)
  chart.removeDrawingObject(drawing.id)
}
```

绘图栏的 `☷` 按钮可打开同样的对象列表。已完成且未锁定的绘图对象可右键打开菜单，执行显示/隐藏、锁定/解锁或删除；锁定后请通过对象列表解锁。暂不包含对象复制、排序、撤销/重做或跨图表同步。

+ `option` 可在创建时传入 `ChartOption`（当前支持的可序列化核心 Option 子集）：单 `title`、索引范围 `dataZoom`、`tooltip.show` 和 `axisPointer.show/horizontal/vertical`。title 默认隐藏；未配置 Option 不会改变既有 Pro 页面。

### exportWorkspace()
```typescript
() => Workspace
```
导出可 JSON 序列化的 v1 工作区，包含 symbol、period、主题、语言、时区、图表样式、Pro CSS 变量、已完成指标和已完成绘图。
如果核心 Option 非空，也会包含可序列化的 `option`（例如 title）；旧工作区缺失该字段时导入会清空当前核心 Option。非法 Option 不会进入核心，且导入回退为空 Option。

### destroy()
```typescript
() => void
```
销毁 Pro 实例及其核心图表资源。此方法可重复调用；销毁后可在同一个容器中创建新的 `KLineChartPro` 实例。

### importWorkspace(workspace)
```typescript
(workspace: unknown) => boolean
```
校验并恢复 v1 工作区。根对象无效时返回 `false`；无效指标或绘图会被跳过，其他有效状态仍会恢复。v1 不保存 Datafeed、回调、内部 ID、未完成绘图、云端存储或多图布局。

### addComparison(symbol, options)
```typescript
(symbol: SymbolInfo, options?: ComparisonSeriesOptions) => Promise<boolean>
```
加载并叠加一个副标价格对比线。副标以首个共同时间点归一化到主标价格轴；最多五条，ticker 不可重复且不能等于主标。返回 `false` 表示主数据尚未加载、标的无共同时间点、数据请求失败、ticker 无效/重复或已达上限。

### getComparisons() / setComparisonVisible(ticker, visible) / removeComparison(ticker)
获取、显示/隐藏或移除指定 ticker 的对比线。比较配置会保存到 Workspace，导入后待主图 init 数据可用时异步恢复；失败项跳过，不影响其他工作区状态。切换主标或周期仍会移除全部对比线。兼容保留 `getComparison()`、`setComparisonVisible(visible)` 和 `removeComparison()`，它们操作最早添加的一条。

### getVisibleTimeRange() / setVisibleTimeRange(range) / goToDate(timestamp)
```typescript
() => VisibleTimeRange | null
(range: VisibleTimeRange) => boolean
(timestamp: number) => boolean
```
获取当前可见的首尾 bar 时间戳，设置精确的已加载可见范围，或定位到已加载数据中最接近的时间点。空数据或无效时间戳时，设置与跳转返回 `false`。

### setDateRange({ from, to })
```typescript
(range: DateRange) => Promise<boolean>
```
按 epoch 毫秒加载并定位一个明确的日期范围。范围已经在内存中时仅定位；否则通过既有 `Datafeed.getHistoryKLineData()` 和核心公开 `resetData()` 重载。无效范围、空数据或数据源失败返回 `false`；不会推断交易日历或休市日。

### startReplay(config) / playReplay() / pauseReplay() / seekReplay(timestamp) / stopReplay() / getReplayState()
```typescript
(config: ReplayConfig) => Promise<boolean>
() => boolean
() => boolean
(timestamp: number) => boolean
() => void
() => ReplayState
```
以 Datafeed 返回的有限历史范围做本地缓存回放。开始后停在 `paused`，播放按 `speed` 逐根推进，完成后为 `ended`；停止会清缓存并恢复普通实时订阅。回放期间不注册实时 bar。`seekReplay` 仅在 `paused` 或 `ended` 时定位到不早于目标时间的第一根缓存 bar，并保持暂停；它不触发告警，也不清除告警去重记录。Workspace 只保存配置和 cursor，导入后始终为 `paused`，不会自动请求或播放。

### setAlertRules(rules) / getAlertRules() / onAlert(callback)
```typescript
(rules: AlertRule[]) => void
() => AlertRule[]
(callback: (event: AlertEvent) => void) => () => void
```
首版只支持 close 价格 `crossUp`、`crossDown`。首个值仅建立基准；同一规则和时间戳至多触发一次。触发只调用宿主本地回调，不发送通知或网络请求。

### getBarCountdown()
```typescript
() => Promise<number | null>
```
返回当前 bar 距 Datafeed 明确给出的收盘 epoch milliseconds 的剩余毫秒；Datafeed 未实现 `getBarCloseTime()` 时返回 `null`，不会根据周期或本地时钟猜测交易时段。

### setChartType(type) / getChartType()
```typescript
(type: ChartType) => void
() => ChartType
```

切换或读取主图类型：`candlestick`、`bar`、`hlc_bars`、`high_low`、`hlc_area`、`area`、`line`、`line_with_markers`、`step_line`、`baseline`、`column`、`hollow_candles`。`line_with_markers` 在折线的每个可见有效点绘制实心圆 marker，marker 复用 `candle.area.point.color` 与受 bar 间距裁剪的 `candle.area.point.radius`，不启用末价波纹。`step_line` 按阶梯路径绘制：价格从上一根到当前 bar 的时间点保持前值（水平段），并在当前 bar 时间点跳变到当前值（垂直段）；它忽略 `candle.area.smooth`，不填充面积、不绘制每点 marker，沿用普通 `line` 的末价 point/ripple。两种类型只改变核心渲染样式，不转换 OHLC 数据；Workspace 通过核心 `styles.candle.type` 自动恢复。

`hlc_bars` 对应核心 `styles.candle.type = 'hlc'`：每根 bar 只绘制从 `high` 到 `low` 的垂直线和从中心向右的 `close` 短横线，不绘制 `open` 左横线，也不绘制实体。颜色沿用核心既有 `CandleBarColor` 与 `compareRule`（默认 `current_open`）口径，`open` 只作为颜色比较的输入而不参与绘制；`high`、`low`、`close` 仍完整参与价格轴范围、tooltip、crosshair、导出与实时最后 bar 更新。该类型只改变渲染样式，不转换数据，也不新增样式字段；Workspace 通过核心 `styles.candle.type` 自动恢复。

`high_low` 对应核心同名的 `styles.candle.type = 'high_low'`：每根 bar 只绘制从 `high` 到 `low` 的垂直线，不绘制 `open`/`close` 横线，也不绘制实体，因此不会与 `ohlc` 或 `hlc_bars` 混淆。线条复用 `candle.bar` 的 wick 颜色，与 `hlc_bars` 的高低价线同源，两者切换只差一条 `close` 短横线；颜色仍由既有 `compareRule` 决定，`open`/`close` 只作为颜色输入。`high`、`low` 决定价格轴范围，tooltip、crosshair、导出与实时更新不变。该类型只改变渲染样式，不转换数据，也不新增样式字段；Workspace 通过核心 `styles.candle.type` 自动恢复。

`hlc_area` 对应核心同名的 `styles.candle.type = 'hlc_area'`：每一段连续有效 bar 绘制 high-low 区间带（`high` 为上边界、`low` 为下边界、两者之间填充），再在其上绘制 `close` 折线，绝不填充到价格轴基线。`high`、`low`、`close` 必须均为有限数值且 `low ≤ close ≤ high`，否则该 bar 是断点：不跨缺口连线、不猜最近值、不以零补齐；两侧都被断点隔开的孤立单根 bar 带宽为 0，不额外补画竖线。区间带由 `candle.hlcArea.rangeColor`（不透明边界）与 `candle.hlcArea.rangeFillColor`（半透明填充）控制，`close` 折线复用 `candle.area.lineColor` 与 `candle.area.lineSize`。该类型固定直线，忽略 `candle.area.smooth`，不绘制每点 marker 或末价波纹；价格轴按完整有效 `high`/`low` 取值，tooltip 与 crosshair 仍报告原始 OHLC，数据不派生也不覆盖，最后价线仍按 `close` 工作。该类型只改变同一份 OHLC 的 Canvas 表现，Workspace 通过核心 `styles.candle.type` 与 `styles.candle.hlcArea` 自动恢复。

`hollow_candles` 是 Pro 的命名预设，不是新的核心 `CandleType`：调用时一次性写入 `styles.candle.type = 'candle_up_stroke'` 与 `styles.candle.bar.compareRule = 'previous_close'` 两个字段。上涨（`close > open`）实体空心，收平或下跌实体实心；颜色由本根 `close` 相对前一根 `close` 的涨、跌、平决定，首根没有前收价时沿用核心自身的 `close` 回退为无变化色。两个字段必须同时生效才会被识别：直接通过 `setStyles()` 或设置面板修改其中任一字段后，`getChartType()` 从完整的 `getStyles()` 结果重新判定并回退，不会对半预设或普通 `candle_up_stroke` 宣称该类型；切出预设时同时恢复默认比较规则，避免把前收比较规则残留到普通蜡烛类型。Workspace 不新增字段，导出的是完整核心 `styles`，导入后同样从完整 styles 判定预设。该预设只组合已有核心样式，不改动 OHLC、时间轴、价格轴、tooltip、crosshair、指标、绘图、导出或核心包产物。

### setPriceScale(options) / getPriceScale()
```typescript
(options: Partial<PriceScaleOptions>) => void
() => PriceScaleOptions
```

设置或读取主图价格轴。`mode` 支持 `normal`、`percentage`、`logarithm`、`indexed`；`indexed` 以当前可见范围第一根主图 K 线 close 为基准显示 `100 * price / base`（基准根显示 `100.00`，价格翻倍显示 `200.00`，不带 `%`），可见起点或实时 close 变化后随之重算；无有效基准时核心原子拒绝该次切换，Pro 状态保持不变。`inverted` 反转价格轴；`locked` 仅禁止价格轴缩放/拖动，不会暂停数据、指标或时间轴。Workspace 导出会保存此状态；旧 Workspace 或不支持 `indexed` 的旧 Core 缺失该模式时安全回退到 normal、未反转、未锁定。

### getPriceScales() / setAxisPriceScale(target, options)
```typescript
() => AxisPriceScale[]
(target: { paneId: string, axisId: string }, options: Partial<PriceScaleOptions>) => boolean
```

读取或设置核心实际存在的指定 Y 轴。`AxisPriceScale` 包含稳定的 `paneId`、`axisId` 和同一组 mode/inverted/locked 字段；不存在的目标返回 `false` 且不会修改其他轴。Workspace 会保存这些轴状态；旧 Workspace 仍只恢复主图价格轴。

### setPineScripts(declarations) / getPineScripts() / getPineScriptStatuses()
```typescript
(declarations: PineScriptDeclaration[]) => boolean
() => PineScriptDeclaration[]
() => PineScriptStatus[]
```

声明宿主提供的 Pine v6 指标脚本。`PineScriptDeclaration` 是纯 JSON 的 `{ id, languageVersion: 6, source, visible }`，`source` 是 v6 源文本，由解释器在 Worker 内解析并逐 bar 执行。可用的语法与函数以 `pine-script-ts` 的白名单为准；未支持的写法在解析或执行期变成诊断，不做降级，也不回退主线程。

- 限制：最多 4 条；`id` 为 1–64 位 `A-Z a-z 0-9 _ -` 且不可重复；`source` 不超过 16 KiB（UTF-8 字节）；`languageVersion` 只接受 `6`。单次计算最多 2 000 根 bar、128 条语句、32 个 `plot`，墙钟预算 1 秒；任一超限都只让该脚本变成 `error`。
- 原子替换：没有单项追加 API。`setPineScripts` 先整体校验，成功才替换全部脚本并返回 `true`；任一脚本非法时返回 `false`，图表、Worker 和状态都不变。
- 注册键：内部注册名由固定前缀、语言版本、`id` 和 `source` 的内容指纹组成，图例显示 `Pine: <标题>`。同一 `id` 换源码会得到新的注册键，旧线不会被新脚本复用。
- 执行：每个图表实例、每个脚本各一个 module Worker，不共享、不 `eval`；请求按代次作废，迟到的结果不会画到新状态上。脚本指标不是用户指标：没有 Pro 提示栏按钮，不进入 `exportIndicatorTemplates()` 或 Workspace 的 `indicators`，也不支持样式编辑。
- `getPineScriptStatuses()` 返回可序列化状态 `{ id, state: 'ready' | 'loading' | 'error', code?, message?, line?, column? }`，不暴露 Worker、Promise、AST、bar 或堆栈。一个脚本失败只影响它自己。

```ts
chart.setPineScripts([
  { id: 'fast', languageVersion: 6, source: '//@version=6\nindicator("EMA 9")\nplot(ta.ema(close, 9))\n', visible: true }
])
chart.getPineScriptStatuses() // [{ id: 'fast', state: 'ready' }]
```

#### 视觉输出：`hline`、`line` 与 `label`

除 `plot` 之外，脚本还能返回一组 `visuals`。Pro 不把它们画成指标 figure，而是画进每个脚本一条的私有 overlay 组（`__pro_pine_visual:<token>`，`lock: true`）：

- `hline(price[, title])` 画成一条虚线价位，颜色 `#9AA4B2`，标题画在线的左上角。`price` 必须是跨 bar 不变的有限数字；`na` 和逐 bar 变化都被拒绝。
- `line` 由 `line.new(x1, y1, x2, y2)` 创建、`line.set_xy1`/`line.set_xy2` 移动、`line.delete` 删除，run 结束时只输出仍存活的线段快照，画成同色实线。`x` 是 `bar_index`（等于 Core 的 `dataIndex`），可负，最多超前当前 bar 500 根；`y` 必须是有限价格。一次 run 最多 64 条存活线，第 65 条让整次 run 失败（`E_RESOURCE_LIMIT`）而不是静默丢弃。注意顶层 `line.new` 每根 bar 都会执行一次，长图上确实会撞到这个上限，需要 `var` 或条件守卫。
- `label` 由 `label.new(x, y, text)` 创建、`label.delete(id)` 删除，run 结束时只输出仍存活的文字锚点快照，画成同色实线之外的第三种私有 overlay（`__pro_pine_label`）：一个点在 K 线之上 4 像素处显示文本，居中、底部对齐、字号 10、颜色同 `#9AA4B2`。`x` 是 `bar_index`（等于 Core 的 `dataIndex`），可负，最多超前当前 bar 500 根；`y` 必须是有限价格；`text` 必须是非空字符串——空串会让整次 run 失败（`E_LABEL_TEXT`），因为它看不见却仍占一个槽位。一次 run 最多 64 个存活 label，与 64 条线的上限互不挪用；重复 `label.delete` 是幂等的 no-op。脚本可以用 `label.set_xy(id, x, y)` 与 `label.set_text(id, text)` 在后续 bar 改写同一个锚点：更新只改快照里既有的 `{ x, y, text }`，不新增条目、不改顺序，所以 Pro 画出来的永远是最后那个值，不会保留旧位置或旧文字。脚本还可以用 `label.get_x(id)`、`label.get_y(id)`、`label.get_text(id)` 读回锚点当前的 bar 序号、价格与文字：三者只读、返回标量，不新增条目也不改快照，所以读到的永远是 Pro 这一帧画出来的那个值——拿它做条件或再画一条 `plot`，两者不会互相漂移。读一个已删除的锚点报 `E_LABEL_DELETED`。Pro 不自动避让、不重排边缘、不裁剪文本，也不把文本当 HTML/Markdown 解析。
- 每次成功计算都整层重建：源码换掉、脚本被移除或计算失败时，上一层不留残影；失败的结果也没有半份 `visuals`。
- 这一层是派生物，不是用户绘图：它不出现在 `getDrawingObjects()`、`exportDrawingObjects()` 或 `exportWorkspace().overlays` 里，导入 Workspace 时伪造的私有组覆盖物同样会被丢弃。颜色、线宽与线型目前固定且不可编辑；线也不参与价格轴自动缩放，落在 K 线区间之外的端点只是看不见。

Workspace 通过 `pineScripts` 字段保存这些声明（含源文本）。源文本属于用户主动导出的配置数据，Pro 不会把它写进日志、事件或截图。导入时先整体校验该字段，任一脚本非法即在删除指标/覆盖物或停止回放之前返回 `false`；旧 Workspace 的 `pineLikeScripts`（v1）字段会被一次性改写为 v6 声明，没有等价写法的脚本保留原文并以 `error` 状态呈现，不会静默消失。

### setPineScriptMarketData(input)

```typescript
(input: PineScriptMarketDataInput | undefined) => boolean
```

把图表级的离线行情交给脚本 Worker，让 `request.security(symbol, "1D", ...)` 能真正运行。`PineScriptMarketDataInput` 是 `{ marketDataBundle, dailyMarketData? }`，两者都是 **raw JSON**：即传给 `createMarketDataBundle()` / `readDailyBundle()` 的那份对象，而不是它们返回的对象。

- **为什么必须 raw JSON**：这两个工厂会补上 `timeframeMs`、`barCount`、`firstTimestamp`、`lastTimestamp`、`hash` 等派生字段，而它们自己的读取器又会拒绝这些字段。把工厂输出交回来的宿主会在 Worker 里收到 `E_CONTEXT_SHAPE` / `E_DAILY_SHAPE`，离真正出错的地方很远。Pro 因此在边界上直接拒绝，错误码 `E_MARKET_DATA_RAW`，消息点名具体字段并提示传 raw JSON。Pro 不会替宿主剥掉这些字段。
- **校验范围**：Pro 只判断"能不能安全送进 Worker"——顶层与各层键集、`schemaVersion === 1`、`closedThrough` 为非负安全整数、`symbol`/`timeframe` 非空、`bars` 非空数组，以及拒绝函数、Symbol、循环引用、类实例、`NaN`/`Infinity`、`BigInt`、数组空洞、符号键与非枚举属性。价格区间、bar 时间、session 几何、日历一致性与 hash 仍由 Worker 内的解释器判定；Pro 不复制第二套语义校验，避免两套校验器漂移。
- **原子性**：构造参数非法时，构造函数在挂载前抛错（`Invalid pineScriptMarketData: …`）；`setPineScriptMarketData()` 收到非法值时返回 `false`，运行时数据、脚本、状态和已画图层都不变。传 `undefined` 表示清除：带 `request.security` 的脚本随即变成 `error`（`E_REQUEST_CONTEXT`），不会保留一条来自旧数据的线。
- **克隆与冻结**：合法输入在构造/设置时深拷贝一次并逐层冻结，`-0` 归一为 `0`，值为 `undefined` 的属性按 JSON 语义省略。宿主之后修改原对象不会改变运行结果。
- **`primary` 必须与图表 bars 对齐**：`marketDataBundle.primary` 是分钟级 primary，必须与图表当前的 symbol、周期和逐根 `timestamp` 一致；日线/周线图表不能直接当 primary。不一致时解释器以 `E_REQUEST_CONTEXT` 拒绝，脚本进入 `error`；Pro 不回退、不补 bar、不聚合。图表新增 bar、切换周期或回放改变 bars 后，宿主必须重新调用 `setPineScriptMarketData()`。
- **probe 是合成的**：脚本先在两根合成 1 分钟 bar 上发现 `plot` 槽位（只为了知道图例标题）。这两根用的 bundle 是 Pro 自己拼的，与真实日线不相交，因此不会读到任何未来值；真实计算仍用图表 bars 和宿主原始数据。
- **不进 Workspace**：数据不写入 `PineScriptDeclaration`、`exportWorkspace()`、事件或截图。导入 Workspace 只替换脚本，宿主需要重新提供数据。
- **不包含**：`1W`/`1M`、盘中或实时日线、跨市场请求、由 Pro 把分钟聚合成日线，以及任何网络或 provider 访问。

```typescript
const chart = new KLineChartPro({
  container: 'chart', symbol, period, datafeed,
  pineScripts: [{
    id: 'daily', languageVersion: 6, visible: true,
    source: '//@version=6\nindicator("Daily close")\nplot(request.security("600000.SH", "1D", close), "d")\n'
  }],
  // raw JSON：primary 与图表 bars 逐根一致，日线通过 calendarId 与快照联结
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

// 图表 bars 变化后重新提供；传 undefined 清除
chart.setPineScriptMarketData(nextInput) // false 表示输入非法，状态不变
```

### 脚本状态面板

图表容器内有一个只读的脚本状态面板：没有任何声明时不渲染；有声明时按声明顺序逐行显示 `id` 与 `loading`、`ready` 或 `error`。它是运行反馈，不是第二套图例：脚本线的名称、颜色与显隐仍由核心图例（Canvas）负责，面板不复制、不覆盖，也不新增颜色或持久化字段。

面板只读取 `getPineScripts()` 和 `getPineScriptStatuses()` 的可序列化返回值，因此不可能显示 Worker、Promise、AST、bar 或堆栈。状态 API 目前是轮询模型，面板在有脚本时以固定间隔（250 毫秒）回读一次完整状态列表，并在脚本被全部移除或图表销毁时停止；因此状态最多滞后一个间隔。宿主若需要即时通知而不是界面反馈，应另行评审公开订阅 API，本版不提供。

错误行只显示稳定错误码与已有的行/列位置（例如 `E_UNAVAILABLE`、`E_DECLARATION_PARSE 2:7`），不显示脚本文本、标题、AST 或任何 bar 数据。面板是 `pointer-events: none` 的浮层，不会拦截图表的拖动、滚轮或点击。它也不进入 Workspace、`getConvertPictureUrl()` 导出的图片或任何事件，因为导出只包含 Canvas。面板不提供单条脚本的显隐开关：唯一写入入口仍是完整列表原子替换的 `setPineScripts()`。

### setStructureEvents(events) / getStructureEvents() / onStructureEventClick(callback)
```typescript
(events: StructureEvent[]) => boolean
() => StructureEvent[]
(callback: StructureEventClickCallback) => () => void
```

由宿主提供、Pro 只读渲染的 BoS/ChoCH 结构事件。`StructureEvent` 是闭集合并可 JSON 序列化的 DTO：`{ id, kind: 'bos' | 'choch', direction: 'bullish' | 'bearish', pivotTimestamp, timestamp, level, confirmed }`。`pivotTimestamp` 是被突破的结构点，`timestamp` 是识别/确认发生点，二者不可颠倒（要求 `pivotTimestamp <= timestamp`）；`level` 必须是有限价格，`confirmed` 必须是显式布尔值。它不是分析结果的容器：样式、回调、HTML、公式、行情数组、脚本文本或任何多余字段都会使整表被拒绝。

- 原子替换：`setStructureEvents` 先整体校验再替换整个私有图层。任一条非法（`id` 为空、超长或重复，枚举未知，时间或价格非有限，`pivotTimestamp` 晚于 `timestamp`，`confirmed` 不是布尔）都会返回 `false`，已有的线与标签、事件列表和 Workspace 都不变。构造函数传入非法列表会直接抛错。
- 渲染：每条事实画一条从 `pivotTimestamp/level` 到 `timestamp/level` 的水平结构线，并在右端上方标一个标签。标签文本由 Pro 固定派生：`BoS` 或 `ChoCH`，加 `▲`/`▼` 表示方向，未确认时补 `?`；多空使用固定颜色（多 `#089981`、空 `#F23645`），未确认为固定虚线、确认后为实线。宿主不能自定义颜色、线型、标签或箭头。
- 只读：图层使用私有 group 与锁定 overlay，不能拖动、编辑、删除，也不会出现在设置面板的样式目标里；它不进入 `getDrawingObjects()`、`exportDrawingObjects()` 或 Workspace 的 `overlays`。点击线与标签都会通过 `onStructureEventClick` 回传该事实的不可变副本；Pro 不修改事件，也不从图形反推算法结论。
- 数据范围：`pivotTimestamp` 与 `timestamp` 应落在当前已加载的 bar 时间范围内；超出范围时核心按周期外推，线可能落在可视区之外。
- 列表与筛选：只要有事件，容器内就出现一个只读列表，按 `timestamp` 倒序列出标签、方向、确认状态、价位与时间。三组多选筛选（`kind`、`direction`、`confirmed`/`provisional`）只决定列表显示哪些行、图层把哪些线弱化，不删除、重算或改写任何事实；把某一组全部取消即“什么都不显示”，此时列表给出明确的空结果提示。筛选是实例内状态，不写入 Workspace。列表与 MTF 扫描器一样让出空间而不是覆盖图表：容器宽度 ≥ 1024px 时是左侧 288px 一列（图表变窄），更窄时改为图表下方的可滚动块（图表变矮），头部按钮可收起为 30px 条带。
- 选中与定位：点击列表行会把该事实标记为当前选中、把对应结构线加粗，并通过公开的 `goToDate` 尝试把图表移到事件时间；时间未加载时定位安全失败，选中状态保留。点击图层上的线或标签同样会更新这条选中状态，然后才照常触发 `onStructureEventClick`；列表行点击只是导航，不触发该回调。选中是实例内状态，不写入 Workspace，`setStructureEvents` 替换列表后只有仍存在的事件保留选中。
- Workspace 通过独立的 `structureEvents` 字段保存这些事实。导入时先整体校验该字段，任一事件非法即在删除结构层、指标或覆盖物之前返回 `false`；旧 Workspace 没有该字段按“没有结构事件”处理，与 `chartEvents` 等字段一致。本版只保存事实及其既定视觉，图层显示偏好留给后续版本。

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

宿主已完成的多周期扫描结果，由 Pro 只读展示。`MtfScanResult` 是闭集合并可 JSON 序列化的 DTO：`{ id, symbol, timeframe, trend: 'bullish' | 'bearish' | 'neutral', status: 'ready' | 'loading' | 'stale' | 'error', updatedAt }`。`symbol` 与 `timeframe` 是宿主自定的单行显示文本（分别最多 32 与 16 字符），`updatedAt` 是最后一次扫描完成的 epoch 毫秒。`trend` 只是展示性的市场方向，不是买卖建议；`status` 是否过期完全由宿主判定，Pro 不会按本地时钟把任何一行改成 `stale`。

- 原子替换：`setMtfScanResults` 先整体校验再替换整个列表。任一行非法（`id` 为空、超长或重复，`symbol`/`timeframe` 为空、含换行或超长，枚举未知，`updatedAt` 非有限数，含未知字段如 `score`、`signal`、`stack`）都会返回 `false`，已展示的行不变。构造函数传入非法列表会直接抛错。
- 只读：Pro 不切换 symbol/period、不请求 timeframe、不定位未加载的数据、不发起扫描，也不提供排序、搜索、编辑或单行刷新。每行是一个原生 `button`，鼠标点击、Enter 与 Space 都通过 `onMtfScanResultClick` 回传该行的不可变副本；接入键盘焦点顺序的是面板头部的收起按钮与各行按钮。
- 布局：有结果时渲染在图表容器内。宽容器下是右侧一列（248px），图表让出这一列而不是被覆盖，`stale`/`error` 行的状态文字同时带颜色但与文字一致；容器宽度小于 720px 时改为图表下方的可滚动块，图表让出高度而不是宽度，价格轴始终可见。面板头部可收起为 30px 高的条带，图表相应让出高度。空列表不渲染任何节点，图表恢复原尺寸。
- 生命周期：结果属于当前会话的瞬时数据，不写入 Workspace，也不因导入而被恢复、缓存或重新请求（导入 Workspace 不改变当前行）。面板不创建定时器、不轮询、不写 `localStorage`，`destroy()` 后没有节点、回调或计时器残留。它也不进入 `getConvertPictureUrl()` 导出的图片，因为导出只包含 Canvas。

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

设置或读取宿主提供的时间轴事件；每项需要稳定 `id`、epoch milliseconds `timestamp`、`idea` / `corporate_action` / `news` 类型和标题。点击标记时回调返回原始事件；返回的函数用于取消监听。无效或重复 ID 的事件逐项忽略。事件会保存到 Workspace，但 Pro 不抓取新闻、公司行为或其他外部数据。

### ChartSyncGroup
```typescript
const group = new ChartSyncGroup()
group.add(chartA)
group.add(chartB)
group.remove(chartB)
group.destroy()
```

同步已有 Pro 实例的 symbol、period 和完整可见时间范围；协调器带来源锁以避免循环。DOM 布局、数据源和缩放比例仍由宿主控制。

可见范围固定为单源：首个 `add()` 的实例发布范围，其余实例接收，目标自身的范围事件不会回写。范围语义是两端 timestamp 精确相同的闭区间，不复制像素宽度、`barSpace` 或缩放比例；不同宽度的目标按核心既有约束自行布局。目标因异步 `Datafeed` 尚未返回数据、`resetData()`、缩放或尺寸变更而拒绝该范围时，协调器按目标保存**最后一次**待应用范围，并在该目标下一次报告可见范围时只对自身重试一次，因此数据到达后会自动收敛且"最新源范围胜出"；目标始终拒绝时保持其当前范围，不猜测最近 bar、不触发额外数据请求，也不影响其他目标。`remove()` 会删除该实例的待应用范围；源被移除时清空旧源留下的待应用范围，再按既有规则选取下一个源。`ChartPro` 没有可订阅的销毁生命周期，实例销毁前仍须由宿主调用 `remove(chart)` 或 `group.destroy()`。
+ `datafeed` 数据接入api实现

## 图表API
### setOption(option, options?) / getOption()
```typescript
(option: ChartOption, options?: SetChartOptionOptions) => boolean
() => ChartOption
```
透传核心公开 Option API。当前可用 title、dataZoom、tooltip 和 axisPointer；成功返回 `true`，非法 Option 返回 `false` 且保持原值。`getOption()` 返回副本。Pro 不复制核心渲染，也不提供这些组件的编辑面板。

### setTheme(theme)
```typescript
(theme: string) => void
```
设置主题

### getTheme()
```typescript
() => string
```
获取主题

### setStyles(styles)
```typescript
(styles: DeepPartial<Styles>) => void
```
设置核心图表样式

### getStyles()
```typescript
() => Styles
```
获取核心图表样式

### setCssVariables(variables)
```typescript
(variables: ProCssVariables) => void
```
设置 Pro UI 的 CSS 变量。传入 `null` 会删除通过 API 设置的覆盖，回退到当前主题。

### getCssVariables()
```typescript
() => ProCssVariables
```
获取通过 Pro API 设置的 CSS 变量。

### setLocale(locale)
```typescript
(locale: string) => void
```
设置语言

### getLocale()
```typescript
() => string
```
获取语言

### setTimezone(timezone)
```typescript
(timezone: string) => void
```
设置时区

### getTimezone()
```typescript
() => string
```
获取时区

### setSymbol(symbol)
```typescript
(symbol: SymbolInfo) => void
```
设置标的

### getSymbol()
```typescript
() => SymbolInfo
```
获取标的

### setPeriod(period)
```typescript
(period: Period) => void
```
设置周期

### getPeriod()
```typescript
() => Period
```
获取周期
