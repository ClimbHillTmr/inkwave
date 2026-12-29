import type {
  CompiledWaveform,
  LevelSetBoundarySpec,
  NozzleJettingParams,
  NozzleJettingResult,
  PinchOffStatus,
  SimulationResult
} from "../types.js";

/**
 * Default fluidic & nozzle properties for generic clean-room one-way jetting analysis
 * (25 um orifice class, 9.0 cP, 30.0 mN/m, 1000 kg/m³, -5.0 mbar static meniscus).
 *
 * Literature basis:
 *   J. Eggers & E. Villermaux, "Physics of liquid jets", Rep. Prog. Phys. 71, 036601 (2008).
 *   S. Sivaramakrishnan & P. Boltryk, COMSOL Conference Cambridge (2014) — Tier-C one-way coupling.
 *   Y. Liu et al., Micromachines 13, 1695 (2022) — cross-cut tail shortening & satellite suppression.
 */
export const DEFAULT_NOZZLE_JETTING_PARAMS: Required<
  Pick<
    NozzleJettingParams,
    | "viscosity_cp"
    | "surfaceTension_mn_m"
    | "density_kg_m3"
    | "nozzleDiameter_um"
    | "meniscusPressure_mbar"
    | "maxTime_us"
    | "nGrid"
  >
> = {
  viscosity_cp: 9.0,
  surfaceTension_mn_m: 30.0,
  density_kg_m3: 1000.0,
  nozzleDiameter_um: 25.0,
  meniscusPressure_mbar: -5.0,
  maxTime_us: 45.0,
  nGrid: 64
};

function computeDimensionless(params: {
  viscosity_cp: number;
  surfaceTension_mn_m: number;
  density_kg_m3: number;
  nozzleDiameter_um: number;
}): {
  mu: number;
  sigma: number;
  rho: number;
  dM: number;
  rM: number;
  pCapPa: number;
  pCapMbar: number;
  oh: number;
  zNumber: number;
  rayleighCriticalRatio: number;
} {
  const mu = Math.max(0.1, params.viscosity_cp) * 1e-3; // Pa·s
  const sigma = Math.max(1.0, params.surfaceTension_mn_m) * 1e-3; // N/m
  const rho = Math.max(100, params.density_kg_m3); // kg/m³
  const dM = Math.max(2.0, params.nozzleDiameter_um) * 1e-6; // m
  const rM = 0.5 * dM;
  const pCapPa = (4 * sigma) / dM;
  const pCapMbar = pCapPa / 100;
  const oh = mu / Math.sqrt(rho * sigma * dM);
  const zNumber = 1 / oh;
  // Viscous Rayleigh-Plateau critical breakup ratio (lambda_c / D)
  const rayleighCriticalRatio = Math.PI * Math.sqrt(2 * (1 + 3 * oh));
  return { mu, sigma, rho, dM, rM, pCapPa, pCapMbar, oh, zNumber, rayleighCriticalRatio };
}

function resolveInletPressurePa(
  sim: SimulationResult,
  pCapPa: number,
  meniscusPressureMbar: number,
  paPerVEqOverride?: number
): Float64Array {
  const pMenPa = meniscusPressureMbar * 100;
  const paPerVEq =
    paPerVEqOverride !== undefined && paPerVEqOverride > 0
      ? paPerVEqOverride
      : pCapPa / Math.max(0.5, sim.p_cap_v);
  const pOut = new Float64Array(sim.p_v_eq.length);
  for (let i = 0; i < sim.p_v_eq.length; i++) {
    pOut[i] = sim.p_v_eq[i] * paPerVEq + pMenPa;
  }
  return pOut;
}

/**
 * Sample nozzle exit velocity pulse u0(t) [m/s] from the upstream acoustic outflow q_proxy(t),
 * calibrated consistently so the integrated exit flux matches sim.drop_vol_pl.
 */
