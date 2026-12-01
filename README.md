# 沟谷村落测绘图版编排工具

把沟谷村落各院落的平面图、横纵剖面图和尺寸记录编排成测绘成果图版的纯前端工具。
技术栈：**原生 TypeScript + Web Components + Paper.js + Vite**，无前端框架。

## 功能与实现对照

| # | 需求 | 实现位置 |
|---|------|----------|
| 1 | 按院落编号分组导入，自动识别院墙/房屋/踏步图层 | `src/layer/recognize.ts`、`src/io/import.ts` |
| 2 | 沿村道走向的带状布局，自动避让相邻院落标注引线 | `src/layout/band.ts`（OBB + SAT 碰撞松弛） |
| 3 | 村道纵坡箭头、出入口符号随院墙走向旋转 | `src/render/symbols.ts`、`src/render/road.ts` |
| 4 | 剖面按檐口标高/台基高差对齐，平面-剖面引线关联 | `src/layout/metrics.ts`、`src/layout/dimension.ts` |
| 5 | 窄院尺寸自动外移、引线布尔挖孔避让 | `src/layout/dimension.ts` |
| 6 | 拖动图版时剖面/尺寸表成组移动，其他图版让位 | `src/core/store.ts`、`src/render/scene.ts` |
| 7 | 导出再打开，图层分组/引线/孔洞保持可编辑 | `src/io/persist.ts`（结构化 JSON，非位图） |
| 8 | 开间进深数值修改，轮廓与剖面标注同步、局部重排 | `src/core/store.ts#updateHouseDimensions` |
| 9 | 选中村道中心线拉出纵坡分段，坡度标在出入口旁 | `src/layout/slope.ts`、`src/render/scene.ts` |

## 架构分层

```
src/
├── types.ts              领域模型与持久化 Schema（schemaVersion=1）
├── core/
│   ├── geometry.ts       向量/多边形/相交/投影等纯几何
│   ├── emitter.ts        类型化事件
│   └── store.ts          文档状态仓库，所有变更的唯一入口
├── layer/recognize.ts    图层名关键词识别（含优先级）
├── layout/
│   ├── metrics.ts        图版量算、统一高程基准
│   ├── band.ts           带状布局、OBB 碰撞检测与松弛
│   ├── dimension.ts      尺寸外移、引线布尔挖孔、房屋联动
│   └── slope.ts          纵坡分段
├── render/
│   ├── palette.ts        测绘配色/线宽/字号
│   ├── symbols.ts        出入口/剖切/尺寸/坡度/踏步符号
│   ├── sheet.ts          单个院落图版（平面+剖面+尺寸表+引线）
│   ├── road.ts           村道与纵坡渲染
│   └── scene.ts          Paper 场景、视图变换、交互工具
├── components/           四个 Web Components（自定义元素）
├── io/                   导入器与文件持久化
└── data/sample.ts        内置 4 院落示例工程
```

### 关键设计

- **坐标体系**：模型与测绘数据统一用毫米、y 轴向上；Paper.js 是 y 向下，渲染层集中做翻转，业务层不感知。
- **带状布局**：每个图版抽象为带引线避让余量的有向包围盒（OBB），用 SAT 检测重叠，迭代沿道路切线方向推开；手动拖动的图版作为固定障碍参与松弛。
- **布尔挖孔**：引线与房屋多边形、墙厚条带做线段-多边形求交，内部区间作为孔洞，只绘制孔洞外的分段；孔洞区间结构化存进文档。
- **可编辑持久化**：保存的是完整 `SurveyDocument` JSON（图层、引线、孔洞、纵坡、手动位姿），重开经 schema 校验后恢复，而非导出死图。SVG 仅作图形交付。

## 使用

```bash
npm install
npm run dev        # 开发，自动打开 http://localhost:5173
npm run build      # 类型检查 + 生产构建到 dist/
npm run preview    # 预览生产构建
```

启动即载入内置示例（4 个沿弯曲村道分布的院落）。

### 操作

- 单击选中院落图版，按住拖动整组移动，相邻图版自动让位
- 空格 / Shift 平移画布，滚轮缩放
- 切到「纵坡分段」模式，在村道中心线上按住拖出分段，坡度值标在对应院落出入口旁
- 右侧面板修改房屋开间/进深，平面轮廓、关联尺寸、剖面标注同步，图版局部重排
- 「保存成果(JSON)」下载可继续编辑的工程文件，「打开成果」恢复；「导出SVG」出图

## 测试

```bash
npm test                       # 类型检查 + 11 项纯逻辑冒烟测试
npm run test:browser           # 需先 npm run dev；无头 Chrome 跑渲染/端到端/文件往返/鼠标交互
```

浏览器测试用本机 Chrome（puppeteer-core 不下载浏览器），共 22 项断言，覆盖全部 9 个功能的真实链路。
