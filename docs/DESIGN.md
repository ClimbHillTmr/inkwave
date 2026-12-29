# InkWave Architecture & Specification (`docs/DESIGN.md`)

## 1. Monorepo Structure
- `packages/core` (`@inkwave/core`): Zero-DOM TypeScript library containing JSON5 parser + comment-preserving numeric span patcher, dual-mode waveform compiler (`pwl` + `shared-wall` with `left-aligned` LHJ / `right-aligned` RJH grayscale alignment), `float64` Bogy–Talke 1D & Helmholtz LEM solvers with multi-lobe sub-drop accumulation, momentum-flux drop velocity, and off-channel (`vOff`) verification, phase-neighbor crosstalk advisor (Voit 2011), meniscus recovery & first-drop latency advisor (Ravasio 2016 + Hoath 2018), frequency-response Helmholtz calibration (Hoath 2015), dimensionless fluidics advisor (`Oh`, `Z`, `We`, `Re`, Laplace `P_cap`, `T_a`), Web-Worker-ready dual volume–velocity 1D/2D sweep (Reinhold 2010) & 4-parameter multi-topology time-domain calibration, DRC linter with provenance gating, open codecs, pure subtractive SVG renderer, and v2 zero-fork plugin registry.
- `packages/cli` (`@inkwave/cli`): Thin Node.js CLI wrapping `@inkwave/core` (`render`, `lint`, `info`, `latency`, `sweep`, `calibrate`, `export`) with global repeatable `--plugin-pack <path.json>`.
- `apps/web` (`@inkwave/web`): Vite + React 19 + TypeScript + Tailwind v4 + CodeMirror 6 + Web Worker interactive workbench with `ErrorBoundary`, provenance badges, crosstalk & latency advisors, dual volume–velocity sweep heatmaps, frequency-response calibration tab, and Zero-Fork Plugin Pack loader.

## 2. Parameter Provenance Taxonomy & DRC Policy
Every built-in `HeadProfile` constraint, physics default, and analytical model coefficient carries an explicit `ParameterProvenance` record (`{ level, source, date, applicability?, notes?, uncertain? }`):

| Level | Meaning | Default DRC Severity |
| :--- | :--- | :--- |
| `official_spec` | Manufacturer-published datasheet specification (reserved for private/external plugin packs) | None |
| `literature` | Published peer-reviewed paper or conference proceeding | None |
| `measured` | Bench-calibrated experimental measurement (reserved for private/external plugin packs) | None |
| `textbook` | Standard textbook order-of-magnitude envelope or governing law | None |
| `assumption` | Uncalibrated synthetic placeholder or uncited heuristic (`uncertain: true`) | `warn` |

- **Public Clean-Room Guarantee**: Built-in profiles and default analytical models contain **zero** `official_spec` or `measured` claims (enforced automatically by `packages/core/tests/cleanroom.test.ts`).
- **DRC Rules**:
  - `provenance-missing` (`warn`): active parameter lacks provenance metadata.
  - `provenance-assumption` (`warn` by default): active parameter uses an uncalibrated `assumption` placeholder. Passing `--allow-assumption-provenance` in CLI (or `allowAssumptionProvenance: true` in `runDrc()`) downgrades this rule to `info` for exploratory workflows.
- **GS6 Clean-Room Baseline Policy**:
  - The legacy profile `generic-shared-wall-fine` has been retired from built-in defaults (silently aliased to `generic-shear-sharedwall` in `getHeadProfileById()` for backwards compatibility).
  - `generic-shared-wall-mid` is anchored to the public **GS6 (~6 pL nominal sub-drop class)** scale (`nominalDropClass_pl: 6.0`, `literature`), with `nozzleDiameter_um: 27.8` tagged as `assumption` derived via cubic-root geometric scaling from the published GS12 (12 pL, 35 µm) reference in Jackson & Condie (2019, IS&T Printing for Fabrication):
    $$D_{\text{GS6,est}} = 35 \times \left(\frac{6}{12}\right)^{1/3} \approx 27.8\,\mu\text{m}$$
    (For comparison, constant-slug $V^{1/2}$ scaling yields $\approx 24.8\,\mu\text{m}$; actual GS6 geometry is not measured or bundled here.)

## 3. Physics, Literature Models & Empirical Heuristics

