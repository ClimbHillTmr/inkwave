import type {
  FluidicsInput,
  FluidicsRegime,
  FluidicsResult,
  MeniscusWindowOverride
} from "../types.js";

const DEFAULT_ACOUSTIC_SPEED_M_S = 1200;
const PROVENANCE_DATE = "2026-12-29";

/**
 * Empirical meniscus negative-pressure heuristic (`[-22%, -12%] · P_cap`, clamped to `[-35, -1.0] mbar`).
 *
 * NOTE: This window is strictly an empirical engineering heuristic with NO literature citation.
 * Actual static/recirculating meniscus backpressure windows depend strongly on printhead manifold
 * architecture, recirculation flow differential, nozzle-plate wetting, and ink degassing.
 * Override with a datasheet or measured operating window via `input.meniscusOverride` or
 * `InkWavePluginPack.fluidicsOverrides`.
 */
export const DEFAULT_MENISCUS_HEURISTIC: MeniscusWindowOverride = {
  fractionOfPCap: [-0.22, -0.12],
  clamp_mbar: [-35.0, -1.0],
  minLaplaceWarn_mbar: 25.0,
  label: "Empirical Laplace-fraction heuristic",
  provenance: {
    level: "assumption",
    source:
      "InkWave empirical heuristic ([-22%, -12%] · P_cap clamped to [-35, -1] mbar; no literature citation)",
    date: PROVENANCE_DATE,
    applicability:
      "Preliminary non-recirculating capillary estimate only; replace with head datasheet or measured operating window via InkWavePluginPack",
    notes: "Heuristic fallback without literature citation",
    uncertain: true
  }
};

