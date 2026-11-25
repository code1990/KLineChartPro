# Theme customization
The chart has two built-in themes, `dark` and `light`, and the default is `light`. If you need to customize other topics, you need to complete the style customization of the core chart and the customization of the CSS.

## Customization of core chart
Set through the API `setStyles(styles)`.

## CSS related styles
The css style uses css variables to control the color, as follows,
```css
.klinecharts-pro {
  /* Light theme colors */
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

/* Dark theme colors  */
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

The same documented variables can be supplied when creating the chart or changed at runtime:

```ts
const chart = new KLineChartPro({
  // other required options...
  cssVariables: { '--klinecharts-pro-primary-color': '#8b5cf6' }
})

chart.setCssVariables({
  '--klinecharts-pro-background-color': '#101010',
  '--klinecharts-pro-font-family': 'ui-monospace, monospace',
  '--klinecharts-pro-primary-color': null
})
```

`setStyles()` customizes the KLineChart canvas; `setCssVariables()` customizes Pro DOM UI. They are intentionally separate.
