# InkWave

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**InkWave** is a 100% clean-room, open-source piezo inkjet waveform workbench—designed as *"WaveDrom for Inkjet"*. It combines bidirectional **JSON5 / GUI / draggable SVG** editing with real-time **1D Bogy–Talke acoustic cavity** and **Helmholtz Lumped-Element (LEM)** simulation, electrical Design Rule Checks (DRC), oscilloscope trace overlay, client-side CSV calibration, and publication-grade vector exports.

---

## Intended Use Cases & Application Domains

InkWave is designed for **offline academic research, engineering education, pre-lab simulation, and publication figure authoring** across:
- **Nanoimprint Lithography (NIL) & Micro-Dispensing**: Exploring dwell-time resonance, cross-cut tail suppression, and multi-drop volume modulation.
- **Printed Electronics, OLED & Display Patterning**: Authoring Git-diffable, version-controlled waveform specifications and comparing design intent against benchtop oscilloscope captures.
- **Bioprinting, Microfluidics & 3D Binder Jetting**: Teaching and modeling how trapezoidal slew rates, bipolar cancellation tails, and capillary thresholds affect droplet volume and residual acoustic ringing.
- **Publication-Grade Vector Authoring**: Generating clean, watermark-free SVG, 300 DPI PNG, and true vector PDF figures alongside standalone Python/Matplotlib reproduction scripts.
- **Pre-Lab SPICE & Instrument Preparation**: Exporting SPICE `PWL(...)` netlists and normalized `[-1, +1]` arbitrary waveform generator (AWG) CSVs for benchtop validation.

---

## Conceptual Actuator & Instrument Ecosystem Mapping

> **Nominative Fair Use Only — No Binary Compatibility or Endorsement Implied**
> InkWave implements **generic textbook physical paradigms** only. It does **not** decode, generate, emulate, or redistribute proprietary vendor waveform binaries, firmware, or drive-electronics protocols.

| Public Paradigm in InkWave | Conceptual Alignment in Public Literature | What InkWave Actually Does |
| :--- | :--- | :--- |
| **Continuous PWL Multi-Segment Trapezoid (`mode: "pwl"`)** | Conceptually aligned with general voltage-time trapezoidal drive schemes described in public academic/application literature for thin-film MEMS and bulk-piezo printhead families (e.g., Fujifilm Dimatix, Epson, Ricoh, Kyocera, Konica Minolta). | Compiles generic relative `(dur_us / slew_v_per_us, to_v)` segments, computes 1D acoustic/LEM response, and exports open `PWL`/`CSV` files. |
| **Shared-Wall Multi-Track Differential (`mode: "shared-wall"`)** | Conceptually aligned with textbook shear-mode shared-wall actuator principles (e.g., Xaar, Toshiba Tec) where active vs. inactive neighbor tracks synthesize bipolar $\pm V$ wall deflection. | Compiles generic `0/1` switch tracks into $V_{\text{wall}} = (b_{\text{on}} - b_{\text{inact}}) \cdot V_{\text{drive}}$ for educational & acoustic modeling. |
| **Lab Instruments & Circuit Simulators** | Generic CSV / SPICE PWL workflows compatible with standard benchtop oscilloscopes & AWGs (e.g., Tektronix, Keysight, Rigol) and SPICE simulators (LTspice, ngspice). | Parses tolerant SI-unit oscilloscope CSVs for overlay/RMSE comparison and exports normalized `[-1, +1]` AWG CSVs or SPICE `PWL(...)` sources. |

---

## Key Features

- **Unified Physical-Time Data Model (`InkWaveJSON5`)**:
  - **Continuous PWL Trapezoids (`mode: "pwl"`)**: Relative segments (`dur_us` or `slew_v_per_us`), phase labels (`draw`, `dwell`, `release`, `reinforce`, `crosscut`, `cancel`), and optional grayscale sub-drop slots (`GL0` tickle through `GLk`).
  - **Generic Shared-Wall Differential (`mode: "shared-wall"`)**: Textbook unipolar switches (`activeOn`, `activeOff`, `inactive`) synthesizing bipolar $+V / 0 / -V$ wall drive at `sclk_ns`.
  - **Synchronized Digital Triggers**: Aligned `FIRE_EN`, `PHASE_ABC`, and `STROBE` lanes on the exact physical time axis.
- **Dual Physics Engines (`float64`)**:
  - **Bogy–Talke (1984) 1D Acoustic Reflection** + inertial-capillary nozzle outflow.
  - **Helmholtz LEM (RLC)** 2nd-order oscillator integrated via RK4.
  - **Web Worker 1D/2D Parameter Sweeps** & **Client-Side CSV Calibration** (comparing physics RMSE against an analytical linear voltage baseline).
- **Open I/O & Publication Exports**:
  - Clean Vector **SVG** (`nature-light`, `dark-slides`, `mono-print`), **300 DPI PNG**, **True Vector PDF**, **SPICE `PWL(...)`**, **Generic `(t_ns, V_mV)` CSV**, **AWG Normalized `[-1, 1]` CSV**, **Tolerant Oscilloscope CSV Overlay**, **URL Hash Sharing**, and **Standalone Python/Matplotlib Reproduction Scripts**.
- **Zero-DOM Core + CLI**: `@inkwave/core` runs identically in Node.js and browsers; `@inkwave/cli` renders, lints, and exports from CI/terminal.

---

## Quickstart

```bash
npm install
npm run test        # Run @inkwave/core Vitest suite
npm run build       # Build core, cli, and web app
npm run dev         # Launch interactive Web Workbench
```

### CLI Usage

```bash
node packages/cli/dist/cli.js render wave.json5 -o fig1.svg --skin nature-light --lang en
node packages/cli/dist/cli.js lint wave.json5
node packages/cli/dist/cli.js export wave.json5 --format py -o reproduce.py
```

---

## Clean-Room Policy, Trademarks & Commercial / Legal Notices

1. **Clean-Room Isolation**: InkWave ships **only** generic textbook presets and synthetic demonstration datasets. No proprietary vendor waveform binaries, confidential printhead tables, or reverse-engineered vendor protocols are included. Custom adapters can be registered locally in private downstream projects via `@inkwave/core`'s typed `createRegistry()` API.
2. **Trademarks & Non-Affiliation**: All third-party company, printhead, and instrument names mentioned above (including Fujifilm Dimatix, Epson, Ricoh, Kyocera, Konica Minolta, Xaar, Toshiba Tec, Tektronix, Keysight, Rigol, LTspice, and WaveDrom) are trademarks or registered trademarks of their respective owners. They are cited solely for descriptive and educational nominative reference. InkWave is an independent open-source project and is **not** affiliated with, sponsored by, or endorsed by any printhead or instrument manufacturer.
3. **Hardware Safety & Liability Disclaimer**: InkWave is provided **"AS IS"** under the [MIT License](LICENSE) without warranty of any kind. Piezo inkjet printheads operate at high voltages and often feature floating/switching electrodes; improper waveforms or single-ended probing can cause irreversible actuator delamination, thermal damage, or electronics failure. **Do not** use simulated outputs to drive physical hardware without independent electrical, thermal, and manufacturer-approved qualification.
4. **Commercial & Patent Freedom-to-Operate (FTO) Notice**: While the InkWave software itself is permissively MIT-licensed (with 100% permissive runtime dependencies and optional Google Fonts under OFL 1.1 with local system-font fallback), specific multi-pulse, grayscale, or acoustic-cancellation waveform recipes authored by users may be covered by third-party patents in certain jurisdictions. Commercial users are solely responsible for conducting their own patent FTO review before manufacturing or commercializing specific drive waveforms.
