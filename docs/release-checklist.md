# v1.x 非交易图表发布检查

本清单用于 Advanced Charts 对齐切片的统一验证，不代表 Trading Platform 已实现。

## 公开能力

- Workspace：导入无效项会跳过，已支持的 symbol、period、样式、指标、绘图、价格轴、事件和 Pro token 可恢复。
- 分析能力：指标模板、单个比较序列、图表类型、价格轴、时间导航、事件标记和图表同步均只通过公开 API 使用。
- 生命周期：`destroy()` 可重复调用，随后可在相同容器重新创建实例。

## 发布前命令

```bash
npm test
npm run build
npm run docs:build
npm pack --dry-run
git diff --check
```

## 必须的浏览器冒烟

使用构建产物，而不是 `src`：创建两个 Pro 实例，设置图表类型、价格轴、事件和 CSS token，导出/导入 Workspace，验证同步；销毁其中一个实例并在同一容器重建，确认 Canvas 重新渲染。数据源失败和空数据应安全降级。

## 已知边界

未承诺完整 TradingView Advanced Charts 覆盖：右键菜单、所有图表类型、多轴/多窗格产品化、回放、告警、完全无障碍和真实移动设备矩阵仍需单独切片。订单、账户、DOM 和路由属于 v2+ Trading Platform 范围。
