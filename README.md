<div align="center">

# InkWave

**简体中文** · [English](./README.en.md)

[![版本](https://img.shields.io/badge/%E7%89%88%E6%9C%AC-v0.2.0-205b6d.svg)](CHANGELOG.md)
[![在线演示](https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E6%BC%94%E7%A4%BA-GitHub%20Pages-3e6965.svg)](https://climbhilltmr.github.io/inkwave/)
[![开源协议: MIT](https://img.shields.io/badge/%E5%8D%8F%E8%AE%AE-MIT-3c565f.svg)](LICENSE)
[![内核](https://img.shields.io/badge/%E6%A0%B8%E5%BF%83%E5%BA%93-%E9%9B%B6DOM%20TypeScript-506872.svg)](packages/core)

**压电喷墨界的 WaveDrom**：JSON5 源码与画布拖拽双向联动 · 一维声学/LEM 实时仿真 · DRC 设计检查 · 出版级矢量导出

**[🚀 打开零后端在线工作台 (GitHub Pages)](https://climbhilltmr.github.io/inkwave/)**

<p>
  <a href="https://climbhilltmr.github.io/inkwave/">
    <img src="docs/assets/workbench-night.png" width="720" alt="InkWave 交互式科研工作台" />
  </a>
</p>

</div>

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

## 核心能力

| 模块 | 能力摘要 |
| :--- | :--- |
| **双波形范式** | 同轴支持**连续梯形波**（`pwl`，相对 `dur_us`/`slew` + `GL0..GLk` 灰阶叠图）与**共享壁差分**（`shared-wall`，`b1/b2/b0` 合成 $\pm V/0$）及触发/频闪轨。 |
| **双物理引擎** | **Bogy–Talke (1984) 1D 声学反射** + **Helmholtz LEM (RLC RK4)**；Web Worker **1D/2D 扫参热图**与**客户端 CSV 拟合**（Parity + 残差图 + 一键回填）。 |
| **双向交互编辑** | CodeMirror 6 JSON5（保留注释局部回填）、参数表/开关矩阵、画布直接拖拽拐点与点切比特、`Ctrl+Z/Y` 撤销栈、A/B 基准对比。 |
| **DRC 规则检查** | 电压限幅、压摆率、最小脉宽、回零检查、共享壁零并发跳变、分相后 $f_{\max}$、容性功耗及残余声压震荡评级；支持导入自定义档案 JSON。 |
| **全开放互通** | 无水印 **SVG**（3 套皮肤）、**300/600 DPI PNG**、**矢量 PDF**、**SPICE PWL**、**CSV**、**AWG `[-1,1]`**、**示波器 CSV 叠图对齐**、**URL 分享**与 **Python 复现脚本**。 |

---

## 适用场景与概念级生态映射

> **使用目的**：面向纳米压印（NIL）、印刷电子/OLED、生物打印与 3D 粘结剂喷射的**离线教学、声学仿真、论文制图与上机前 SPICE/AWG/示波器验证**。
> **指示性合理使用声明**：仅实现公开教科书范式，**不**解码、生成或兼容任何厂商私有二进制与协议。

| InkWave 公开范式 | 公开文献概念对齐（非官方背书） | 实际输入 / 输出 |
| :--- | :--- | :--- |
| **连续 PWL 梯形波（`pwl`）** | 对齐薄膜 MEMS 与块状压电喷头文献（如 Fujifilm Dimatix、Epson、Ricoh、Kyocera、Konica Minolta）的通用梯形驱动。 | 编译相对分段、1D 仿真并导出 `SVG/PDF/SPICE/CSV`。 |
| **共享壁三轨差分（`shared-wall`）** | 对齐剪切模式共享壁教科书原理（如 Xaar、Toshiba Tec）。 | 通用 `0/1` 开关减法合成 $V_{\text{wall}}(t)$ 用于建模。 |
| **仪器与电路仿真** | 对齐桌面示波器/AWG（Tektronix、Keysight、Rigol）及 SPICE（LTspice、ngspice）。 | 容错解析示波器 CSV 叠图，导出 `PWL(...)` 与归一化 AWG CSV。 |

---

## 快速开始

```bash
npm install
npm run typecheck && npm test && npm run build
npm run dev         # 启动本地 Web 工作台

# CLI 命令行出图与检查
node packages/cli/dist/cli.js render wave.json5 -o fig1.svg --skin nature-light
node packages/cli/dist/cli.js lint wave.json5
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
import { createRegistry } from "@inkwave/core";

const registry = createRegistry();
registry.registerHeadProfile({ /* 自定义 HeadProfile */ });
registry.registerDrcRule((compiled, profile, sim) => []);
```

</details>

---

## 保密隔离、商标与免责声明

- **Clean-Room 隔离**：仅内置通用教科书预设与合成数据，零厂商私有波形、机密参数或逆向协议。
- **商标与非隶属**：提及的第三方公司、喷头与仪器商标归原权利人所有，仅作指示性参考；InkWave 与上述厂商无任何隶属或背书关系。
- **硬件安全免责**：按 [MIT 协议](LICENSE)“按现状（AS IS）”提供；压电喷头存在高压与浮跳电极风险，**严禁**未经独立电气、热学与原厂认证直接将仿真波用于真机点火。
- **商业专利 FTO**：软件代码按 MIT 自由商用，但用户自行设计的具体多脉冲/灰阶驱动配方在商业量产前须自行完成专利自由实施（FTO）审查。
