# 主题定制
图表内置了`dark`和`light`两种主题，默认是`light`。如果需要定制其它主题，需要完成核心图表的样式定制和css的定制。

## 核心图表的定制
通过api `setStyles(styles)`设置。

## css相关样式
css样式采用css变量控制颜色，具体如下，
```css
.klinecharts-pro {
  /* 亮色主题颜色 */
  --klinecharts-pro-primary-color: #1677ff;
  --klinecharts-pro-hover-background-color: rgba(22, 119, 255, 0.15);
  --klinecharts-pro-background-color: #FFFFFF;
  --klinecharts-pro-popover-background-color: #FFFFFF;
  --klinecharts-pro-text-color: #051441;
  --klinecharts-pro-text-second-color: #76808F;
  --klinecharts-pro-border-color: #ebedf1;
  --klinecharts-pro-selected-color: rgba(22, 119, 255, 0.15);
  --klinecharts-pro-font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}

/* 暗色主题颜色 */
.klinecharts-pro[data-theme="dark"] {
  --klinecharts-pro-hover-background-color: rgba(22, 119, 255, 0.15);
  --klinecharts-pro-background-color: #151517;;
  --klinecharts-pro-popover-background-color: #1c1c1f;;
  --klinecharts-pro-text-color: #F8F8F8;
  --klinecharts-pro-text-second-color: #929AA5;
  --klinecharts-pro-border-color: #292929;
  --klinecharts-pro-font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
```

同样可在创建图表时或运行时通过 API 设置这些已文档化的变量：

```ts
const chart = new KLineChartPro({
  // 其他必填配置...
  cssVariables: { '--klinecharts-pro-primary-color': '#8b5cf6' }
})

chart.setCssVariables({
  '--klinecharts-pro-background-color': '#101010',
  '--klinecharts-pro-font-family': 'ui-monospace, monospace',
  '--klinecharts-pro-primary-color': null
})
```

`setStyles()` 用于 KLineChart Canvas，`setCssVariables()` 用于 Pro DOM UI；二者刻意保持独立。
