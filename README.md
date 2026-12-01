# 谷口逆光调光场景工具

浏览器端影视虚拟制片场景工具：视效总监搭景（测绘高程 → 沟谷走向 → 机位 → 分层植被 → 多层体积雾 → 场景底稿），合成师在底稿上拖动太阳光位、逐层出雾浓度、试渲关键帧，两人实时协同且改动互不覆盖。

- **原生 TypeScript + Web Components**（UI 层无框架，Shadow DOM 封装）
- **PlayCanvas Engine 2.24**（WebGPU 优先，自动回退 WebGL2）
- 严格分层：`domain`（纯 TS）→ `state`（纯 TS）→ `engine`（唯一引擎依赖）→ `components`

## 快速开始

```bash
npm install
npm run dev          # http://127.0.0.1:5173
```

双角色协同：同一浏览器再开一个标签页访问同一地址（带相同 `?scene=` 参数），即经 BroadcastChannel 自动组网；`public/collab-harness.html` 提供上下双视图演示宿主。

## 测试

```bash
npm test             # 28 个纯逻辑单测（HLC/LWW/撤销冲突/吸附/射线/导出），无 GL 环境
npm run test:browser # 9 个真实浏览器测试（引擎启动、UI 流程、双视图协同、9000 实例性能门槛）
npm run test:all     # 两者全跑
npm run build        # 严格类型检查 + 生产构建
```

浏览器测试需要本地 dev server 在 5173 运行，并已 `npx playwright install chromium`。

## 架构要点

### 协同与撤销（`src/state`）
- 文档每个**原始字段**带 HLC（混合逻辑时钟），集合用稳定 `id` 的 `Record`，路径细到 `sun.azimuth`、`fogLayers[id].density`。
- 字段级 LWW：光位写 `sun.*`、雾写 `fogLayers.*.density`，路径不相交，天然互不冲掉；同路径并发由 HLC 全序裁决。
- 撤销逐字段时钟守卫：已被协作者改写的字段跳过并在 UI 明示「部分回退」，远程 delta 永不进本地撤销栈；拖拽用 `coalesceKey` 合并为单步。
- `Transport` 抽象：`BroadcastChannelTransport`（多标签页）、`LoopbackTransport`（单测/演示），预留 WebSocket。

### 地形、分析与吸附（`src/domain`，零引擎依赖）
- 统一 `HeightField` 接口：程序化沟谷与导入灰度高程图共用；渲染、射线检测、等高线、坡度、吸附全部复用同一函数。
- 解析 `raycastHeightfield`（不用 PlayCanvas Picker —— WebGPU 下同步拾取不可用）。
- marching squares 等高线 + Douglas–Peucker 简化 + bbox 网格索引；`snapPoint` 纯函数，机位优先于等高线。

### 渲染与性能（`src/engine`）
- 植被按 **物种 × 坡位带** 分桶硬件实例化，`BUFFER_STATIC` 缓冲在光位拖拽期永不重建，整桶 AABB 剔除；9000 实例仅数个 draw call。
- 雾层为贴面半透明薄壳（专用 `Layer` + `SORTMODE_MANUAL` 栈序，`depthWrite/alphaWrite=false`），密度热改不触发材质重编译；光束为加法混合平面，纵轴每帧跟随太阳方向。
- 太阳拖拽全程瞬态：只改光实体朝向、光束朝向与 uniform，零 store/网络写入，松手才提交一条合并命令。
- 关键帧经 `RenderTarget` + `Texture.read()` 异步回读，自实现 PNG 编码，不用 `toDataURL` 同步停顿。

### 交付（`src/export`）
按镜头导出版本化 JSON 包（相机路径关键帧、雾层栈与各层密度、每镜光位快照、坐标约定）+ 关键帧 PNG，fflate 打成 zip。

## 目录

```
src/domain    高程场/等高线/坡度/沟轴/吸附/撒播/HLC（纯 TS，可无头单测）
src/state     文档 schema、Store、撤销、HLC 协同、传输、IndexedDB 持久化
src/engine    PlayCanvas 启动、SceneController 门面、各适配器、拖拽、截图
src/components 原生 Web Components（视口/工具栏/四个面板/时间线/presence）
src/export    纯函数镜头包构建 + zip
src/test      真实浏览器冒烟、双视图协同、性能门槛
```

## 已知边界

- 高程导入支持灰度 PNG（GeoTIFF 仅留接口位）；卫星底图贴图通道已在地形材质预留。
- 体积雾为几何薄壳 + 加法光束方案，非屏幕空间 god-ray 后处理（避免深度预处理链脆弱性，且每层浓度可独立导出）。
- 无头测试走 SwiftShader 软件渲染，帧时门槛放宽；真实 GPU 下通常稳定 60fps。