function buildInletVelocityPulse(
  sim: SimulationResult,
  dM: number
): { u0: Float64Array; uPeak: number; tStartUs: number; pulseDurUs: number } {
  const n = sim.q_proxy.length;
  const u0 = new Float64Array(n);
  const dtSec = n > 1 ? Math.max(1e-9, (sim.t_us[1] - sim.t_us[0]) * 1e-6) : 1e-8;
  const areaM2 = (Math.PI / 4) * dM * dM;

  let qSum = 0;
  let firstIdx = -1;
  let lastIdx = -1;
  for (let i = 0; i < n; i++) {
    const q = Math.max(0, sim.q_proxy[i]);
    if (q > 1e-9) {
      qSum += q;
      if (firstIdx < 0) firstIdx = i;
      lastIdx = i;
    }
  }

  if (qSum <= 1e-12 || sim.drop_vol_pl <= 1e-9 || firstIdx < 0) {
    return { u0, uPeak: 0, tStartUs: 0, pulseDurUs: 0 };
  }

  const targetVolM3 = sim.drop_vol_pl * 1e-15;
  const scale = targetVolM3 / (qSum * dtSec * areaM2);
  let uPeak = 0;
  for (let i = 0; i < n; i++) {
    const ui = Math.max(0, sim.q_proxy[i]) * scale;
    u0[i] = Number.isFinite(ui) ? ui : 0;
    if (u0[i] > uPeak) uPeak = u0[i];
  }
  return {
    u0,
    uPeak,
    tStartUs: sim.t_us[firstIdx],
    pulseDurUs: Math.max(dtSec * 1e6, sim.t_us[lastIdx] - sim.t_us[firstIdx])
  };
}

/**
 * Strict ONE-WAY coupled 1D axisymmetric slender-jet free-surface break-off solver.
 * Tracks mass-conserving Lagrangian fluid discs (z_i, h_i, u_i) extruded from the nozzle
 * by the upstream acoustic simulation velocity pulse u0(t), subject to exact Young-Laplace
 * axial curvature and Trouton extensional viscosity (3 * mu).
 */
