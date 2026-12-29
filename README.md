<div align="center">

# InkWave

**简体中文** · [English](./README.en.md)

[![版本](https://img.shields.io/badge/%E7%89%88%E6%9C%AC-v0.5.0-205b6d.svg)](CHANGELOG.md)
[![在线演示](https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E6%BC%94%E7%A4%BA-GitHub%20Pages-3e6965.svg)](https://climbhilltmr.github.io/inkwave/)
[![开源协议: MIT](https://img.shields.io/badge/%E5%8D%8F%E8%AE%AE-MIT-3c565f.svg)](LICENSE)
[![内核](https://img.shields.io/badge/%E6%A0%B8%E5%BF%83%E5%BA%93-%E9%9B%B6DOM%20TypeScript-506872.svg)](packages/core)

**压电喷墨界的 WaveDrom**：JSON5 源码与画布拖拽双向联动 · 4 大物理引擎（Bogy-Talke / LEM / 粘热 NCE / SPICE 梯形网络）· 单向断裂风险预测 · DRC 设计检查 · 出版级矢量导出

**[🚀 打开零后端在线工作台 (GitHub Pages)](https://climbhilltmr.github.io/inkwave/)**

<p>
  <a href="https://climbhilltmr.github.io/inkwave/">
    <img src="docs/assets/workbench-night.png" width="720" alt="InkWave 交互式科研工作台" />
  </a>
</p>

</div>

---

## 为什么做 InkWave？（解决什么痛点）

按需喷墨（Drop-on-Demand, DoD）压电打印头的驱动波形设计，长期面临三类工程与科研割裂：
1. **厂商工具闭源且绑定板卡/NDA**：工业喷头套件通常只能在连接特定驱动板时离线编辑，无法用于通用教学、论文画图或跨喷头物理机制对比。
2. **WaveDrom 等数字时序工具不支持模拟电压与声学**：[WaveDrom](https://wavedrom.com/) 是数字逻辑 `0/1` 时序图的事实标准，但它缺乏连续时间电压斜坡（`dV/dt`）、驻留时长（`µs`）以及喷墨墨腔声压反射计算。
3. **Visio / Illustrator 手绘波形无法版本管理**：手拉线段既不能做 Git `diff` 追踪，也无法在修改驻留时间后自动算出残余声压震荡与墨滴体积变化。

**InkWave** 用一份纯文本 `InkWaveJSON5` 同时打通：**代码与画布双向编辑 + 一维声学物理仿真 + 电气设计规则检查（DRC）+ 无水印论文出图**。

---

## 矢量出图预览（`@inkwave/cli` 零 DOM 渲染）

<table>
  <tr>
    <td align="center" width="33%">
      <a href="docs/assets/demo-unipolar-resonance.svg">
        <img src="docs/assets/demo-unipolar-resonance.svg" width="260" alt="单极梯形声学共振波" />
      </a>
      <br />
      <sub><b>① 单极梯形共振</b><br />PWL + 1D 声压 p(t) 与出流</sub>
    </td>
    <td align="center" width="33%">
      <a href="docs/assets/demo-shared-wall.svg">
        <img src="docs/assets/demo-shared-wall.svg" width="260" alt="共享壁三轨差分与切尾" />
      </a>
      <br />
      <sub><b>② 共享壁三轨差分</b><br />b1/b2/b0 合成 ±18 V + 触发轨</sub>
    </td>
    <td align="center" width="33%">
      <a href="docs/assets/demo-grayscale-dark.svg">
        <img src="docs/assets/demo-grayscale-dark.svg" width="260" alt="多灰阶子滴序列叠图" />
      </a>
      <br />
      <sub><b>③ 多灰阶叠图（深色皮肤）</b><br />GL3 与 GL0..GL2 同轴对比</sub>
    </td>
  </tr>
</table>

<p align="center"><sub>点击任意矢量缩略图可查看无损原图（由 <code>@inkwave/cli</code> 零浏览器依赖直接生成）。</sub></p>

---

## InkWaveJSON5：代码即波形示例

无需手动换算绝对时间戳，直接声明相对分段时长（`dur_us`）或压摆率（`slew_v_per_us`）：

```json5
{
  name: "Unipolar Resonance Trapezoid",
  mode: "pwl",
  headProfileId: "generic-mems-thinfilm",
  pwl: {
    baseline_v: 0,
    segments: [
      { kind: "hold", dur_us: 0.5, to_v: 0, phase: "idle", label: "Pre" },
      { kind: "ramp", dur_us: 0.6, to_v: 24, phase: "draw", label: "Draw" },      // 外拉吸墨
      { kind: "hold", dur_us: 2.2, to_v: 24, phase: "dwell", label: "Dwell(≈Ta)" }, // 声学共振驻留
      { kind: "ramp", dur_us: 0.6, to_v: 0, phase: "release", label: "Release" },  // 释放推挤出流
      { kind: "hold", dur_us: 4.1, to_v: 0, phase: "idle", label: "Settle" }
    ]
  },
  triggers: [
    { name: "FIRE_EN", kind: "gate", pulses: [{ start_us: 0.4, dur_us: 3.6, label: "FIRE" }] },
    { name: "STROBE", kind: "strobe", pulses: [{ start_us: 5.5, dur_us: 0.3, label: "CAM" }] }
  ]
}
```

---

## 核心能力与双物理模型

| 模块 | 能力详解 |
| :--- | :--- |
| **双压电波形范式** | 统一物理时间轴（`µs`/`ns`）下支持**连续分段梯形波**（`pwl`，`dur_us`/`slew_v_per_us` 互算 + `GL0` Tickle 至 `GLk` 多灰阶子滴序列与叠图）与**共享壁三轨差分波**（`shared-wall`，`b1/b2/b0` 开关合成 $\pm V/0$、支持 **RJH 右对齐 / LHJ 左对齐**多灰阶），同轴对齐触发与频闪信号。 |
| **双 `float64` 物理引擎 + 文献顾问** | ① **Bogy & Talke (1984) 1D 声学反射**与 **Helmholtz LEM (RLC RK4)**：支持**多灰阶多子滴出流累积**（`subdrop_volumes_pl`）、动量通量滴速、非剪裁尾段余震与共享壁**离道（`vOff`）误喷仿真**；<br>② **无量纲流体顾问**（`Oh`, `Z`, `We`, `P_cap`, `T_a`，默认负压窗口明确标注为无引用经验启发式）；<br>③ **公开文献解析顾问**：Voit (2011) 相位邻居串扰叠加、Ravasio (2016) + Hoath (2018) 弯月面恢复/首滴延迟（含 `>1000 ms` 蒸发超域警示）、Hoath (2015) `R(f)/R(N,f)` 频响拟合（见 [docs/DESIGN.md](docs/DESIGN.md)）。 |
| **Web Worker 科研分析** | 后台 **1D/2D 双目标扫参热图**（体积 `pL` / 滴速 `m/s` / 残余震荡 `RMS`，标记 Reinhold 2010 `Vol✓/Vel✗` 陷阱）；**4 参数多拓扑本地 CSV 拟合**与 **Hoath (2015) 频响 `f_H / Q` 拟合**（全部本地执行，零上传）。 |
| **双向交互编辑与 v2 零分叉插件包** | CodeMirror 6 JSON5（保留注释的局域数值回填）、参数来源分级徽章（`official_spec` / `literature` / `measured` / `textbook` / `assumption`）、画布直接拖拽与 `ErrorBoundary`；通过 **`InkWavePluginPack` v2**（档案覆盖、串扰/延迟/频响先验/流体窗口覆盖及 `kind` 分类数据集）零分叉注入实测参数。 |
| **DRC 规则与来源门禁** | 电压上下限、压摆率上限、最小分段时长、基线归零、共享壁零并发跳变、**离道非喷射安全门限（默认 `0.85` 占位启发式）**、**同相邻居串扰剂量预警**、**假设来源告警（`--allow-assumption-provenance` 可降级）**、槽位感知 $f_{\max}$ 与最高线速（`mm/s`）。 |
| **全开放格式互通** | 无水印 **SVG**（`nature-light` 色盲友好 / `dark-slides` / `mono-print`）、**300/600 DPI PNG**、**真矢量 PDF**、**SPICE `PWL(...)` 导入导出**、**通用 `(t_ns, V_mV)` CSV 导入导出**、**AWG 归一化 `[-1, 1]` CSV**、**示波器 CSV 容错解析与互相关自动对齐**、**URL Hash 免后端分享**与 **Python/Matplotlib 复现脚本**。 |

---

## 适用场景与压电喷头 / 仪器概念映射

* **主要应用场景**：印刷电子与 OLED/QLED 显示图案化、功能涂层与图形化喷印、生物打印与微流控、陶瓷/金属 3D 粘结剂喷射（Binder Jetting）、高校声学与喷墨原理课程教学、以及论文级矢量插图生成。

> **指示性合理使用声明（Nominative Fair Use Only）**
> InkWave 仅实现**公开教科书与学术文献中的通用物理与驱动范式**，**绝不**包含任何厂商的私有二进制编码、固件或保密参数，也**不**代表二进制兼容或官方背书。

| InkWave 公开范式 | 公开文献中的喷头 / 仪器概念对应 | InkWave 实际输入与输出 |
| :--- | :--- | :--- |
| **连续分段梯形波（`pwl`，薄膜 MEMS / 块状压电弯曲）** | 概念对齐公开文献中 *Fujifilm Dimatix*（DMP / Samba / SG 系列）、*Epson*（PrecisionCore）、*Ricoh*（Gen5 / Gen6）、*Kyocera*（KJ4）、*Konica Minolta*（KM 系列）、*Seiko Instruments* 等喷头家族的通用电压-时间梯形驱动原理。 | 编译相对 `(dur_us / slew_v_per_us, to_v)` 分段、仿真一维声压/出流并导出 `SVG/PDF/SPICE/CSV`。 |
| **共享壁三轨差分（`shared-wall`，剪切模式 + 分相轮询）** | 概念对齐公开教科书中 *Xaar*、*Toshiba Tec* 等共享壁剪切模式压电喷头的多相轮流点火与主动/邻居差分墙压原理。 | 将通用 `0/1` 开关轨换算为 $V_{\text{wall}} = (b_{\text{on}} - b_{\text{inact}}) \cdot V_{\text{drive}}$ 用于声学建模与教学。 |
| **台架仪器与电路仿真器** | 通用 CSV / SPICE `PWL` 流程适配 *Tektronix*、*Keysight*、*Rigol*、*Rohde & Schwarz* 等示波器与任意波形发生器（AWG），以及 *LTspice*、*ngspice*、*QSPICE* 电路仿真器。 | 容错解析带表头与 SI 单位的示波器实测 CSV 做叠图对齐/RMSE 评估，导出 `PWL(...)` 与归一化 `[-1, +1]` AWG CSV。 |

---

## 快速开始

```bash
npm install
npm run typecheck && npm test && npm run build
npm run dev         # 启动本地 Web 工作台

# 零 DOM 命令行工具（适合接入 LaTeX / Markdown 论文与批量参数研究 CI）
node packages/cli/dist/cli.js render wave.json5 -o fig1.svg --skin nature-light --lang en --compare base.json5
node packages/cli/dist/cli.js info wave.json5 --dpi 1200 --idle-ms 20
node packages/cli/dist/cli.js lint wave.json5 --fail-on-warn --allow-assumption-provenance --neighbor-firing both-phase
node packages/cli/dist/cli.js latency --idle-ms 50 --amp-v 24 --profile generic-shared-wall-mid
node packages/cli/dist/cli.js sweep wave.json5 --vol-min 5 --vol-max 7 --vel-min 5 --vel-max 8 --format csv -o sweep.csv
node packages/cli/dist/cli.js calibrate wave.json5 --data cal.csv -o fit.json
node packages/cli/dist/cli.js calibrate --mode freq --n-pulses 10 -o freq_fit.json
node packages/cli/dist/cli.js --plugin-pack /abs/path/local-pack.json lint wave.json5
node packages/cli/dist/cli.js export wave.json5 --format py -o reproduce.py
```

<details>
<summary>展开查看：系统架构流水线与 <code>@inkwave/core</code> 插件扩展接口</summary>

```mermaid
flowchart LR
    A["InkWaveJSON5 源码\n/ 画布直接拖拽"] --> B["@inkwave/core\n保留注释解析 + 双范式编译"]
    B --> C["float64 物理仿真\nBogy-Talke 1D / Helmholtz LEM"]
    B --> D["DRC 设计规则检查\n电压 / 斜率 / 并发边沿 / f_max"]
    C --> E["Web Worker 科研分析\n1D/2D 扫参热图 · CSV 参数拟合"]
    B & C & D --> F["无水印矢量渲染 & 开放互通\nSVG · 600 DPI PNG · PDF · SPICE · AWG · Python"]
```

```ts
import { createRegistry, computeFluidicsWindow } from "@inkwave/core";

const registry = createRegistry();
registry.registerPluginPack({
  id: "local-lab-pack",
  name: "Local Lab Profiles & Presets",
  headProfiles: [/* 自定义 HeadProfile */],
  presets: [/* 自定义预设 */],
  calibrationDatasets: [/* 自定义标定 CSV */],
  drcRules: [(compiled, profile, sim) => []]
});
const fluidics = computeFluidicsWindow({
  viscosity_cp: 10, surfaceTension_mn_m: 32, density_kg_m3: 1050, nozzleDiameter_um: 25
});
```

</details>

---

## 常见问题（FAQ）

1. **InkWave 和 WaveDrom 有什么区别？**
   WaveDrom 专攻数字电路 `0/1` 离散逻辑时序、寄存器位域与门电路；InkWave 专攻压电喷墨的**连续物理时间（`µs`/`ns`）、电压斜坡（`V/µs`）、腔内声波反射与墨滴出流仿真**，是面向喷墨与微流控领域的互补工具。
2. **导出的文件可以直接烧录或驱动物理打印头吗？**
   **不能直接用于未验证真机点火。** InkWave 导出的是通用教学/仿真格式（SPICE `PWL`、通用 CSV、归一化 AWG CSV），不生成厂商私有二进制文件；上机前必须经由原厂驱动链路与独立电气/热安全验证。
3. **上传实测示波器 CSV 或实验数据会发送到服务器吗？**
   **不会。** InkWave 是纯前端静态应用，所有仿真、示波器互相关对齐与 CSV 参数拟合全部在你的浏览器本地（及本地 Web Worker）完成，零数据上传。
4. **如何接入特定厂商的私有格式或实验数据做内部研究？**
   请保持本开源仓洁净，在你的本地私有仓库构造符合 `InkWavePluginPack` 结构的 JSON 包，通过 `@inkwave/core` 的 `createRegistry().registerPluginPack()` 或本地启动变量 `INKWAVE_PLUGIN_PACK_FILE=/path/to/pack.json VITE_PLUGIN_PACK_ENDPOINT=/__inkwave_plugin_pack.json npm run dev` 零分叉挂载到完整工作台。

---

## 学术引用（BibTeX）

```bibtex
@software{inkwave2026,
  title  = {InkWave: A Clean-Room Open-Source Piezo Inkjet Waveform Workbench},
  year   = {2026},
  version = {0.4.0},
  url    = {https://github.com/ClimbHillTmr/inkwave}
}
```

## 保密隔离、商标与免责声明

- **Clean-Room 隔离**：仅内置通用教科书预设与合成数据，零厂商私有波形、机密参数或逆向协议。
- **商标与非隶属**：文中提及的第三方企业、喷头与仪器商标均归各自权利人所有，仅作技术分类与学术指示性参考；InkWave 与上述任何厂商均无隶属、赞助或背书关系。
- **硬件安全免责**：按 [MIT 协议](LICENSE)“按现状（AS IS）”提供；压电喷头存在高压与浮跳电极风险，**严禁**未经独立电气、热学与原厂认证直接将仿真波用于真机点火。
- **商业专利 FTO**：软件代码按 MIT 自由商用，但用户自行设计的具体多脉冲/灰阶驱动配方在商业量产前须自行完成专利自由实施（FTO）审查。
