# InkWave Architecture & Specification (`docs/DESIGN.md`)

## 1. Monorepo Structure
- `packages/core` (`@inkwave/core`): Zero-DOM TypeScript library containing JSON5 parser + comment-preserving numeric span patcher, dual-mode waveform compiler (`pwl` + `shared-wall` with `left-aligned` LHJ / `right-aligned` RJH grayscale alignment), `float64` Bogy–Talke 1D & Helmholtz LEM solvers with multi-lobe sub-drop accumulation & off-channel (`vOff`) verification, dimensionless fluidics advisor (`Oh`, `Z`, `We`, `Re`, Laplace `P_cap`, `T_a`), Web-Worker-ready 1D/2D sweep & 4-parameter multi-topology calibration, DRC linter, open codecs, pure subtractive SVG renderer, and zero-fork plugin registry.
- `packages/cli` (`@inkwave/cli`): Thin Node.js CLI wrapping `@inkwave/core` (`render`, `lint`, `info`, `sweep`, `calibrate`, `export`).
- `apps/web` (`@inkwave/web`): Vite + React 19 + TypeScript + Tailwind v4 + CodeMirror 6 + Web Worker interactive workbench with `ErrorBoundary`, Dimensionless Fluidics tab, and Zero-Fork Plugin Pack loader.

## 2. Physics & Fluidics Models
### 2.1 Bogy–Talke (1984) 1D Acoustic Cavity
Continuous PWL ramps and discrete shared-wall steps are discretized into voltage impulses $\Delta V_i$ on a uniform `dt_us` grid (`0.01 µs` default). Outward wall deflection ($+\Delta V$) induces negative cavity pressure ($-\Delta V$) that propagates and reflects across open-open boundaries (`m = 0..7`) with reflection coefficient $r_{\text{ref}} \in (0, 1)$ and one-way transit time $T_a$:
$$p(t) = \sum_i \sum_{m=0}^{7} (-\Delta V_i) \cdot s_m \cdot \left(1 - e^{-(t - t_{i,m})/\tau_r}\right) H(t - t_{i,m})$$
where $s_0 = 1$ and $s_m = (-1)^m r_{\text{ref}}^{m-1}(1 + r_{\text{ref}})$ for $m \ge 1$.

### 2.2 Helmholtz Lumped-Element Model (LEM)
Integrated via 4th-order Runge–Kutta in `float64`:
$$\ddot{p} + 2\zeta\omega_0 \dot{p} + \omega_0^2 p = -g \omega_0 \frac{dV}{dt}, \quad \omega_0 = 2\pi f_{\text{res}}$$

### 2.3 Multi-Lobe Inertial-Capillary Nozzle Outflow & Off-Channel Safety
After release time $t_{\text{rel}}$, whenever $p(t) > P_{\text{cap}}$, meniscus outflow proxy $q(t)$ evolves via $\tau_n \dot{q} + q = p(t) - P_{\text{cap}}$. Each positive ejection lobe is accumulated independently (`subdrop_volumes_pl`, `subdrop_count`) and summed into `vol_impulse_v_us` / `drop_vol_pl` so multi-drop grayscale stacks integrate across all sub-drops. In `shared-wall` mode, the non-firing wall difference `vOff = (b0 - b2) * V_drive` is simulated over the full window ($t \ge 0$) to detect unintended off-channel ejection (`off-channel-jetting-risk` DRC rule).

### 2.4 Dimensionless Fluidics Advisor (`computeFluidicsWindow`)
Computes textbook Fromm / Reis–Derby numbers from ink & nozzle parameters $(\eta, \sigma, \rho, D, L, c_{\text{eff}}, v)$:
$$\mathrm{Oh} = \frac{\eta}{\sqrt{\rho \sigma D}}, \quad Z = \frac{1}{\mathrm{Oh}}, \quad P_{\text{cap}} = \frac{4\sigma}{D}, \quad T_a = \frac{L}{c_{\text{eff}}}, \quad \mathrm{We} = \frac{\rho v^2 D}{\sigma}$$
Flags `Z < 1` (viscous-damped), `Z > 14` (satellite-prone low viscosity), and low Laplace pressure (`< 25 mbar`).

## 3. Zero-Fork Plugin Pack Architecture (`InkWavePluginPack`)
External or private repositories can extend InkWave at runtime without forking or contaminating the public open-source tree:

```ts
import { createRegistry, validatePluginPack, type InkWavePluginPack } from "@inkwave/core";

const reg = createRegistry();
reg.registerPluginPack({
  id: "my-lab-pack",
  name: "Local Lab Profiles & Datasets",
  version: "1.0.0",
  notice: "Local research pack — offline simulation only",
  headProfiles: [/* custom HeadProfile objects */],
  presets: [/* custom InkWaveJSON5 presets */],
  calibrationDatasets: [/* custom CSV datasets */],
  drcRules: [/* custom DRC rule functions */]
});
```

### Runtime Web Loading Channels
`apps/web/src/pluginLoader.ts` validates all external JSON payloads via `validatePluginPack()` from `@inkwave/core`:
1. **Local Dev/Preview Middleware (`INKWAVE_PLUGIN_PACK_FILE`)**: Setting `INKWAVE_PLUGIN_PACK_FILE=/abs/path/pack.json` and `VITE_PLUGIN_PACK_ENDPOINT=/__inkwave_plugin_pack.json` serves the local JSON pack over loopback with `Cache-Control: no-store`. Inactive when unset (including public GitHub Pages builds).
2. **Global Injection**: `window.__INKWAVE_PLUGIN_PACKS__`.
3. **Restricted Query Parameter**: `?pluginPack=<url>` strictly allowlisted to relative `/...` paths or `localhost` / `127.0.0.1` loopback origins.
4. **Offline File Upload**: Direct client-side *"Load plugin pack JSON"* button in the workbench.

## 4. Clean-Room & Legal Boundary
- Built-in presets, profiles, and demo CSVs use strictly synthetic textbook parameters; zero confidential vendor files, proprietary binaries, hex opcodes, or unpublished experimental calibrations are bundled.
- Enforced automatically in CI by `packages/core/tests/cleanroom.test.ts` (forbidden-token scanner + zero-DOM check on `packages/core/src/`).
- Third-party printhead/instrument names cited in documentation are nominative references to public textbook paradigms only, with no implied affiliation or binary compatibility.