export function simulateNozzleJettingOneWay(
  compiled: CompiledWaveform,
  sim: SimulationResult,
  paramsInput?: NozzleJettingParams
): NozzleJettingResult {
  const cfg = { ...DEFAULT_NOZZLE_JETTING_PARAMS, ...paramsInput };
  const dim = computeDimensionless(cfg);
  const { mu, sigma, rho, dM, rM, pCapPa, pCapMbar, oh, zNumber, rayleighCriticalRatio } = dim;
  const notes: string[] = [
    `One-way coupling from ${sim.engine} (${compiled.name}); no acoustic back-coupling.`
  ];

  const { u0, uPeak, tStartUs, pulseDurUs } = buildInletVelocityPulse(sim, dM);
  const pInPa = resolveInletPressurePa(sim, pCapPa, cfg.meniscusPressure_mbar, paramsInput?.pa_per_v_eq);
  let pInPeak = -Infinity;
  for (let i = 0; i < pInPa.length; i++) {
    if (pInPa[i] > pInPeak) pInPeak = pInPa[i];
  }

  if (sim.drop_vol_pl <= 1e-6 || uPeak <= 0.05 || pInPeak <= pCapPa * 0.5) {
    notes.push("Inlet pressure/impulse below capillary ejection threshold; no droplet ejected.");
    return {
      pinchOffStatus: "no_ejection",
      pinchOffTime_us: null,
      mainDropVolume_pl: 0,
      mainDropVelocity_m_s: 0,
      ligamentLength_um: 0,
      ligamentAspectRatio: 0,
      satelliteRiskScore: 0,
      satelliteCountEstimate: 0,
      neckRadiusHistory_um: [rM * 1e6],
      tipPositionHistory_um: [0],
      time_us: [0],
      oh,
      zNumber,
      pCap_mbar: pCapMbar,
      rayleighCriticalRatio,
      couplingMode: "one-way",
      notes
    };
  }

  // Mass-conserving Lagrangian fluid slice simulation (zero numerical diffusion, exact volume conservation)
  const dtSim = 0.05e-6; // 50 ns outer frame step
  const subSteps = 5; // 10 ns inner explicit integration step
  const hStep = dtSim / subSteps;
  const maxSteps = Math.max(40, Math.min(2000, Math.round((cfg.maxTime_us * 1e-6) / dtSim)));
  const maxSlices = Math.max(32, Math.min(180, cfg.nGrid));
  const targetEmitPeriodSec = Math.max(dtSim, (pulseDurUs * 1e-6) / Math.max(12, Math.floor(maxSlices * 0.45)));

  const z: number[] = [0]; // m (z[0] pinned at nozzle orifice)
  const u: number[] = [0]; // m/s
  const volSlice: number[] = [0]; // m³ (slice i spans z[i]..z[i+1], volSlice[0] unused dummy)
  const hArr: number[] = [rM]; // m

  const sampleU0 = (tSec: number): number => {
    const tUs = tSec * 1e6 + tStartUs;
    const tArr = sim.t_us;
    if (tUs < tArr[0] || tUs > tArr[tArr.length - 1]) return 0;
    const dtArr = tArr.length > 1 ? tArr[1] - tArr[0] : 0.02;
    const idx = Math.floor((tUs - tArr[0]) / dtArr);
    if (idx < 0 || idx >= u0.length - 1) return 0;
    const frac = (tUs - tArr[idx]) / dtArr;
    return Math.max(0, u0[idx] * (1 - frac) + u0[idx + 1] * frac);
  };

  let emitTimer = 0;
  let emitVolAccum = 0;
  let emitMomAccum = 0;
  let pinchOffTimeUs: number | null = null;
  let neckIdx = -1;
  let retracted = false;

  const neckHistUm: number[] = [];
  const tipHistUm: number[] = [];
  const timeHistUs: number[] = [];
  const sampleEvery = Math.max(1, Math.floor(maxSteps / 80));

  for (let step = 0; step < maxSteps; step++) {
    const tSec = step * dtSim;

    for (let sub = 0; sub < subSteps; sub++) {
      const tCur = tSec + sub * hStep;
      const uExit = sampleU0(tCur);
      const areaN = Math.PI * rM * rM;
      if (uExit > 0.02 && z.length < maxSlices) {
        const dV = areaN * uExit * hStep;
        emitVolAccum += dV;
        emitMomAccum += dV * uExit;
        emitTimer += hStep;
        if (emitTimer >= targetEmitPeriodSec || z.length === 1) {
          const vAvg = emitVolAccum > 0 ? emitMomAccum / emitVolAccum : uExit;
          const dzNew = Math.max(0.08 * rM, emitVolAccum / areaN);
          // Insert new slice immediately downstream of pinned nozzle z[0] = 0
          z.splice(1, 0, dzNew);
          u.splice(1, 0, vAvg);
          volSlice.splice(1, 0, emitVolAccum);
          hArr.splice(1, 0, rM);
          // Shift downstream coordinates by dzNew to stay contiguous
          for (let i = 2; i < z.length; i++) z[i] += dzNew;
          emitTimer = 0;
          emitVolAccum = 0;
          emitMomAccum = 0;
        }
      }

      const nPts = z.length;
      if (nPts < 3) continue;

      // Enforce monotonicity and recompute exact volume-conserving slice radii h[i]
      for (let i = 1; i < nPts; i++) {
        const dzMin = 0.04 * rM;
        const dz = Math.max(dzMin, z[i] - z[i - 1]);
        if (z[i] - z[i - 1] < dzMin) z[i] = z[i - 1] + dzMin;
        const hRaw = Math.sqrt(Math.max(1e-24, volSlice[i] / (Math.PI * dz)));
        hArr[i] = Math.max(0.02 * rM, Math.min(2.8 * rM, hRaw));
      }
      hArr[0] = rM;

      // Compute Young-Laplace axisymmetric curvature kappa[i]
      const kappa = new Float64Array(nPts);
      for (let i = 1; i < nPts - 1; i++) {
        const dzL = Math.max(0.08 * rM, z[i] - z[i - 1]);
        const dzR = Math.max(0.08 * rM, z[i + 1] - z[i]);
        const dzC = 0.5 * (dzL + dzR);
        const hz = Math.max(-4, Math.min(4, (hArr[i + 1] - hArr[i - 1]) / (dzL + dzR)));
        const hzz = Math.max(
          -8 / rM,
          Math.min(8 / rM, ((hArr[i + 1] - hArr[i]) / dzR - (hArr[i] - hArr[i - 1]) / dzL) / dzC)
        );
        const denom1 = Math.sqrt(1 + hz * hz);
        const denom3 = denom1 * (1 + hz * hz);
        kappa[i] = 1 / (Math.max(0.03 * rM, hArr[i]) * denom1) - hzz / denom3;
      }
      // Hemispherical cap curvature at advancing tip
      kappa[nPts - 1] = 2 / Math.max(0.12 * rM, hArr[nPts - 1]);
      // Pinned orifice boundary curvature
      kappa[0] = 0.5 / rM;

      // Explicit capillary pressure gradient forcing -> tentative velocities uStar
      const uStar = new Float64Array(nPts);
      uStar[0] = 0;
      for (let i = 1; i < nPts; i++) {
        const dzL = Math.max(0.08 * rM, z[i] - z[i - 1]);
        const dzR = i < nPts - 1 ? Math.max(0.08 * rM, z[i + 1] - z[i]) : dzL;
        const pCapGrad =
          i < nPts - 1
            ? (sigma / rho) * ((kappa[i + 1] - kappa[i - 1]) / (dzL + dzR))
            : (sigma / rho) * ((kappa[i] - kappa[i - 1]) / dzL);
        // Mild meniscus backpressure deceleration near orifice
        const suction = i <= 2 ? (cfg.meniscusPressure_mbar * 100) / (rho * dM * 8) : 0;
        const aCap = Math.max(-4e6, Math.min(4e6, -pCapGrad + suction));
        uStar[i] = u[i] + aCap * hStep;
      }

      // Unconditionally stable implicit backward-Euler Trouton extensional viscosity (Thomas solver):
      //   u_i - (3*mu*dt)/(rho * h_i^2 * dzC_i) * [ cR_i*(u_{i+1}-u_i) - cL_i*(u_i-u_{i-1}) ] = uStar_i
      const nInt = nPts - 1;
      if (nInt >= 1) {
        const sub = new Float64Array(nInt);
        const diag = new Float64Array(nInt);
        const sup = new Float64Array(nInt);
        const rhs = new Float64Array(nInt);

        for (let k = 0; k < nInt; k++) {
          const i = k + 1;
          const dzL = Math.max(0.08 * rM, z[i] - z[i - 1]);
          const dzR = i < nPts - 1 ? Math.max(0.08 * rM, z[i + 1] - z[i]) : dzL;
          const dzC = 0.5 * (dzL + dzR);
          const hC = Math.max(0.04 * rM, hArr[i]);
          // Harmonic/min face area at thinning necks naturally decouples the flying drop head from the orifice wall
          const hPrev = Math.max(0.04 * rM, hArr[i - 1]);
          const hNext = i < nPts - 1 ? Math.max(0.04 * rM, hArr[i + 1]) : hC;
          const hL = i === 1 ? Math.min(hC, hPrev) * 0.6 : Math.min(hC, hPrev);
          const hR = i < nPts - 1 ? Math.min(hC, hNext) : hC;

          const pref = (3 * mu * hStep) / (rho * hC * hC * dzC);
          const cL = pref * ((hL * hL) / dzL);
          const cR = i < nPts - 1 ? pref * ((hR * hR) / dzR) : 0;

          sub[k] = k > 0 ? -cL : 0;
          diag[k] = 1 + cL + cR;
          sup[k] = k < nInt - 1 ? -cR : 0;
          rhs[k] = uStar[i]; // u[0] === 0 so no boundary rhs addition needed
        }

        // Forward sweep (Thomas algorithm)
        for (let k = 1; k < nInt; k++) {
          const w = sub[k] / diag[k - 1];
          diag[k] -= w * sup[k - 1];
          rhs[k] -= w * rhs[k - 1];
        }
        // Back substitution
        u[nInt] = Math.max(-15, Math.min(35, rhs[nInt - 1] / diag[nInt - 1]));
        for (let k = nInt - 2; k >= 0; k--) {
          u[k + 1] = Math.max(-15, Math.min(35, (rhs[k] - sup[k] * u[k + 2]) / diag[k]));
        }
      }

      // Position update keeping monotonic ordering
      for (let i = 1; i < nPts; i++) {
        z[i] += u[i] * hStep;
        if (z[i] < z[i - 1] + 0.04 * rM) {
          z[i] = z[i - 1] + 0.04 * rM;
          if (u[i] < 0) u[i] *= 0.25;
        }
      }
      u[0] = 0;
    }

    // Track minimum neck radius (excluding tip cap and nozzle lip) and tip position
    let hMin = rM;
    let minIdx = -1;
    for (let i = 1; i < z.length - 1; i++) {
      if (hArr[i] < hMin) {
        hMin = hArr[i];
        minIdx = i;
      }
    }
    const zTip = z[z.length - 1];

    if (step % sampleEvery === 0) {
      timeHistUs.push(Number((tSec * 1e6).toFixed(3)));
      neckHistUm.push(Number((hMin * 1e6).toFixed(3)));
      tipHistUm.push(Number((zTip * 1e6).toFixed(3)));
    }

    // Detect pinch-off after injection pulse is mostly complete
    if (z.length >= 6 && tSec * 1e6 > Math.max(0.5, pulseDurUs * 0.6)) {
      if (hMin <= 0.16 * rM || (minIdx > 0 && hMin <= 0.35 * rM && zTip > 3.2 * dM)) {
        pinchOffTimeUs = Number((tSec * 1e6).toFixed(3));
        neckIdx = minIdx > 0 ? minIdx : 1;
        timeHistUs.push(pinchOffTimeUs);
        neckHistUm.push(Number((hMin * 1e6).toFixed(3)));
        tipHistUm.push(Number((zTip * 1e6).toFixed(3)));
        break;
      }
    }

    // Detect full retraction back into nozzle
    if (tSec * 1e6 > pulseDurUs + 2.0 && zTip < 0.8 * dM) {
      retracted = true;
      break;
    }
  }

  // Always flush tip position & neck history if empty
  if (timeHistUs.length === 0) {
    timeHistUs.push(0);
    neckHistUm.push(Number((rM * 1e6).toFixed(3)));
    tipHistUm.push(0);
  }

  const zTipFinal = z[z.length - 1];
  const ligLenUm = zTipFinal * 1e6;
  const ligAspectRatio = ligLenUm / cfg.nozzleDiameter_um;

  // Estimate main drop volume & velocity (slices ahead of neck, or full jet if unpinched)
  let mainVolM3 = 0;
  let mainVelNum = 0;
  const splitIdx = neckIdx > 0 ? neckIdx : Math.max(1, Math.floor(z.length * 0.3));
  for (let i = splitIdx; i < volSlice.length; i++) {
    mainVolM3 += volSlice[i];
    mainVelNum += volSlice[i] * u[i];
  }
  const mainVolPl =
    mainVolM3 > 0
      ? Math.min(sim.drop_vol_pl, mainVolM3 * 1e15)
      : retracted
        ? 0
        : sim.drop_vol_pl;
  const mainVelMS =
    mainVolM3 > 0 ? Math.max(0, mainVelNum / mainVolM3) : retracted ? 0 : sim.drop_vel_m_s;

  // Classify pinch-off regime & satellite risk relative to viscous Rayleigh-Plateau critical ratio
  let status: PinchOffStatus;
  let satRisk = 0;
  let satCount = 0;
  const relAspect = ligAspectRatio / Math.max(1.0, rayleighCriticalRatio);

  if (retracted || mainVolPl <= 1e-4) {
    status = "no_ejection";
    satRisk = 0;
    satCount = 0;
    notes.push("Jet retracted back into the nozzle without separating.");
  } else if (relAspect >= 0.85 || (oh < 0.15 && ligAspectRatio >= 5.0)) {
    status = "satellite_breakup";
    satRisk = Math.min(1.0, 0.55 + 0.45 * Math.min(1.0, (relAspect - 0.85) / 0.8));
    satCount = Math.max(1, Math.round(ligAspectRatio / (0.65 * rayleighCriticalRatio)));
    notes.push(
      `Ligament aspect ratio (${ligAspectRatio.toFixed(2)}) approaches/exceeds viscous Rayleigh-Plateau limit (${rayleighCriticalRatio.toFixed(2)}); satellite risk elevated.`
    );
  } else if (relAspect >= 0.45 || pinchOffTimeUs === null) {
    status = "slender_tail_recoil";
    satRisk = Math.max(0.15, Math.min(0.54, ((relAspect - 0.45) / 0.4) * 0.4 + 0.15));
    satCount = 0;
    notes.push(
      "Slender tail forms before snapping back into the main drop (no persistent satellites predicted)."
    );
  } else {
    status = "clean_single_drop";
    satRisk = Math.max(0.02, Math.min(0.14, relAspect * 0.25));
    satCount = 0;
    notes.push("Compact ligament cleanly collapses into a single droplet.");
  }

  return {
    pinchOffStatus: status,
    pinchOffTime_us: pinchOffTimeUs,
    mainDropVolume_pl: Number(mainVolPl.toFixed(4)),
    mainDropVelocity_m_s: Number(mainVelMS.toFixed(4)),
    ligamentLength_um: Number(ligLenUm.toFixed(2)),
    ligamentAspectRatio: Number(ligAspectRatio.toFixed(3)),
    satelliteRiskScore: Number(satRisk.toFixed(3)),
    satelliteCountEstimate: satCount,
    neckRadiusHistory_um: neckHistUm,
    tipPositionHistory_um: tipHistUm,
    time_us: timeHistUs,
    oh: Number(oh.toFixed(4)),
    zNumber: Number(zNumber.toFixed(3)),
    pCap_mbar: Number(pCapMbar.toFixed(2)),
    rayleighCriticalRatio: Number(rayleighCriticalRatio.toFixed(3)),
    couplingMode: "one-way",
    notes
  };
}

