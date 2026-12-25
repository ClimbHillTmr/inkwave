# InkWave Repository Rules (`AGENTS.md`)

**InkWave** (`ClimbHillTmr/inkwave`) is a **PUBLIC, MIT-licensed, clean-room open-source** piezo inkjet DoD waveform workbench (`@inkwave/core`, `@inkwave/cli`, `@inkwave/web`).

## 1. Strict Clean-Room & IP Isolation Redlines

1. **Zero Proprietary / Confidential Materials**:
   - NEVER add third-party vendor binaries, proprietary `.txt`/`.plt`/`.cfg`/`.cwf` waveform files, vendor waveform IDs, NDA specifications, reverse-engineered memory/API offsets, hex opcodes, private rig hostnames/paths, or unpublished experimental measurements to this repository.
   - All built-in profiles (`packages/core/src/profiles.ts`), presets (`packages/core/src/presets.ts`), and demo CSVs MUST use strictly synthetic textbook parameters.
   - Automated clean-room guard: `packages/core/tests/cleanroom.test.ts` scans the repository for forbidden private tokens and enforces zero-DOM purity inside `packages/core/src/`.
2. **Zero-Fork Downstream Plugin Boundary**:
   - Private, vendor-specific, or lab-internal profiles, presets, codecs, DRC rules, and calibration datasets MUST remain strictly in external/private repositories and connect at runtime through `@inkwave/core`'s `createRegistry()` and `registerPluginPack(pack)` API.
   - Public web builds must accept only generic JSON/JSON5/CSV/SPICE data payloads and generic plugin-pack manifests — never bundle proprietary decoders or hardware drivers.
3. **Hardware Safety Boundary**:
   - InkWave is strictly an **offline simulation, teaching, DRC linting, and publication-figure tool**.
   - Never connect to physical printheads, drive electronics, cameras, or motion controllers, and never represent simulation output as hardware live-fire certification.

## 2. Architecture Constraints

- **`@inkwave/core`** (`packages/core`): **Zero-DOM** TypeScript library (`float64` physics, JSON5 parser, compiler, DRC, codecs, fluidics advisor, pure SVG renderer, plugin registry). Must never depend on `window`, `document`, React, or browser-only APIs.
- **`@inkwave/cli`** (`packages/cli`): Thin Node.js CLI wrapping `@inkwave/core`.
- **`@inkwave/web`** (`apps/web`): Client-only static Vite + React + Tailwind v4 + CodeMirror 6 + Web Worker workbench (zero backend, zero data upload).

## 3. Verification & Release Discipline

Run before committing or releasing:

```bash
npm run build --workspace=@inkwave/core
npm run typecheck
npm test
npm run build
```

- **GitHub Pages Deploy Guard**: Pushing to `origin/main` triggers `.github/workflows/pages.yml` and updates the live public site (`https://climbhilltmr.github.io/inkwave/`). Always verify `typecheck`, `test` (including `cleanroom.test.ts`), and `build` locally before pushing or tagging a release.
