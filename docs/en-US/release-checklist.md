# v1.x non-trading chart release checklist

This checklist is the unified verification for Advanced Charts alignment slices. It does not claim Trading Platform support.

## Public capabilities

- Workspace skips invalid entries and restores supported symbols, periods, styles, indicators, drawings, price scale, events, and Pro tokens.
- Indicator templates, one comparison series, chart types, price scale, time navigation, event markers, and chart sync use public APIs only.
- `destroy()` is idempotent and permits a new instance in the same container.

## Pre-release commands

```bash
npm test
npm run build
npm run docs:build
npm pack --dry-run
git diff --check
```

## Required browser smoke test

Use the built package rather than `src`: create two instances, set chart type, price scale, events, and CSS token, export/import a workspace, and verify synchronization. Destroy one instance and recreate it in the same container; its Canvas must render again. Empty data and datafeed errors must degrade safely.

## Known limits

This does not promise complete Advanced Charts coverage: context menu, every chart type, production multi-axis/pane controls, replay, alerts, full accessibility, and physical-device testing remain separate slices. Orders, accounts, DOM, and routing are v2+ Trading Platform work.
