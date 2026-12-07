import type { CompiledWaveform, LemParams, SimulationResult } from "../types.js";

export const DEFAULT_LEM_PARAMS: LemParams = {
  f_res_khz: 180,
  zeta: 0.18,
  gain: 1.6,
  p_cap_v: 15.0,
  tau_n_us: 0.45,
  volume_scale_pl_per_v_us: 0.18
};

/**
 * Lumped Element Model (Helmholtz RLC acoustic-fluidic cavity) integrated with RK4 in float64:
 *   p'' + 2 * zeta * w0 * p' + w0^2 * p = -gain * w0 * dV/dt
 */
export function simulateHelmholtzLEM(
  compiled: CompiledWaveform,
  paramsInput?: Partial<LemParams>
): SimulationResult {
  const params: LemParams = { ...DEFAULT_LEM_PARAMS, ...paramsInput };
  const f_res_khz = Math.max(10, Math.min(2000, params.f_res_khz));
  const zeta = Math.max(0.01, Math.min(1.5, params.zeta));
  const gain = Math.max(0.05, params.gain);
  const p_cap_v = Math.max(0, params.p_cap_v);
  const tau_n_us = Math.max(0.02, params.tau_n_us);
  const volScale = Math.max(0.001, params.volume_scale_pl_per_v_us ?? 0.18);

  const w0 = 2 * Math.PI * (f_res_khz * 1e-3); // rad / us
  const dt = compiled.dt_us;
  const vSrc = compiled.v;
  const nSrc = vSrc.length;

  const simEndUs = Math.max(compiled.duration_us + 2.0 * dt, compiled.duration_us + 1.5 * tau_n_us);
  const nSim = Math.max(nSrc, Math.floor(simEndUs / dt) + 1);
  const tOut = new Float64Array(nSim);
  const pOut = new Float64Array(nSim);
  const qOut = new Float64Array(nSim);

  const getDvDt = (k: number): number => {
    if (k <= 0 || k >= nSrc) return 0;
    return (vSrc[k] - vSrc[k - 1]) / dt;
  };

  // Sub-step RK4 if w0 * dt is large
  const subSteps = Math.max(1, Math.ceil((w0 * dt) / 0.05));
  const h = dt / subSteps;

  let p = 0;
  let dp = 0;
  let lastActiveIdx = 0;

  for (let k = 0; k < nSim; k++) {
    tOut[k] = k * dt;
    pOut[k] = p;
    const dvdt = getDvDt(k);
    if (Math.abs(dvdt) > 1e-6) {
      lastActiveIdx = k;
    }
    const driveForcing = -gain * w0 * dvdt;

    for (let s = 0; s < subSteps; s++) {
      const f = (pp: number, dpp: number) => driveForcing - 2 * zeta * w0 * dpp - w0 * w0 * pp;
      const k1p = dppSafe(dp);
      const k1dp = f(p, dp);
      const k2p = dppSafe(dp + 0.5 * h * k1dp);
      const k2dp = f(p + 0.5 * h * k1p, dp + 0.5 * h * k1dp);
      const k3p = dppSafe(dp + 0.5 * h * k2dp);
      const k3dp = f(p + 0.5 * h * k2p, dp + 0.5 * h * k2dp);
      const k4p = dppSafe(dp + h * k3dp);
      const k4dp = f(p + h * k3p, dp + h * k3dp);

      p += (h / 6) * (k1p + 2 * k2p + 2 * k3p + k4p);
      dp += (h / 6) * (k1dp + 2 * k2dp + 2 * k3dp + k4dp);
    }
  }

  let tRelUs = 0;
  if (compiled.mode === "pwl") {
    const relSeg = compiled.segments.find(
      (s) => s.phase === "release" || s.phase === "reinforce" || s.phase === "eject"
    );
    tRelUs = relSeg ? relSeg.tStart_us : compiled.duration_us * 0.25;
  } else {
    let sawDraw = false;
    for (let i = 0; i < nSrc; i++) {
      if (vSrc[i] > 1e-6) sawDraw = true;
      else if (sawDraw && vSrc[i] <= 1e-6) {
        tRelUs = i * dt;
        break;
      }
    }
  }

  let q = 0;
  let volImpulse = 0;
  let qPeak = 0;
  let jetting = false;
  let tJetUs = 0;
  let pPeak = 0;

  for (let k = 0; k < nSim; k++) {
    if (tOut[k] < tRelUs) continue;
    if (pOut[k] > pPeak) pPeak = pOut[k];
    if (!jetting) {
      if (pOut[k] > p_cap_v) {
        jetting = true;
      } else {
        continue;
      }
    }
    const drive = pOut[k] - p_cap_v;
    q += (drive - q) * (dt / tau_n_us);
    if (q > 0) {
      qOut[k] = q;
      volImpulse += q * dt;
      tJetUs += dt;
      if (q > qPeak) qPeak = q;
    } else {
      break;
    }
  }

  let sqSum = 0;
  let sqCount = 0;
  for (let k = lastActiveIdx; k < nSim; k++) {
    sqSum += pOut[k] * pOut[k];
    sqCount++;
  }
  const resRms = sqCount > 0 ? Math.sqrt(sqSum / sqCount) : 0;

  return {
    engine: "lem-helmholtz",
    t_us: tOut,
    p_v_eq: pOut,
    q_proxy: qOut,
    p_cap_v,
    t_rel_us: tRelUs,
    p_peak_v_eq: pPeak,
    q_peak_proxy: qPeak,
    vol_impulse_v_us: volImpulse,
    drop_vol_pl: volImpulse * volScale,
    t_jet_us: tJetUs,
    residual_rms_v_eq: resRms
  };
}

function dppSafe(x: number): number {
  return Number.isFinite(x) ? x : 0;
}