### 3.1 Bogy–Talke (1984) 1D Acoustic Cavity
Continuous PWL ramps and discrete shared-wall steps are discretized into voltage impulses $\Delta V_i$ on a uniform `dt_us` grid (`0.01 µs` default). Outward wall deflection ($+\Delta V$) induces negative cavity pressure ($-\Delta V$) that propagates and reflects across open-open boundaries (`m = 0..7`) with reflection coefficient $r_{\text{ref}} \in (0, 1)$ and one-way transit time $T_a$:
$$p(t) = \sum_i \sum_{m=0}^{7} (-\Delta V_i) \cdot s_m \cdot \left(1 - e^{-(t - t_{i,m})/\tau_r}\right) H(t - t_{i,m})$$
where $s_0 = 1$ and $s_m = (-1)^m r_{\text{ref}}^{m-1}(1 + r_{\text{ref}})$ for $m \ge 1$.

### 3.2 Helmholtz Lumped-Element Model (LEM)
Integrated via 4th-order Runge–Kutta in `float64`:
$$\ddot{p} + 2\zeta\omega_0 \dot{p} + \omega_0^2 p = -g \omega_0 \frac{dV}{dt}, \quad \omega_0 = 2\pi f_{\text{res}}$$

### 3.2b 5-Segment Viscothermal NCE (`physics/nceViscothermal.ts`)
Pure `float64` zero-DOM Radix-2 FFT/IFFT solving a 10×10 complex boundary-continuity system across 5 piecewise constant-property channel segments with planar-slit Womersley viscous factor $B(\omega) = 1 - \tanh(\lambda_v)/\lambda_v$ and small-$\omega$ Taylor regularization (Beltman 1998; Wijshoff 2010; Sivaramakrishnan & Boltryk 2014). Uses the attenuated wave basis $e^{-\gamma_j \xi}, e^{-\gamma_j(L_j-\xi)}$ with $\operatorname{Re}(\gamma_j) \ge 0$ to guarantee exponential boundedness at all frequencies.

### 3.2c Symmetric `Chamber/2 + C_m + D_jet` SPICE Ladder (`physics/spiceLadder.ts`)
Pure `float64` RK4 state-space solver for two symmetric 4-section distributed RLC chamber half-branches feeding a central nozzle (`R_n, L_n`) with parallel meniscus capillary compliance `C_m` and smooth Laplace threshold rectifier `D_jet` (Sivaramakrishnan & Boltryk 2014). `simulateMultiShotBurst()` carries full RLC and meniscus charge state across consecutive shots to quantify low- vs. high-frequency DoD acoustic modulation. `exportSpiceChamberNetlist()` writes runnable Ngspice/LTspice `.cir` circuit netlists.

### 3.2d One-Way Coupled Nozzle Break-Off & Level-Set BC (`physics/nozzleJetting.ts`)
Strict one-way coupling (no acoustic back-coupling): mass-conserving Lagrangian fluid discs driven by the upstream nozzle velocity pulse with exact axisymmetric Young-Laplace curvature and an unconditionally stable implicit tridiagonal Trouton extensional viscosity ($3\mu$) step (Eggers & Villermaux 2008; Liu et al. 2022). Reports `pinchOffStatus`, `pinchOffTime_us`, `ligamentAspectRatio`, `satelliteRiskScore`, and `rayleighCriticalRatio`, and `exportLevelSetBoundarySpec()` emits SI COMSOL 2D axisymmetric Level-Set boundary payloads with a $h_{\max} \le D/24$ mesh guard.

### 3.3 Multi-Lobe Nozzle Outflow, Velocity Proxy & Off-Channel Safety
After release time $t_{\text{rel}}$, whenever $p(t) > P_{\text{cap}}$, meniscus outflow proxy $q(t)$ evolves via $\tau_n \dot{q} + q = p(t) - P_{\text{cap}}$. Each positive ejection lobe is accumulated independently (`subdrop_volumes_pl`, `subdrop_count`) and summed into `vol_impulse_v_us` / `drop_vol_pl`. Per-lobe drop velocity (`drop_vel_m_s`, `subdrop_velocities_m_s`, `subdrop_vel_spread_m_s`) is computed via momentum-flux integration:
$$v_{\text{lobe}} = \kappa_v \cdot \frac{1000\,s_V}{A_n} \cdot \frac{\int q(t)^2\,dt}{\int q(t)\,dt}$$
with synthetic defaults `nozzle_diameter_um = 25` and `velocity_efficiency` $\kappa_v = 0.85$.

