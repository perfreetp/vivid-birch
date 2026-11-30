# 雕版木纹刀痕工作台

给雕版表面生成木纹与刀痕贴图的工具：按版块物理尺寸生成磨损与墨色沉积分布，
技术栈 React 18 + Babylon.js 7 + TypeScript + Vite。

## 运行

```bash
npm install
npm run dev        # 开发，默认 http://localhost:5173
npm run build      # 类型检查 + 生产构建
node scripts/verify-determinism.ts   # 确定性/改尺寸保留契约测试
node scripts/smoke-engine.ts         # 引擎端到端冒烟测试（Vite SSR 加载）
node scripts/perf-check.ts           # 引擎各路径耗时基准
```

## 九个功能与实现位置

| # | 需求 | 实现 |
|---|------|------|
| 1 | 输入长宽厚与木种，生成对应比例木纹底，纹理沿长边 | `engine/layers.ts > buildWoodLayer`：条纹相位由短边坐标 `y` 驱动、沿长边 `x` 漂移；木种预设在 `engine/presets.ts`（樟/梨/黄杨/梓，各自基色、环纹密度、木节率、粗糙度） |
| 2 | 刀痕密度滑块生成凹槽，边缘带毛刺 | `buildAutoGrooves` 按 mm 网格+哈希布刀，`stampGroove` 画平滑凹槽剖面 + 槽口高斯毛刺带 + 刀刃颤纹 |
| 3 | 磨损程度：版角/版边/常印区磨圆亮痕，越靠边越明显 | `buildWearLayer`：边距衰减场取边/角最大值，叠加 fbm 常印区亮斑；颜色在合成时向浅亮木色插值 |
| 4 | 墨色沉积：凹槽底与低洼处加深、凸面留浅，实时预览 | `buildHeightAndInk` 由综合高度场算积墨，凸面 mask 减墨；`compositeColor` 暖黑压色，墨色滑块只重算末层（约 40ms） |
| 5 | 种子锁定整套参数，同种子结果完全一致 | 全程 `hash2/fbm2/mulberry32` 确定性噪声，零 `Math.random`；`verify-determinism.ts` 含黄金值与布局一致性断言 |
| 6 | 改尺寸后手调刀痕留原位，未动区域按新尺寸重排 | 自动刀痕格系相对版块角点（格索引不变→旧刀不变、新格补排）；手调笔触以**物理 mm 坐标**存储，与尺寸无关 |
| 7 | 框选区域单独刷刀痕/擦磨损，旁边显示墨色深浅 | `BabylonViewer` 射线拾取转 mm、动态覆盖层画选区与笔刷圈；App 把选区外的点裁掉；`InkReadout` 实时显示指针墨色、选区均值与均匀度 σ |
| 8 | 贴到试印版样上看与墨线版叠合效果 | `engine/proof.ts`：确定性墨线纹样 + 纸底，本版墨层以 `multiply` 混合，两图层不透明度可调 |
| 9 | 保存参数与手调记录，下次接着改 | `engine/store.ts`：localStorage 按版名存档 + JSON 导入导出；另带 2 分钟静默自动保存 |

## 关键设计

- **坐标一律用物理 mm**：原点在版块中心，x 沿长边、y 沿短边。引擎栅格（长边 768px）只在输出时换算，所有手调记录与网格哈希都活在 mm 空间，因此改尺寸不会挪动已有内容。
- **分层 Float32 场 + 增量缓存**：木纹/刀痕/磨损/高度墨色各自独立成层，`BlockEngine` 记录每个参数影响哪一层。拖墨色滑块只重算末层与三张 Canvas 合成（~44ms），改尺寸才全量重建（~550ms，带进度条）。
- **渲染防过期**：React 侧用递增 token，快速拖滑块时只有最后一次引擎结果会写回贴图。
- **Babylon 交互**：box 顶面 MultiMaterial 贴颜色图并复用为 bump 图产生凹凸；交互模式下相机只接收右/中键，左键留给框选和笔刷；覆盖平面 `isPickable=false` 不挡射线。

## 目录

```
src/engine/    纯 TS 生成引擎（不依赖 Babylon/React，可在 Node 单测）
  rng.ts       确定性 PRNG、哈希、值噪声、fbm
  presets.ts   四种木的材质预设
  layers.ts    木纹/刀痕/磨损/高度/墨色五个场层
  compositor.ts 场→Canvas 合成、增量缓存、墨色采样
  proof.ts     试印墨线版与叠合
  store.ts     localStorage 存档与 JSON 导入导出
src/babylon/   BabylonViewer：3D 渲染、拾取、覆盖层交互
src/components/ 控制面板、墨色读数、试印弹窗、滑块
```
