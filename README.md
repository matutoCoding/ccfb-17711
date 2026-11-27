# 水转印包覆推演系统

浏览器内运行的水转印膜变形、应变检查与工艺归档原型。技术栈为 **TypeScript + React + Vite + WebGL2 + IndexedDB**，三维渲染使用 Three.js。

## 启动

```bash
npm install
npm run dev
```

打开终端输出的 <http://127.0.0.1:5173/>。

生产构建：

```bash
npm run build
npm run preview
```

确定性与几何核心测试：

```bash
npm test
```

## 页面

1. **工件库**：内置弧面车门把手、带凹槽中控面板；支持 OBJ/STL 导入、自动居中归一、外向射线外观面识别、凹边检测和 BVH 统计。
2. **花纹膜库**：程序化碳纤维、木纹、迷彩、大理石；膜厚、延展率、花纹密度、粗糙度、清漆和各向异性高光可调。
3. **浸入工艺**：浸入角、方位角、速度、活化剂喷量、水温、膜边余量和性能档位；时间轴可逐帧写入/修改工件六自由度姿态关键帧。
4. **包覆推演**：WebGL2 浮点纹理上的质点弹簧积分，CPU BVH 最近表面/连续边/三角形投影防穿透；输出覆盖率、应变场、褶/泡/撕裂报警和确定性哈希。支持最多四个浸入角度并排对比。
5. **纹理检查**：应变映射回原始膜 UV，叠加花纹、网格和报警位置；可按撕裂、扭曲、起褶、气泡、凹角筛选。
6. **工艺记录**：参数、指标、报警、应变场和截图存入 IndexedDB，可搜索、重新载入或导出 JSON。

## 确定性与性能设计

- 仿真不使用 `Math.random()`；花纹噪声使用固定种子。
- 固定物理时间步，关键帧插值为确定性 smoothstep。
- 同一工件、膜和参数两次运行会得到相同的 `determinismHash`；页面提供小网格双跑自检。
- 标准档为 `48 × 32` 质点（180 Hz 物理子步）；多角度对比使用同档顺序执行，高精度档为 `72 × 46`。
- 在 RTX 3060 / Chromium 硬件 WebGL2 环境下，中控面板标准档推演约 7–14 秒（含 IndexedDB 归档前的截图），满足 20 秒目标。
- 工件三角网格构建 Median-split BVH，碰撞包含质点投影、边弦采样和真实渲染三角形重心采样。
- 不支持 `EXT_color_buffer_float` 时自动切换到同公式 CPU 参考后端。

## 关键目录

```text
src/core/
  geometry.ts              MeshData、BVH、外观面/凹边识别
  sampleParts.ts           门把手与中控面板
  meshImport.ts            OBJ/STL 解析
  pose.ts                  关键帧与轨迹
  db.ts                    IndexedDB
  simulation/
    gpuSolver.ts           WebGL2 RGBA32F 质点/速度 ping-pong
    springBackend.ts       弹簧公式与 CPU 参考后端
    collision.ts           BVH 碰撞、连续边/三角形投影
    diagnostics.ts         主应变、剪切、褶/泡/撕裂聚类
    simulator.ts           编排、指标、评分、哈希
src/render/HydroViewport.ts Three.js/WebGL2 视口与材质
src/pages/                 六个功能页面
```

> 说明：这是工程推演与工艺辅助系统，不替代真实打样。凹角、气泡和撕裂阈值应在现场试膜后用工艺记录持续校准。
