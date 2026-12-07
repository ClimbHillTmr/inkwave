# InkWave

[简体中文](./README.md) | **English**

[![Version](https://img.shields.io/badge/Version-v0.2.0-205b6d.svg)](CHANGELOG.md)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-3e6965.svg)](https://climbhilltmr.github.io/inkwave/)
[![License: MIT](https://img.shields.io/badge/License-MIT-3c565f.svg)](LICENSE)
[![Core](https://img.shields.io/badge/Core-Zero--DOM%20TypeScript-506872.svg)](packages/core)

> **WaveDrom for Piezo Inkjet** — Bidirectional JSON5 / GUI / draggable SVG waveform workbench with real-time 1D Bogy–Talke & Helmholtz LEM acoustic simulation, Design Rule Checks (DRC), oscilloscope trace overlay, client-side CSV calibration, and publication-grade vector exports.

👉 **Try it live in your browser (zero backend, runs locally):** **[https://climbhilltmr.github.io/inkwave/](https://climbhilltmr.github.io/inkwave/)**

---

## Visual Showcase

### 1. Interactive Research Workbench (`Deep-Water Night` + Multi-Level Grayscale + Piezo Wall Schematic)

![InkWave Interactive Workbench](docs/assets/workbench-night.png)

### 2. Native Vector Diagrams (Rendered Zero-DOM by `@inkwave/cli`)

#### Unipolar Acoustic Resonance Trapezoid (Triggers + PWL + 1D Bogy–Talke $p(t)$ & Outflow $q(t)$)
![Unipolar Resonance Trapezoid](docs/assets/demo-unipolar-resonance.svg)

#### Shared-Wall 3-Track Differential + Cross-Cut (`b1/b2/b0` Switches → $\pm 18\text{ V}$ + Phase/Strobe Triggers)
![Shared-Wall Differential](docs/assets/demo-shared-wall.svg)

#### Multi-Drop Grayscale Sequence (`Dark Slides` Skin, `GL3` with `GL0..GL2` Reference Overlay)
![Grayscale Overlay](docs/assets/demo-grayscale-dark.svg)

---

## Architecture Pipeline

```mermaid
flowchart LR
    A["InkWaveJSON5 Source\n/ Canvas Dragging"] --> B["@inkwave/core\nComment-Preserving Parser + Compiler"]
    B --> C["float64 Physics Engines\nBogy-Talke 1D / Helmholtz LEM"]
    B --> D["DRC Rule Linter\nBounds / Slew / Concurrent Edges / f_max"]
    C --> E["Web Worker Analytics\n1D/2D Sweep Heatmaps · CSV Calibration"]
    B & C & D --> F["Watermark-Free Vector & Open I/O\nSVG · 600 DPI PNG · PDF · SPICE · AWG · Python"]
```

---

## Feature Highlights

| Module | Details |
| :--- | :--- |
| **Dual Waveform Paradigms** | **Continuous PWL Trapezoids** (`mode: "pwl"`, relative `dur_us` / `slew_v_per_us` + phase tags + `GL0..GLk` grayscale switcher & multi-level overlay) & **Generic Shared-Wall Differential** (`mode: "shared-wall"`, `b1/b2/b0` switches synthesizing $\pm V / 0$) on a unified physical time axis (`µs`/`ns`) with aligned trigger/strobe lanes. |
| **Dual `float64` Physics Engines** | **Bogy–Talke (1984) 1D Acoustic Reflection** + **Helmholtz Lumped-Element (LEM RLC RK4)** + inertial-capillary nozzle outflow, Web Worker 1D/2D parameter sweeps (with Volume/Residual metric toggle, axis ticks, colorbar & hover readout), and client-side CSV calibration (Parity + Residual plots + one-click parameter apply). |
| **Bidirectional Editing** | CodeMirror 6 JSON5 editor + structured parameter form/bit matrix + interactive draggable SVG canvas (`Shift` fine-tune, direct click-to-toggle on shared-wall `b1/b2/b0` canvas tracks, full `Ctrl+Z/Y` Undo/Redo, A/B ghost baseline diff). |
| **DRC Linter & Head Profiles** | Voltage bounds, slew rate (`V/µs`), min segment duration, return-to-baseline, shared-wall zero-concurrent-edge check, phase-gated $f_{\max}$, capacitive power estimate, and residual acoustic ringing grade. |
| **Open I/O & Publication Exports** | Watermark-free **Vector SVG** (`nature-light`, `dark-slides`, `mono-print`), **300 / 600 DPI PNG**, **True Vector PDF**, **SPICE `PWL(...)` import/export**, **CSV `(t_ns, V_mV)` import/export**, **AWG `[-1, 1]` CSV**, **Tolerant Oscilloscope CSV Overlay**, **URL Hash Sharing**, and **Standalone Python/Matplotlib Scripts**. |

---

## Intended Use Cases & Conceptual Ecosystem Mapping

InkWave is designed for **offline academic research, engineering education, pre-lab simulation, and publication figure authoring** (NIL droplet engineering, printed electronics, bioprinting, 3D binder jetting, and benchtop SPICE/AWG/oscilloscope comparison).

> **Nominative Fair Use Only — No Binary Compatibility or Endorsement Implied**
> InkWave implements **generic textbook physical paradigms** only and does **not** decode, generate, emulate, or redistribute proprietary vendor binaries or protocols.
> - **Continuous PWL (`mode: "pwl"`)**: conceptually aligned with public trapezoidal drive literature for thin-film MEMS & bulk-piezo printhead families (e.g., Fujifilm Dimatix, Epson, Ricoh, Kyocera, Konica Minolta).
> - **Shared-Wall Differential (`mode: "shared-wall"`)**: conceptually aligned with textbook shear-mode shared-wall principles (e.g., Xaar, Toshiba Tec).
> - **Instruments & SPICE**: generic CSV / SPICE `PWL(...)` workflows compatible with standard benchtop oscilloscopes & AWGs (e.g., Tektronix, Keysight, Rigol) and SPICE simulators (LTspice, ngspice).

---

## Quickstart

```bash
npm install
npm run typecheck   # Builds @inkwave/core declarations and typechecks all workspaces
npm run test        # Runs @inkwave/core Vitest suite
npm run build       # Builds core, cli, and web app
npm run dev         # Launches interactive Web Workbench
```

## Clean-Room Policy, Trademarks & Commercial / Legal Notices

1. **Clean-Room Isolation**: InkWave ships **only** generic textbook presets and synthetic demonstration datasets.
2. **Trademarks & Non-Affiliation**: All third-party trademarks belong to their respective owners and are cited solely for descriptive nominative reference. InkWave is unaffiliated with and unendorsed by any printhead or instrument manufacturer.
3. **Hardware Safety & Liability Disclaimer**: Provided **"AS IS"** under the [MIT License](LICENSE). Do **not** use simulated outputs to drive physical hardware without independent electrical, thermal, and manufacturer-approved qualification.
4. **Commercial & Patent FTO Notice**: Commercial users are solely responsible for independent patent Freedom-to-Operate (FTO) review on specific multi-pulse/grayscale drive recipes.
