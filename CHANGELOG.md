# Changelog

## [0.3.0] - 2026-12-25
### Added
- **Multi-Drop Outflow Accumulation & Sub-Drop Breakdown**: Fixed both `simulateBogyTalke1D()` and `simulateHelmholtzLEM()` so grayscale waveforms accumulate volume across **all** positive ejection lobes (`subdrop_volumes_pl`, `subdrop_count`) instead of halting after the first lobe.
- **Shared-Wall LHJ/RJH Alignment & Off-Channel (`vOff`) Safety**:
  - Wired `SharedWallSpec.alignment` (`left-aligned` LHJ vs `right-aligned` RJH) through the compiler, multi-slot grayscale padding, DRC, Web UI toggle, and SVG headers.
  - Added off-channel (`vOff`) acoustic simulation (`sim.offChannel`) and new DRC rule `off-channel-jetting-risk` to catch unintended non-firing ejection or narrow safety margins.
  - Added slot-aware `fMax_khz` and `maxScanSpeed_mm_s` (at configurable `targetDpi`) to DRC reports.
- **Dimensionless Fluidics Advisor (`computeFluidicsWindow`)**: New analytical textbook module + Web tab computing `Oh`, `Z = 1/Oh`, `We`, `Re`, Laplace `P_cap = 4σ/D`, `T_a = L/c_eff`, regime badges, recommended meniscus backpressure window, `Z > 14` satellite alerts, and one-click `T_a` sync to the workbench.
- **Upgraded 4-Parameter & Multi-Topology Calibration**: `calibratePhysicsModel()` now fits `tau_n_us`, broadens search bounds (`t_a_us ∈ [1.2, 6.0] µs`, `f_res_khz ∈ [60, 300] kHz`), and supports multi-topology joint calibration via `waveformsById` + `CalibrationPoint.waveform_id`.
- **Zero-Fork Plugin Pack Architecture (`InkWavePluginPack`)**:
  - Added `registerPluginPack()`, `unregisterPluginPack()`, `listPluginPacks()`, and `validatePluginPack()` to `@inkwave/core`.
  - Added clean-room Vite middleware (`INKWAVE_PLUGIN_PACK_FILE` -> `/__inkwave_plugin_pack.json`) and browser startup loader (`window.__INKWAVE_PLUGIN_PACKS__`, `VITE_PLUGIN_PACK_ENDPOINT`, `?pluginPack=<relative-or-localhost-url>`, plus offline JSON file import) with active pack notice banner.
- **Synthetic Shared-Wall Profiles & Presets**: Added `generic-shared-wall-fine` (~1 pL class) and `generic-shared-wall-mid` (~6 pL class) profiles plus 4 new synthetic presets (#7 Fine-Drop Cross-Cut, #8 Mid-Drop RJH Grayscale, #9 Mid-Drop LHJ Comparison, #10 Non-Jetting Meniscus Agitation).
- **CLI v0.3.0 & Test Suite**: Added `info`, `sweep`, and `calibrate` subcommands plus `--compare`, `--grayscale`, `--scope`, `--dpi`, `--fail-on-warn`, and automated Vitest suites for `@inkwave/cli`, `@inkwave/web` plugin security, and repository-wide clean-room token & zero-DOM guardrails (`cleanroom.test.ts`, `.github/workflows/ci.yml`, `AGENTS.md`).
- **2026-12-24 Single-Screen Workbench & Subtractive Visual Polish**: Achieved 100dvh single-screen desktop instrument shell, DemoLab subtractive SVG skins, 3-size typography discipline, full 6-parameter physics tuning sliders, and unclipped post-pulse acoustic tail rendering.

### Fixed
- Fixed SPICE `PWL(...)` import stripping `+` in scientific notation (`1e+3`, `+24V`) while still handling multi-line `+` continuations.
- Fixed `kind: "step"` instantaneous jumps bypassing `slew-exceeded` DRC and rejected mismatched shared-wall track lengths instead of silently truncating.
- Added React `ErrorBoundary` and crash-safe compile/simulate/DRC handling in `App.tsx`, controlled preset selector sync, comment-preserving slew dragging, and reactive worker re-sync + stale-response guards in `SweepPanel` and `CalibrationPanel`.
- Upgraded `generatePythonScript()` to respect both `bogy-talke-1d` and `lem-helmholtz` engines with full nozzle outflow integration, and upgraded `alignScopeTrace()` to auto-estimate vertical DC offset `dv_offset_v`.

## [0.2.0] - 2026-12-07
### Added
- **Grayscale Multi-Level Overlay & Legend**: `renderWaveformSvg()` now supports `showGrayscaleOverlay` and compact overlay legends (`Active`, `Other GL`, `Baseline A`, `Scope`) across all 3 publication skins.
- **Workbench Interactive Enhancements**:
  - `GL0..GLk` quick switcher bar + `Overlay All Levels` toggle directly above the canvas.
  - Direct click-to-toggle `0/1` on `b1`/`b2`/`b0` tracks right on the SVG canvas in `shared-wall` mode.
  - Crosshair telemetry bar now includes instantaneous `dV/dt (V/µs)` and aligned scope `V_meas (V)`.
  - Preset #5 (`scope-overlay-demo`) auto-loads and aligns the synthetic oscilloscope trace on selection.
  - Global `Ctrl+Z / Cmd+Z` & `Ctrl+Y / Cmd+Shift+Z` shortcuts and proper Undo history capture after canvas node drags.
  - Locale auto-detection (`zh` / `en`) persisted in `localStorage`.
- **2D Sweep & Calibration Upgrades**:
  - `SweepPanel`: Drop Volume vs. Residual Ringing metric toggle, axis ticks, gradient colorbar, and hover coordinate readout.
  - `CalibrationPanel`: Cancel button for Worker jobs, side-by-side Parity & Residual SVG plots, and one-click `Apply Fitted Params` back into the active waveform.
- **Export / Import Upgrades**: Added `600 DPI PNG`, synchronized canvas overlays during export, and `Import SPICE / CSV / JSON5` in `ExportModal`.
- **Visual Documentation**: Chinese-default `README.md` (`README.en.md` for English) with live workbench screenshots, CLI-rendered vector SVG previews, and Mermaid architecture diagram.

### Fixed
- Implemented `getPresetDocument(presetId)` in `@inkwave/core`.
- Fixed root `npm run typecheck` ordering so clean CI environments build `@inkwave/core` declarations before typechecking `@inkwave/cli`.

## [0.1.0] - 2026-12-07
- Initial Clean-Room release of `@inkwave/core`, `@inkwave/cli`, and `@inkwave/web` with Bogy–Talke 1D & Helmholtz LEM solvers, DRC linter, open codecs, and GitHub Pages deployment.
