# InkWave

**简体中文** | [English](./README.en.md)

[![版本](https://img.shields.io/badge/%E7%89%88%E6%9C%AC-v0.2.0-205b6d.svg)](CHANGELOG.md)
[![在线演示](https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E6%BC%94%E7%A4%BA-GitHub%20Pages-3e6965.svg)](https://climbhilltmr.github.io/inkwave/)
[![开源协议: MIT](https://img.shields.io/badge/%E5%8D%8F%E8%AE%AE-MIT-3c565f.svg)](LICENSE)
[![内核](https://img.shields.io/badge/%E6%A0%B8%E5%BF%83%E5%BA%93-%E9%9B%B6DOM%20TypeScript-506872.svg)](packages/core)

> **压电喷墨界的 WaveDrom**：支持 JSON5 源码与画布拖拽双向联动、一维 Bogy–Talke / Helmholtz LEM 声学仿真、设计规则检查（DRC）、示波器实测叠图、浏览器端 CSV 参数拟合与出版级矢量图导出。

👉 **零后端纯浏览器在线体验：** **[https://climbhilltmr.github.io/inkwave/](https://climbhilltmr.github.io/inkwave/)**

---

## 界面与可视化预览

### 1. 交互式科研工作台实景（Deep-Water Night + 多灰阶叠图 + 压电壁实时示意）

![InkWave Interactive Workbench](docs/assets/workbench-night.png)

### 2. 原生矢量出图示例（由 `@inkwave/cli` 零 DOM 直接渲染）

#### ① 单极梯形声学共振波（触发轨 + 驱动波 + 1D Bogy–Talke 声压 $p(t)$ 与出流 $q(t)$）
![单极梯形声学共振波](docs/assets/demo-unipolar-resonance.svg)

#### ② 共享壁三轨差分与切尾（`b1/b2/b0` 开关减法合成 $\pm 18\text{ V}$ + 三相与频闪触发标注）
![共享壁三轨差分与切尾](docs/assets/demo-shared-wall.svg)

#### ③ 多灰阶子滴序列叠图（`Dark Slides` 演示皮肤，`GL3` 与 `GL0..GL2` 同轴对比）
![多灰阶子滴序列叠图](docs/assets/demo-grayscale-dark.svg)

---

## 系统架构流水线

```mermaid
flowchart LR
    A["InkWaveJSON5 源码\n/ 画布直接拖拽"] --> B["@inkwave/core\n保留注释解析 + 双范式编译"]
    B --> C["float64 物理仿真\nBogy-Talke 1D / Helmholtz LEM"]
    B --> D["DRC 设计规则检查\n电压 / 斜率 / 并发边沿 / f_max"]
    C --> E["Web Worker 科研分析\n1D/2D 扫参热图 · CSV 参数拟合"]
    B & C & D --> F["无水印矢量渲染 & 开放互通\nSVG · 600 DPI PNG · PDF · SPICE · AWG · Python"]
```

---

## 核心特性一览

| 模块 | 能力说明 |
| :--- | :--- |
| **双压电波形范式** | 统一物理时间轴（`µs`/`ns`）下同时支持**连续分段梯形波**（`mode: "pwl"`，相对 `dur_us` / `slew_v_per_us` 互算 + 阶段标注 + `GL0..GLk` 多灰阶快捷切换与全灰阶叠图）与**通用共享壁三轨差分波**（`mode: "shared-wall"`，`b1/b2/b0` 纯 0/1 开关减法合成 $\pm V / 0$），支持同步数字触发/频闪标注轨。 |
| **双 `float64` 物理引擎** | 内置 **Bogy–Talke (1984) 1D 声学反射模型** 与 **Helmholtz 集总参数模型（LEM RLC RK4）** + 毛细喷嘴出流积分；支持 Web Worker 后台 **1D/2D 扫参热图**（含墨滴体积/残余震荡切换、坐标刻度与悬停读数）与**客户端实测 CSV 拟合**（Parity 图 + 残差分布图 + 一键回填拟合参数）。 |
| **全双向实时编辑** | 集成 CodeMirror 6 JSON5 源码编辑器（保留注释的局域数值回填）、结构化参数表/开关矩阵、可拖拽 SVG 画布（`Shift` 关闭吸格微调、支持直接在共享壁轨道点切 `0/1`、完整 `Ctrl+Z/Y` 撤销/重做栈、A/B 基准虚线对比）。 |
| **DRC 规则检查与档案** | 校验电压上下限、压摆率（`V/µs`）、最小分段时长、回零检查、共享壁禁止并发跳变、分相后理论最高点火频率 $f_{\max}$、容性功耗估算及残余声压震荡等级；支持导入自定义 `HeadProfile` JSON。 |
| **全开放格式与出图** | 无水印**矢量 SVG**（`nature-light`、`dark-slides`、`mono-print`）、**300 / 600 DPI PNG**、**真矢量 PDF**、**SPICE `PWL(...)` 导入导出**、**通用 `(t_ns, V_mV)` CSV 导入导出**、**AWG 归一化 `[-1, 1]` CSV**、**示波器 CSV 容错叠图与自动对齐**、**URL Hash 分享链接**及**独立 Python/Matplotlib 复现脚本**。 |

---

## 使用目的与适用场景

InkWave 定位为**离线科研、工程教学、上机前声学仿真与论文制图工作台**，主要服务于以下场景：
- **纳米压印（NIL）与微纳喷印**：研究驻留时间声学共振、切尾（Cross-Cut）抑制拖尾以及多灰阶子滴体积调控规律。
- **印刷电子、OLED 与显示制造**：以 Git 可追踪对比的文本格式管理喷墨波形规范，并将理论波形与实验室示波器实测波形叠图比对。
- **生物打印、微流控与 3D 粘结剂喷射**：直观演示压摆率、双极消波尾段与毛细阈值对墨滴体积和腔内余震的影响。
- **论文级矢量插图与可复现研究**：一键生成无水印论文 SVG/PDF 图表及配套 Python 复现脚本。
- **上机前 SPICE 与仪器准备**：导出 SPICE `PWL(...)` 网表和归一化 `[-1, +1]` 任意波形发生器（AWG）CSV 用于台架验证。

---

## 概念级生态映射（仅限指示性合理使用）

> **重要声明：不代表二进制兼容或厂商背书**
> InkWave 仅实现**公开教科书级的通用物理与电路范式**，**不**解码、生成、模拟或再分发任何厂商的私有二进制波形格式、固件或底层通信协议。

| InkWave 公开范式 | 公开文献中的概念对应 | InkWave 实际行为 |
| :--- | :--- | :--- |
| **连续 PWL 多段梯形波（`mode: "pwl"`）** | 概念对齐公开学术与工程文献中薄膜 MEMS 及块状压电喷头家族（如 Fujifilm Dimatix、Epson、Ricoh、Kyocera、Konica Minolta 等）的通用梯形驱动方案。 | 编译通用相对 `(dur_us / slew_v_per_us, to_v)` 分段、运行一维声学/LEM 仿真并导出开放 `PWL`/`CSV` 文件。 |
| **共享壁多轨差分（`mode: "shared-wall"`）** | 概念对齐公开教科书中剪切模式共享壁致动原理（如 Xaar、Toshiba Tec 等），通过主动道与邻居道电位差合成双极性 $\pm V$ 驱动。 | 将通用 `0/1` 开关轨换算为 $V_{\text{wall}} = (b_{\text{on}} - b_{\text{inact}}) \cdot V_{\text{drive}}$，用于教学与声学建模。 |
| **实验室仪器与电路仿真器** | 对齐常见桌面示波器与 AWG（如 Tektronix、Keysight、Rigol 等）的通用 CSV 流程及 SPICE 引擎（LTspice、ngspice）。 | 容错解析带表头和 SI 单位的示波器 CSV 做叠图对齐，并导出归一化 `[-1, +1]` AWG CSV 或 SPICE `PWL(...)`。 |

---

## 快速开始

### 1. 本地运行 Web 工作台与测试

```bash
npm install
npm run typecheck   # 先编译 @inkwave/core 声明并全仓类型检查
npm run test        # 运行 @inkwave/core Vitest 单元测试
npm run build       # 构建 core、cli 与 web 应用
npm run dev         # 启动本地交互式 Web 工作台
```

### 2. 零 DOM 命令行工具（`@inkwave/cli`）

```bash
node packages/cli/dist/cli.js render wave.json5 -o fig1.svg --skin nature-light --lang en
node packages/cli/dist/cli.js lint wave.json5
node packages/cli/dist/cli.js export wave.json5 --format py -o reproduce.py
```

### 3. 插件注册表（`@inkwave/core`）

私有下游项目可在本地通过 `@inkwave/core` 的 `createRegistry()` 注册私有 `HeadProfile`、`CodecPlugin`、`PhysicsPlugin` 或 `DrcRulePlugin`，确保开源主仓保持 100% Clean-Room 洁净：

```ts
import { createRegistry } from "@inkwave/core";

const registry = createRegistry();
registry.registerHeadProfile({ /* 自定义 HeadProfile */ });
registry.registerDrcRule((compiled, profile, sim) => []);
```

---

## 保密隔离、商标与商业/法律免责声明

1. **Clean-Room 隔离原则**：InkWave 仅内置通用教科书预设与纯合成演示数据，不包含任何厂商私有波形文件、机密喷头参数表或逆向协议。
2. **商标与非隶属声明**：上文提及的第三方企业、喷头及仪器名称（包括 Fujifilm Dimatix、Epson、Ricoh、Kyocera、Konica Minolta、Xaar、Toshiba Tec、Tektronix、Keysight、Rigol、LTspice 及 WaveDrom）均为其各自权利人的注册商标或商标，仅作教学与技术说明之指示性合理使用。InkWave 为独立开源项目，与上述任何厂商均无隶属、赞助或背书关系。
3. **硬件安全与责任免责**：本软件按 [MIT 协议](LICENSE) 以**“按现状（AS IS）”**提供，不附带任何明示或暗示担保。压电喷头工作于高电压环境且常存在浮跳/切换电极；不当波形或单端探头接地测量可能导致压电片不可逆损坏或驱动板烧毁。**严禁**在未经独立电气、热学及原厂安全认证的情况下直接将仿真结果用于物理硬件点火。
4. **商业应用与专利 FTO 提示**：InkWave 软件本身采用宽松的 MIT 协议（全部运行时依赖均为宽松开源协议，Web 端可选 Google Fonts 为 OFL 1.1 且支持本地系统字体无网回退）；但用户自行编写的多脉冲、灰阶或消波等具体驱动波形配方在部分司法管辖区可能涉及第三方专利，商业应用前须由使用方自行完成专利自由实施（FTO）评估。