In `shared-wall` mode, the non-firing wall difference `vOff = (b0 - b2) * V_drive` is simulated over the full window ($t \ge 0$) to flag unintended off-channel ejection (`off-channel-jetting-risk`).
- **Placeholder Disclosure (`offChannelWarnRatio = 0.85`)**: The default 85% `P_cap` warning ratio (`DEFAULT_OFF_CHANNEL_WARN_RATIO`) is an uncited synthetic `assumption` placeholder. Replace it with a hardware-validated margin via `HeadProfileOverride` in a plugin pack.

### 3.4 Phase-Neighbor Linear Superposition Crosstalk (`physics/crosstalk.ts`)
- **Citation**: W. Voit, N. Jackson, K. Preckel, S. Iqbal, I. Reinhold, and W. Zapka, *"Evaluation of Crosstalk Effects in Inkjet Printing with Xaar 1001"*, Proc. IS&T NIP27 / Digital Fabrication 2011, pp. 97–100 (2011).
- **Equations**:
  $$\frac{\Delta v}{v_0} = \sum_{(\Delta n,\Delta k)} w_{v}(\Delta n,\Delta k)\,a(\Delta n,\Delta k), \quad \frac{\Delta V}{V_0} = \sum_{(\Delta n,\Delta k)} w_{V}(\Delta n,\Delta k)\,a(\Delta n,\Delta k)$$
  $$\Delta s\,[\mu\text{m}] = u_{\text{scan}}\,[\text{mm/s}] \cdot H\,[\text{mm}] \cdot \left(\frac{1}{v_{\text{eff}}} - \frac{1}{v_0}\right)$$
- **Physical Hierarchy**: In multi-phase shared-wall printheads ($P \ge 2$), the dominant source is the nearest **same-phase** neighbor ($\Delta n = \pm P, \Delta k = 0$), not the physically adjacent nozzle ($\Delta n = \pm 1$, which fires in a different phase). Voit et al. (2011) report `<4%` prediction error when weights are calibrated to the target printhead, ink, and firing frequency.
- **Defaults & Applicability**: Built-in weights are synthetic `assumption` placeholders (`same-phase` $\Delta n=\pm P$: $w_v=-0.045, w_V=-0.030$; `physical-adjacent` $\Delta n=\pm 1$: $w_v=-0.008, w_V=-0.005$). Valid in the linear regime $|\Delta v/v_0| \le 25\%$, $v_{\text{eff}} \ge 0.5\,v_0$. Inject measured weights via `InkWavePluginPack.crosstalkOverrides`.

### 3.5 Meniscus Recovery & First-Drop Latency (`physics/meniscusLatency.ts`)
- **Citations**:
  1. C. S. Ravasio, S. D. Hoath, G. D. Martin, P. Boltryk, and M. Dorrestijn, *"Meniscus Motion Inside A DoD Inkjet Print-Head Nozzle"*, Proc. IS&T NIP32 / Printing for Fabrication 2016 (2016).
  2. S. D. Hoath, P. Boltryk, C. S. Ravasio, I. Menicou, and M. Dorrestijn, *"Meniscus Motion in Piezo-Drop on Demand Inkjet Printing"*, Proc. IS&T NIP34 / Printing for Fabrication 2018 (2018).
- **Equations**:
  - Linear retraction depth: $z_0(u) = c_z D_n u$
  - Exponential capillary recovery time: $t_r(u) = t_{r0}\,\kappa_{\text{fluid}}\,e^{\beta_r u}$, where $\kappa_{\text{fluid}} = (\eta/10)(32/\sigma)(D_n/25)$
  - Pseudo-refill speed: $v_r = z_0 / t_r$
  - Damped harmonic residual oscillation envelope: $\tau_{\text{osc}} = Q / (\pi f_H)$, $\mathcal{E}(t_{\text{idle}}) = e^{-t_{\text{idle}}/\tau_{\text{osc}}}$
  - Refill residual (95% recovery at $t_r$): $r_{\text{refill}}(t_{\text{idle}}) = e^{-3 t_{\text{idle}}/t_r}$
  - First-drop prediction intervals combine mean capillary-refill bias with phase-uncertain oscillation half-band scaled by `intervalUncertaintyScale` (`1.5×` for `assumption`, `1.0×` for `measured` overrides) plus irreducible jitter floors, mapped to arrival-time shift $\Delta t_{\text{arr}}$ at standoff $H$.
