# Changelog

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
