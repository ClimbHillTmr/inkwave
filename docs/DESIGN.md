# InkWave Architecture & Specification (`docs/DESIGN.md`)

## 1. Monorepo Structure
- `packages/core` (`@inkwave/core`): Zero-DOM TypeScript library containing JSON5 parser + comment-preserving numeric span patcher, dual-mode waveform compiler, `float64` Bogy–Talke 1D & Helmholtz LEM solvers, Web-Worker-ready parameter sweep & calibration routines, DRC linter, open codecs, pure SVG renderer, and plugin registry.
- `packages/cli` (`@inkwave/cli`): Thin Node.js CLI wrapping `@inkwave/core` (`render`, `lint`, `export`).
- `apps/web` (`@inkwave/web`): Vite + React + TypeScript + Tailwind v4 + CodeMirror 6 + Web Worker interactive workbench.

## 2. Physics Models
### 2.1 Bogy–Talke (1984) 1D Acoustic Cavity
Continuous PWL ramps and discrete shared-wall steps are discretized into voltage impulses $\Delta V_i$ on a uniform `dt_us` grid (`0.01 µs` default). Outward wall deflection ($+\Delta V$) induces negative cavity pressure ($-\Delta V$) that propagates and reflects across open-open boundaries (`m = 0..7`) with reflection coefficient $r_{\text{ref}} \in (0, 1)$ and one-way transit time $T_a$:
$$p(t) = \sum_i \sum_{m=0}^{7} (-\Delta V_i) \cdot s_m \cdot \left(1 - e^{-(t - t_{i,m})/\tau_r}\right) H(t - t_{i,m})$$
where $s_0 = 1$ and $s_m = (-1)^m r_{\text{ref}}^{m-1}(1 + r_{\text{ref}})$ for $m \ge 1$.

### 2.2 Helmholtz Lumped-Element Model (LEM)
Integrated via 4th-order Runge–Kutta in `float64`:
$$\ddot{p} + 2\zeta\omega_0 \dot{p} + \omega_0^2 p = -g \omega_0 \frac{dV}{dt}, \quad \omega_0 = 2\pi f_{\text{res}}$$

### 2.3 Inertial-Capillary Nozzle Outflow
After release time $t_{\text{rel}}$, once $p(t) > P_{\text{cap}}$, meniscus outflow proxy $q(t)$ evolves via $\tau_n \dot{q} + q = p(t) - P_{\text{cap}}$ while $q > 0$, yielding volume impulse $\int q\,dt$ and predicted drop volume $V_{\text{drop}}$ (`pL`).

## 3. Plugin Registry (`createRegistry()`)
```ts
import { createRegistry } from "@inkwave/core";

const reg = createRegistry();
reg.registerHeadProfile({ ... });
reg.registerDrcRule((compiled, profile, sim) => []);
```
Public web builds only accept pure JSON/CSV data payloads; proprietary codecs or hardware bridges belong strictly in private downstream packages importing `@inkwave/core`.

## 4. Clean-Room & Legal Boundary
- Built-in presets and profiles use strictly synthetic textbook parameters; no confidential vendor files, proprietary binaries, or unpublished experimental calibrations are bundled.
- Third-party printhead/instrument names cited in documentation are nominative references to public textbook paradigms only, with no implied affiliation or binary compatibility.