- **Defaults & Applicability Guard**: All 11 numeric scaling constants are synthetic `assumption` placeholders. Valid for normalized excess drive $u \in [0.1, 2.0]$, $Q \in [1.5, 25]$, and idle time $1\,\mu\text{s} \text{–} 50\,\text{ms}$. Above **`evaporativeOnset_ms = 1000 ms`**, the solver classifies `riskTier = "out-of-domain"` and warns that solvent evaporation / decap dominates beyond the capillary-acoustic recovery regime.

### 3.6 Frequency-Response Helmholtz Calibration (`physics/calibrate.ts`)
- **Citation**: S. D. Hoath, *"A Simple Model for DoD Inkjet Frequency Response"*, Proc. IS&T NIP31 / Digital Fabrication 2015, pp. 8–12 (2015).
- **Equations**:
  - Optimum pulse width: $\mathrm{OPW} = \frac{1}{2 f_H} = \frac{500}{f_{H,\text{kHz}}}\,[\mu\text{s}]$
  - Steady-state periodic response factor ($a = 2\pi f_{\text{d}}/f$, $b = \pi f_H / (Q f)$):
    $$R(f) = \frac{1 - \cos(a)\,e^{-b}}{(1 - e^{-b})^2 + 4 e^{-b}\sin^2(a/2)}$$
  - Finite $N$-pulse burst response ($R(1,f) = 1$, $\lim_{N\to\infty} R(N,f) = R(f)$):
    $$R(N, f) = \frac{(1 - \cos(a)\,e^{-b})(1 - \cos(Na)\,e^{-Nb}) + \sin(a)\sin(Na)\,e^{-(N+1)b}}{(1 - e^{-b})^2 + 4 e^{-b}\sin^2(a/2)}$$
- **Applicability & Non-Misattribution**:
  - The closed-form zero-phase ($\phi = 0$) model strictly applies when drive pulse width $\approx \mathrm{OPW} = 1/(2 f_H)$ in a linear single-mode Helmholtz cavity ($Q > 0.5$).
  - Built-in `SYNTHETIC_FREQ_SWEEP_CSV` uses strictly synthetic GS6-scale parameters (`f_H = 140 kHz`, `Q = 5.0`).
  - **Explicit Non-Misattribution**: Published literature values for XJ1001 ($f_H \approx 188\,\text{kHz}$, $Q \approx 6.5\text{–}7$) apply **exclusively** to that published printhead and **must not** be attributed to generic profiles or other printhead models.

### 3.7 Dual Volume–Velocity Sweep (`physics/sweep.ts`)
- **Citation**: I. Reinhold, W. Voit, M. Müller, and W. Zapka, *"Inkjet Printing of Phase-Change Materials With Xaar1001 Printheads"*, Proc. IS&T NIP26 / Digital Fabrication 2010, pp. 319–322 (2010).
- **Window Classification**: Every 1D/2D sweep cell is evaluated against `SweepTargetSpec` (`targetVol_pl ± volTol_pl`, `targetVel_m_s ± velTol_m_s`, `maxSubdropVelSpread_m_s`), classifying `"both-pass"`, `"vol-pass-vel-fail"`, `"vol-fail-vel-pass"`, `"both-fail"`, or `"no-jet"`. The `"vol-pass-vel-fail"` flag catches the Reinhold (2010) trap where sub-drop volume tracks linearly within spec while drop velocity error or inter-subdrop spread reaches the **`1.5 m/s` worst-case benchmark**.

### 3.8 Dimensionless Fluidics Advisor (`physics/fluidics.ts`)
Computes textbook Fromm / Reis–Derby numbers from $(\eta, \sigma, \rho, D, L, c_{\text{eff}}, v)$:
$$\mathrm{Oh} = \frac{\eta}{\sqrt{\rho \sigma D}}, \quad Z = \frac{1}{\mathrm{Oh}}, \quad P_{\text{cap}} = \frac{4\sigma}{D}, \quad T_a = \frac{L}{c_{\text{eff}}}, \quad \mathrm{We} = \frac{\rho v^2 D}{\sigma}$$
- **Empirical Meniscus Window Heuristic**: By default, `recommended_meniscus_mbar` uses `[-22%, -12%] · P_cap` clamped to `[-35, -1.0] mbar` (`DEFAULT_MENISCUS_HEURISTIC`). This is strictly an **uncited empirical engineering heuristic** (`level: "assumption"`), not a literature correlation. Override with datasheet or measured operating windows via `FluidicsInput.meniscusOverride` or `InkWavePluginPack.fluidicsOverrides`.