/**
 * Export a ready-to-import COMSOL 2D axisymmetric Level-Set boundary condition specification
 * (SI units, CSF surface tension, interface thickness, and D/24 mesh-refinement guard).
 */
export function exportLevelSetBoundarySpec(
  compiled: CompiledWaveform,
  sim: SimulationResult,
  paramsInput?: NozzleJettingParams
): LevelSetBoundarySpec {
  const cfg = { ...DEFAULT_NOZZLE_JETTING_PARAMS, ...paramsInput };
  const dim = computeDimensionless(cfg);
  const pInPa = resolveInletPressurePa(sim, dim.pCapPa, cfg.meniscusPressure_mbar, paramsInput?.pa_per_v_eq);
  const { u0 } = buildInletVelocityPulse(sim, dim.dM);

  const maxPts = 200;
  const stride = Math.max(1, Math.ceil(sim.t_us.length / maxPts));
  const pwlTimeS: number[] = [];
  const pwlPressurePa: number[] = [];
  const pwlVelocityMS: number[] = [];
  let peakInletPa = -Infinity;

  for (let i = 0; i < sim.t_us.length; i += stride) {
    const p = pInPa[i];
    if (p > peakInletPa) peakInletPa = p;
    pwlTimeS.push(Number((sim.t_us[i] * 1e-6).toExponential(5)));
    pwlPressurePa.push(Number(p.toFixed(2)));
    pwlVelocityMS.push(Number((u0[i] ?? 0).toFixed(4)));
  }

  const meshMaxUm = Number((cfg.nozzleDiameter_um / 24).toFixed(3));
  const epsilonM = Number((dim.dM / 24).toExponential(3));
  const gammaMS = Number(Math.max(1.0, sim.drop_vel_m_s * 1.5).toFixed(2));

  return {
    schemaVersion: "1.0",
    couplingMode: "one-way",
    modelType: "comsol-2d-axisymmetric-level-set",
    nozzleDiameter_um: cfg.nozzleDiameter_um,
    nozzleRadius_um: cfg.nozzleDiameter_um * 0.5,
    fluid: {
      viscosity_pa_s: dim.mu,
      surfaceTension_n_m: dim.sigma,
      density_kg_m3: dim.rho,
      oh: Number(dim.oh.toFixed(4)),
      zNumber: Number(dim.zNumber.toFixed(3))
    },
    pressure: {
      laplaceCapillary_pa: Number(dim.pCapPa.toFixed(2)),
      meniscusBackpressure_pa: Number((cfg.meniscusPressure_mbar * 100).toFixed(2)),
      peakInlet_pa: Number((Number.isFinite(peakInletPa) ? peakInletPa : 0).toFixed(2))
    },
    levelSet: {
      reinitialization_gamma_m_s: gammaMS,
      interfaceThickness_epsilon_m: epsilonM,
      recommendedMeshMax_um: meshMaxUm,
      meshRule: "h_max <= D / 24 to mitigate sub-pL Level-Set mass dissipation"
    },
    pwl_time_s: pwlTimeS,
    pwl_pressure_pa: pwlPressurePa,
    pwl_velocity_m_s: pwlVelocityMS,
    provenanceNote: `Offline one-way BC exported from InkWave (${compiled.name}, engine: ${sim.engine}). Literature/synthetic parameters only.`
  };
}
