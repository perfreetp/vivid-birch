# 流域河网汇流分级着色工具

值班调度用：读入测绘的流向栅格与汇流累积量（本工程内置模拟数据），按 Strahler 分级 + 汇流累积量阈值对全流域河网分级着色，支持险工段联动纵剖面，成果可导出交防汛办（预警底图）与规划院（河道整治底图）。

## 技术栈

- Svelte 4 + Vite 5
- PixiJS 7（WebGL 渲染，3 万条河段单次建批，缩放平移流畅）
- pixi-viewport 5（拖拽 / 滚轮缩放 / 惯性）

> 注意：pixi-viewport 5.1.0 的 peer 依赖指向 @pixi/* v6，与 pixi.js v7 共存会产生两份
> DisplayObject（运行时报 `isInteractive is not a function`）。本工程用
> `.npmrc` 的 `legacy-peer-deps=true` 让 pixi-viewport 复用 pixi.js 的 v7 依赖解决。

## 运行

```bash
npm install
npm run dev        # 开发
npm run build      # 构建到 dist/
npm run preview    # 预览构建产物
node smoke.mjs     # 无头浏览器冒烟测试（需先 npm run preview）
```

## 功能对照

| 需求 | 实现 |
| --- | --- |
| 读入流向栅格 / 汇流累积量 | `src/lib/data.js` 模拟测绘成果：3 万条河段拓扑 + 汇流累积量栅格 + 流向栅格，底图淡晕渲 |
| Strahler 分级定色阶 | 每河段计算 Strahler 级与汇流累积量，默认阈值取各级累积量中位数；干流最重色，逐级变浅（`src/lib/colors.js`） |
| 几万条河段流畅缩放平移 | 每分级一个 `PIXI.Graphics` 批量绘制（5 次 draw call），pixi-viewport 变换在 GPU 完成 |
| 标注不叠团 | 标注放在屏幕空间（不随视口旋转），按分级随缩放逐级显隐，矩形碰撞剔除 |
| 打开先看整条流域 | 启动即 `fitWorld` 全图 |
| 点支流改醒目色 + 流向箭头 | 点击拾取（空间网格索引），选中河段橙色加粗，下游路径半透明橙色至出口，箭头沿流向滚动，汇流点黄色标记 |
| 险工段视图联动 | 左图选中 ⇄ 右侧纵剖面高亮同一河段；两视图缩放各自独立 |
| 拖阈值整网重着色 | 4 个对数滑杆（干流/一/二/三级支流起点），拖动实时重着色（防抖重建） |
| 翻回上一版对比 | 每次调整入历史栈，可"回退上一版"，也可"按住对比上一版"临时查看 |
| 导出 | 离屏重绘全流域 → PNG 图幅（标题 + 着色图 + 图例 + 分级说明）+ TXT 分级说明，分防汛办 / 规划院两种 |

## 目录

```
src/
  App.svelte            布局 / 工具栏 / 阈值滑杆 / 险工段列表
  lib/
    MapView.svelte      PixiJS 地图：河网、标注、高亮、箭头、险工段图层
    ProfileView.svelte  纵剖面（SVG，独立缩放，选中联动）
    Legend.svelte       图例（随阈值实时更新）
    data.js             模拟测绘数据生成（可替换为真实数据解析）
    stores.js           Svelte stores：阈值 / 历史 / 选中 / 视图模式
    colors.js           分级色阶与分类函数
    render.js           河网批量绘制 / 栅格底图
    exportImage.js      PNG + TXT 导出
```