## 4. Zero-Fork Plugin Pack Architecture (`InkWavePluginPack` v2)
External or private repositories extend InkWave at runtime without forking or contaminating the public tree. Both `@inkwave/core`'s `validatePluginPack()` and `createRegistry()` support v1.0 and v2.0 packs with deterministic replay on unregister and recursive `__proto__` / `constructor` / `prototype` guards:

```json
{
  "schemaVersion": "2.0",
  "id": "my-lab-pack",
  "name": "Local Lab Profiles & Measured Overrides",
  "version": "2.0.0",
  "notice": "Local research pack — offline simulation only",
  "headProfiles": [],
  "headProfileOverrides": [
    {
      "targetProfileId": "generic-shared-wall-mid",
      "constraints": { "nozzleDiameter_um": 27.8, "offChannelWarnRatio": 0.80 },
      "defaultPhysics": { "bogyTalke": { "t_a_us": 2.4 } },
      "provenance": {
        "offChannelWarnRatio": { "level": "measured", "source": "Lab bench test", "date": "2026-12-29" }
      }
    }
  ],
  "crosstalkOverrides": [
    {
      "id": "lab-xtalk",
      "headProfileId": "generic-shared-wall-mid",
      "phaseCount": 3,
      "weights": [
        { "deltaNozzle": -3, "deltaCycle": 0, "weightVel": -0.04, "weightVol": -0.03, "kind": "same-phase" },
        { "deltaNozzle": 3, "deltaCycle": 0, "weightVel": -0.04, "weightVol": -0.03, "kind": "same-phase" }
      ],
      "provenance": { "level": "measured", "source": "Pattern test", "date": "2026-12-29" }
    }
  ],
  "meniscusLatencyOverrides": [
    {
      "id": "lab-latency",
      "headProfileId": "generic-shared-wall-mid",
      "coefficients": { "baseRecoveryTime_us": 45, "evaporativeOnset_ms": 1000 },
      "provenance": { "level": "measured", "source": "Strobe imaging", "date": "2026-12-29" }
    }
  ],
  "frequencyResponsePriors": [
    {
      "id": "lab-freq-prior",
      "headProfileId": "generic-shared-wall-mid",
      "f_h_khz": 140,
      "q_factor": 5.0,
      "subdropCount": 3,
      "fitBounds": { "f_h_khz": [90, 200], "q_factor": [1.5, 15] },
      "provenance": { "level": "measured", "source": "Frequency sweep", "date": "2026-12-29" }
    }
  ],
  "fluidicsOverrides": [
    {
      "id": "lab-meniscus-window",
      "headProfileId": "generic-shared-wall-mid",
      "window_mbar": [-18, -10],
      "provenance": { "level": "measured", "source": "Manifold spec", "date": "2026-12-29" }
    }
  ],
  "calibrationDatasets": [
    {
      "id": "lab-freq-csv",
      "name": "Lab Frequency Sweep",
      "kind": "frequency-response",
      "headProfileId": "generic-shared-wall-mid",
      "csv": "freq_khz,drop_vel_m_s\n10,6.0\n20,5.8"
    }
  ]
}
```

- `calibrationDatasets[].kind` supports `"time-domain"` (default for v1.0 compatibility) and `"frequency-response"`.
- **CLI Loading**: repeatable `--plugin-pack <path.json>` on any `@inkwave/cli` command.
- **Web Loading Channels** (`apps/web/src/pluginLoader.ts`):
  1. **Local Dev/Preview Middleware (`INKWAVE_PLUGIN_PACK_FILE`)** served over loopback with `Cache-Control: no-store`.
  2. **Global Injection**: `window.__INKWAVE_PLUGIN_PACKS__`.
  3. **Restricted Query Parameter**: `?pluginPack=<url>` strictly allowlisted to relative `/...` or `localhost` / `127.0.0.1`.
  4. **Offline File Upload**: client-side *"Load plugin pack JSON"* button (never serialized into URL hash shares).

## 5. Clean-Room & Legal Boundary
- Built-in presets, profiles, and demo CSVs use strictly synthetic textbook parameters; zero confidential vendor files, proprietary binaries, hex opcodes, or unpublished experimental calibrations are bundled.
- Enforced automatically in CI by `packages/core/tests/cleanroom.test.ts` (forbidden-token scanner, provenance honesty check, zero-DOM check on `packages/core/src/`, XJ1001 non-misattribution guard, and blocked `*plugin_pack*.json` guard).
- Third-party printhead/instrument names cited in documentation are nominative references to public literature paradigms only, with no implied affiliation or binary compatibility.
