# InkWave

**English** | [简体中文](./README.zh-CN.md)

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-205b6d.svg)](https://climbhilltmr.github.io/inkwave/)
[![License: MIT](https://img.shields.io/badge/License-MIT-3e6965.svg)](LICENSE)
[![Core](https://img.shields.io/badge/Core-Zero--DOM%20TypeScript-3c565f.svg)](packages/core)

> **WaveDrom for Piezo Inkjet** — Bidirectional JSON5 / GUI / draggable SVG waveform workbench with real-time 1D Bogy–Talke & Helmholtz LEM acoustic simulation, Design Rule Checks (DRC), oscilloscope trace overlay, client-side CSV calibration, and publication-grade vector exports.
>
> **压电喷墨界的 WaveDrom**：支持 JSON5 源码与画布拖拽双向联动、一维 Bogy–Talke / Helmholtz LEM 声学仿真、DRC 设计规则检查、示波器叠图与论文级矢量图导出。

👉 **Try it live in your browser (zero backend, runs locally):** **[https://climbhilltmr.github.io/inkwave/](https://climbhilltmr.github.io/inkwave/)**

---

## Feature Highlights

| Capability | Details |
| :--- | :--- |
| **Dual Waveform Paradigms** | **Continuous PWL Trapezoids** (`mode: "pwl"`, relative `dur_us` / `slew_v_per_us` + phase tags + optional `GL0..GLk` grayscale slots) & **Generic Shared-Wall Differential** (`mode: "shared-wall"`, `b1/b2/b0` switches synthesizing $\pm V / 0$) on a unified physical time axis (`µs`/`ns`) with aligned digital trigger/strobe lanes. |
| **Dual `float64` Physics Engines** | **Bogy–Talke (1984) 1D Acoustic Reflection** + **Helmholtz Lumped-Element (LEM RLC RK4)** + inertial-capillary nozzle outflow, Web Worker 1D/2D parameter sweeps, and client-side experimental CSV calibration benchmarked against a linear voltage baseline. |
| **Bidirectional Editing** | CodeMirror 6 JSON5 editor + structured parameter form/bit matrix + interactive draggable SVG canvas (`Shift` to disable grid snap, comment-preserving JSON5 patching, full Undo/Redo, A/B ghost baseline diff). |
| **DRC Linter & Head Profiles** | Voltage bounds, slew rate (`V/µs`), min segment duration, return-to-baseline, shared-wall zero-concurrent-edge check, phase-gated $f_{\max}$, capacitive power estimate, and residual acoustic ringing grade. |
| **Open I/O & Publication Exports** | Watermark-free **Vector SVG** (`nature-light`, `dark-slides`, `mono-print`), **300 DPI PNG**, **True Vector PDF**, **SPICE `PWL(...)`**, **CSV `(t_ns, V_mV)`**, **AWG `[-1, 1]` CSV**, **Tolerant Oscilloscope CSV Overlay**, **URL Hash Sharing**, and **Standalone Python/Matplotlib Scripts**. |

---

## Intended Use Cases & Application Domains

InkWave is built for **offline academic research, engineering education, pre-lab simulation, and publication figure authoring** across:
- **Nanoimprint Lithography (NIL) & Micro-Dispensing**: Exploring dwell-time acoustic resonance, cross-cut tail suppression, and multi-drop volume modulation.
- **Printed Electronics, OLED & Display Patterning**: Authoring Git-diffable, version-controlled waveform specs and comparing design intent against benchtop oscilloscope captures.
- **Bioprinting, Microfluidics & 3D Binder Jetting**: Teaching and modeling how trapezoidal slew rates, bipolar cancellation tails, and capillary thresholds affect droplet volume and residual ringing.
- **Publication-Grade Vector Authoring**: Generating crisp, watermark-free SVG/PDF figures alongside reproducible Python scripts.
- **Pre-Lab SPICE & Instrument Preparation**: Exporting SPICE `PWL(...)` netlists and normalized `[-1, +1]` arbitrary waveform generator (AWG) CSVs for benchtop validation.

---

## Conceptual Actuator & Instrument Ecosystem Mapping

> **Nominative Fair Use Only — No Binary Compatibility or Endorsement Implied**
> InkWave implements **generic textbook physical paradigms** only. It does **not** decode, generate, emulate, or redistribute proprietary vendor waveform binaries, firmware, or drive-electronics protocols.

| Public Paradigm in InkWave | Conceptual Alignment in Public Literature | What InkWave Actually Does |
| :--- | :--- | :--- |
| **Continuous PWL Multi-Segment Trapezoid (`mode: "pwl"`)** | Conceptually aligned with general voltage-time trapezoidal drive schemes described in public academic/application literature for thin-film MEMS and bulk-piezo printhead families (e.g., Fujifilm Dimatix, Epson, Ricoh, Kyocera, Konica Minolta). | Compiles generic relative `(dur_us / slew_v_per_us, to_v)` segments, computes 1D acoustic/LEM response, and exports open `PWL`/`CSV` files. |
| **Shared-Wall Multi-Track Differential (`mode: "shared-wall"`)** | Conceptually aligned with textbook shear-mode shared-wall actuator principles (e.g., Xaar, Toshiba Tec) where active vs. inactive neighbor tracks synthesize bipolar $\pm V$ wall deflection. | Compiles generic `0/1` switch tracks into $V_{\text{wall}} = (b_{\text{on}} - b_{\text{inact}}) \cdot V_{\text{drive}}$ for educational & acoustic modeling. |
| **Lab Instruments & Circuit Simulators** | Generic CSV / SPICE PWL workflows compatible with standard benchtop oscilloscopes & AWGs (e.g., Tektronix, Keysight, Rigol) and SPICE engines (LTspice, ngspice). | Parses tolerant SI-unit oscilloscope CSVs for overlay/RMSE comparison and exports normalized `[-1, +1]` AWG CSVs or SPICE `PWL(...)` sources. |

---

## Quickstart

### 1. Local Web Workbench & Tests

```bash
npm install
npm run test        # Run @inkwave/core Vitest suite (15 tests)
npm run build       # Build core, cli, and web app
npm run dev         # Launch interactive Web Workbench
```

### 2. Zero-DOM CLI (`@inkwave/cli`)

```bash
node packages/cli/dist/cli.js render wave.json5 -o fig1.svg --skin nature-light --lang en
node packages/cli/dist/cli.js lint wave.json5
node packages/cli/dist/cli.js export wave.json5 --format py -o reproduce.py
```

### 3. Plugin Registry (`@inkwave/core`)

Private downstream projects can import `@inkwave/core` and register custom `HeadProfile`, `CodecPlugin`, `PhysicsPlugin`, or `DrcRulePlugin` extensions locally without polluting the clean-room core:

```ts
import { createRegistry } from "@inkwave/core";

const registry = createRegistry();
registry.registerHeadProfile({ /* custom HeadProfile */ });
registry.registerDrcRule((compiled, profile, sim) => []);
```

---

## Architecture

- `packages/core` (`@inkwave/core`): Zero-DOM TypeScript compiler, comment-preserving JSON5 patcher, `float64` Bogy–Talke 1D & Helmholtz LEM solvers, sweep/calibration routines, DRC linter, open codecs, pure SVG renderer, and plugin registry.
- `packages/cli` (`@inkwave/cli`): Thin Node.js CLI wrapping `@inkwave/core`.
- `apps/web` (`@inkwave/web`): Vite + React + TypeScript + Tailwind v4 + CodeMirror 6 + Web Worker workbench.

---

## Clean-Room Policy, Trademarks & Commercial / Legal Notices

1. **Clean-Room Isolation**: InkWave ships **only** generic textbook presets and synthetic demonstration datasets. No proprietary vendor waveform binaries, confidential printhead tables, or reverse-engineered vendor protocols are included.
2. **Trademarks & Non-Affiliation**: All third-party company, printhead, and instrument names mentioned above (including Fujifilm Dimatix, Epson, Ricoh, Kyocera, Konica Minolta, Xaar, Toshiba Tec, Tektronix, Keysight, Rigol, LTspice, and WaveDrom) are trademarks or registered trademarks of their respective owners, cited solely for descriptive and educational nominative reference. InkWave is an independent open-source project and is **not** affiliated with, sponsored by, or endorsed by any printhead or instrument manufacturer.
3. **Hardware Safety & Liability Disclaimer**: InkWave is provided **"AS IS"** under the [MIT License](LICENSE) without warranty of any kind. Piezo inkjet printheads operate at high voltages and often feature floating/switching electrodes; improper waveforms or single-ended probing can cause irreversible actuator delamination, thermal damage, or electronics failure. **Do not** use simulated outputs to drive physical hardware without independent electrical, thermal, and manufacturer-approved qualification.
4. **Commercial & Patent Freedom-to-Operate (FTO) Notice**: While the InkWave software itself is permissively MIT-licensed (with 100% permissive runtime dependencies and optional Google Fonts under OFL 1.1 with local system-font fallback), specific multi-pulse, grayscale, or acoustic-cancellation waveform recipes authored by users may be covered by third-party patents in certain jurisdictions. Commercial users are solely responsible for conducting their own patent FTO review before manufacturing or commercializing specific drive waveforms.
