import type { FluidicsInput, FluidicsRegime, FluidicsResult } from "../types.js";

const DEFAULT_ACOUSTIC_SPEED_M_S = 1200;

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

  // Safe textbook negative meniscus backpressure window inside Laplace margin:
  // ~[-22%, -12%] of P_cap, bounded to avoid deep degassing or weeping near 0 mbar.
  const minMeniscus = Number(Math.max(-35, -0.22 * laplace_p_cap_mbar).toFixed(2));
  const maxMeniscus = Number(Math.min(-1.0, -0.12 * laplace_p_cap_mbar).toFixed(2));
  const recommended_meniscus_mbar: [number, number] =
    minMeniscus <= maxMeniscus ? [minMeniscus, maxMeniscus] : [maxMeniscus, minMeniscus];

  const warnings: string[] = [];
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

  if (laplace_p_cap_mbar < 25) {
    warnings.push(
      `Low Laplace capillary pressure (${laplace_p_cap_mbar.toFixed(1)} mbar < 25 mbar): heightened sensitivity to meniscus vacuum drift and air ingestion.`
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
    warnings
  };
}