function assertPositiveFinite(value: number, name: string): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a strictly positive finite number`);
  }
}

/**
 * Pure textbook dimensionless fluidics & capillary jetting-window advisor
 * (Fromm 1984; Reis & Derby 2000; Derby 2010 Annu. Rev. Mater. Res.).
 *
 * Units:
 *   - viscosity_cp: dynamic viscosity in cP (= mPa·s = 1e-3 Pa·s)
 *   - surfaceTension_mn_m: surface tension in mN/m (= 1e-3 N/m)
 *   - density_kg_m3: fluid density in kg/m^3
 *   - nozzleDiameter_um: circular nozzle orifice diameter in µm (= 1e-6 m)
 *   - cavityLength_mm: optional 1D acoustic cavity length in mm
 *   - acousticSpeed_m_s: optional effective sound speed in m/s (default 1200 m/s)
 *   - jetVelocity_m_s: optional target droplet velocity in m/s
 */
export function computeFluidicsWindow(input: FluidicsInput): FluidicsResult {
  assertPositiveFinite(input.viscosity_cp, "viscosity_cp");
  assertPositiveFinite(input.surfaceTension_mn_m, "surfaceTension_mn_m");
  assertPositiveFinite(input.density_kg_m3, "density_kg_m3");
  assertPositiveFinite(input.nozzleDiameter_um, "nozzleDiameter_um");

  const eta_pa_s = input.viscosity_cp * 1e-3;
  const sigma_n_m = input.surfaceTension_mn_m * 1e-3;
  const rho = input.density_kg_m3;
  const d_m = input.nozzleDiameter_um * 1e-6;

  // Oh = eta / sqrt(rho * sigma * D), Z = 1 / Oh
  const ohnesorge_oh = eta_pa_s / Math.sqrt(rho * sigma_n_m * d_m);
  const z_number = 1 / ohnesorge_oh;

  // Laplace capillary breakthrough pressure for circular orifice: P_cap = 4 * sigma / D (Pa -> mbar)
  const laplace_p_cap_pa = (4 * sigma_n_m) / d_m;
  const laplace_p_cap_mbar = laplace_p_cap_pa * 1e-2;

  const warnings: string[] = [];

  // Resolve meniscus holding backpressure window: explicit override (plugin/measured) vs empirical heuristic.
  const override = input.meniscusOverride;
  let recommended_meniscus_mbar: [number, number];
  let meniscus_window_source: "heuristic" | "override";
  let meniscus_window_provenance = { ...DEFAULT_MENISCUS_HEURISTIC.provenance };
  const minLaplaceWarn = override?.minLaplaceWarn_mbar ?? DEFAULT_MENISCUS_HEURISTIC.minLaplaceWarn_mbar ?? 25;

  if (override?.window_mbar) {
    const [wMin, wMax] = override.window_mbar;
    if (!Number.isFinite(wMin) || !Number.isFinite(wMax) || wMin > wMax) {
      throw new RangeError(
        "meniscusOverride.window_mbar must be a finite [min_mbar, max_mbar] tuple with min <= max"
      );
    }
    recommended_meniscus_mbar = [Number(wMin.toFixed(2)), Number(wMax.toFixed(2))];
    meniscus_window_source = "override";
    meniscus_window_provenance = { ...override.provenance };
    if (wMax > 0) {
      warnings.push(
        `Meniscus override upper bound (${wMax.toFixed(2)} mbar > 0) implies positive gauge pressure and nozzle weeping risk.`
      );
    }
    if (Math.abs(wMin) >= laplace_p_cap_mbar) {
      warnings.push(
        `Meniscus override lower bound (${wMin.toFixed(2)} mbar) meets or exceeds Laplace breakthrough pressure (${laplace_p_cap_mbar.toFixed(1)} mbar): air ingestion risk.`
      );
    }
  } else if (override?.fractionOfPCap) {
    const [fMin, fMax] = override.fractionOfPCap;
    if (!Number.isFinite(fMin) || !Number.isFinite(fMax) || fMin > fMax) {
      throw new RangeError(
        "meniscusOverride.fractionOfPCap must be a finite [minFrac, maxFrac] tuple with min <= max"
      );
    }
    const clamp = override.clamp_mbar;
    let lo = fMin * laplace_p_cap_mbar;
    let hi = fMax * laplace_p_cap_mbar;
    if (clamp) {
      lo = Math.max(clamp[0], lo);
      hi = Math.min(clamp[1], hi);
    }
    const minMeniscus = Number(lo.toFixed(2));
    const maxMeniscus = Number(hi.toFixed(2));
    recommended_meniscus_mbar =
      minMeniscus <= maxMeniscus ? [minMeniscus, maxMeniscus] : [maxMeniscus, minMeniscus];
    meniscus_window_source = "override";
    meniscus_window_provenance = { ...override.provenance };
    if (recommended_meniscus_mbar[1] > 0) {
      warnings.push(
        `Meniscus override upper bound (${recommended_meniscus_mbar[1].toFixed(2)} mbar > 0) implies positive gauge pressure and nozzle weeping risk.`
      );
    }
    if (Math.abs(recommended_meniscus_mbar[0]) >= laplace_p_cap_mbar) {
      warnings.push(
        `Meniscus override lower bound (${recommended_meniscus_mbar[0].toFixed(2)} mbar) meets or exceeds Laplace breakthrough pressure (${laplace_p_cap_mbar.toFixed(1)} mbar): air ingestion risk.`
      );
    }
  } else {
    // Empirical heuristic (NO literature citation): [-22%, -12%] of P_cap clamped to [-35, -1.0] mbar.
    const [fMin, fMax] = DEFAULT_MENISCUS_HEURISTIC.fractionOfPCap!;
    const [cMin, cMax] = DEFAULT_MENISCUS_HEURISTIC.clamp_mbar!;
    const minMeniscus = Number(Math.max(cMin, fMin * laplace_p_cap_mbar).toFixed(2));
    const maxMeniscus = Number(Math.min(cMax, fMax * laplace_p_cap_mbar).toFixed(2));
    recommended_meniscus_mbar =
      minMeniscus <= maxMeniscus ? [minMeniscus, maxMeniscus] : [maxMeniscus, minMeniscus];
    meniscus_window_source = "heuristic";
  }

  let regime: FluidicsRegime;
  if (z_number < 1) {
    regime = "viscous-damped";
    warnings.push(
      "Z < 1 (Oh > 1): viscous dissipation dominates; droplet pinch-off is likely inhibited without ink heating or viscosity reduction."
    );
  } else if (z_number < 2) {
    regime = "marginal-viscous";
    warnings.push(
      "1 <= Z < 2: high viscous damping; narrow firing window requiring elevated drive amplitude or gentle heating."
    );
  } else if (z_number <= 10) {
    regime = "printable-window";
  } else if (z_number <= 14) {
    regime = "high-z-marginal";
    warnings.push(
      "10 < Z <= 14: low-viscosity regime with elevated ligament/satellite sensitivity; consider active cross-cut or lower drive voltage."
    );
  } else {
    regime = "satellite-prone";
    warnings.push(
      "Z > 14: strongly satellite-prone low-viscosity regime; active tail-cutting / damping waveform and tight meniscus control are recommended."
    );
  }

  if (laplace_p_cap_mbar < minLaplaceWarn) {
    warnings.push(
      `Low Laplace capillary pressure (${laplace_p_cap_mbar.toFixed(1)} mbar < ${minLaplaceWarn} mbar): heightened sensitivity to meniscus vacuum drift and air ingestion.`
    );
  }

  let acoustic_period_ta_us: number | undefined;
  if (input.cavityLength_mm !== undefined) {
    assertPositiveFinite(input.cavityLength_mm, "cavityLength_mm");
    const c_m_s = input.acousticSpeed_m_s ?? DEFAULT_ACOUSTIC_SPEED_M_S;
    assertPositiveFinite(c_m_s, "acousticSpeed_m_s");
    // T_a = L / c_eff -> (mm * 1e-3 m) / (m/s) * 1e6 us/s = L_mm * 1000 / c_m_s
    acoustic_period_ta_us = Number(((input.cavityLength_mm * 1000) / c_m_s).toFixed(4));
  }

  let weber_we: number | undefined;
  let reynolds_re: number | undefined;
  if (input.jetVelocity_m_s !== undefined) {
    assertPositiveFinite(input.jetVelocity_m_s, "jetVelocity_m_s");
    const v = input.jetVelocity_m_s;
    weber_we = (rho * v * v * d_m) / sigma_n_m;
    reynolds_re = (rho * v * d_m) / eta_pa_s;
    if (weber_we < 4) {
      warnings.push(
        `We = ${weber_we.toFixed(2)} < 4: jet kinetic energy is near capillary pinch-off threshold; droplet may fail to detach.`
      );
    } else if (weber_we > 100) {
      warnings.push(
        `We = ${weber_we.toFixed(1)} > 100: excessive impact Weber number; elevated risk of substrate splashing.`
      );
    }
  }

  return {
    ohnesorge_oh: Number(ohnesorge_oh.toFixed(6)),
    z_number: Number(z_number.toFixed(4)),
    weber_we: weber_we !== undefined ? Number(weber_we.toFixed(4)) : undefined,
    reynolds_re: reynolds_re !== undefined ? Number(reynolds_re.toFixed(4)) : undefined,
    laplace_p_cap_mbar: Number(laplace_p_cap_mbar.toFixed(3)),
    acoustic_period_ta_us,
    regime,
    recommended_meniscus_mbar,
    meniscus_window_source,
    meniscus_window_provenance,
    warnings
  };
}
