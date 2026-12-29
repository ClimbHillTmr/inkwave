import type {
  CompiledWaveform,
  LemParams,
  OffChannelSimulation,
  SimulationResult
} from "../types.js";

export const DEFAULT_LEM_PARAMS: LemParams = {
  f_res_khz: 180,
  zeta: 0.18,
  gain: 1.6,
  p_cap_v: 15.0,
  tau_n_us: 0.45,
  volume_scale_pl_per_v_us: 0.18,
  nozzle_diameter_um: 25.0,
  velocity_efficiency: 0.85
};

const DEFAULT_NOZZLE_DIAMETER_UM = 25.0;
const DEFAULT_VELOCITY_EFFICIENCY = 0.85;
const MIN_SUBDROP_IMPULSE_V_US = 1e-4;

export interface CachedLemPressure {
  tOut: Float64Array;
  pOut: Float64Array;
  dt: number;
  duration_us: number;
  nSrc: number;
  f_res_khz: number;
  tRelUs: number;
}

export function computeLemSampleCount(
  duration_us: number,
  dt: number,
  nSrc: number,
  f_res_khz: number,
  tau_n_us: number
): number {
  const fRes = Math.max(10, Math.min(2000, f_res_khz));
  const tauN = Math.max(0.02, tau_n_us);
  const periodUs = 1000 / fRes;
  const tailExtendUs = Math.min(3.0, Math.max(2.0 * dt, 2.0 * tauN, 0.5 * periodUs));
  const simEndUs = duration_us + tailExtendUs;
  return Math.max(nSrc, Math.floor(simEndUs / dt) + 1);
}

export function prepareLemCalibrationPressure(
  compiled: CompiledWaveform,
  f_res_khz: number,
  zeta: number,
  gain: number,
  maxTailTauNUs = 2.0
): CachedLemPressure {
  const dt = compiled.dt_us;
  const vSrc = compiled.v;
  const nSrc = vSrc.length;
  const params: LemParams = {
    ...DEFAULT_LEM_PARAMS,
    f_res_khz,
    zeta,
    gain,
    tau_n_us: maxTailTauNUs
  };
  const { tOut, pOut } = integrateLemPressure(vSrc, compiled.duration_us, dt, params);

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

  return {
    tOut,
    pOut,
    dt,
    duration_us: compiled.duration_us,
    nSrc,
    f_res_khz: Math.max(10, Math.min(2000, f_res_khz)),
    tRelUs
  };
}

function integrateLemPressure(
  vSrc: Float64Array,
  duration_us: number,
  dt: number,
  params: LemParams
): { tOut: Float64Array; pOut: Float64Array; lastActiveIdx: number } {
  const f_res_khz = Math.max(10, Math.min(2000, params.f_res_khz));
  const zeta = Math.max(0.01, Math.min(1.5, params.zeta));
  const gain = Math.max(0.05, params.gain);
  const tau_n_us = Math.max(0.02, params.tau_n_us);

  const w0 = 2 * Math.PI * (f_res_khz * 1e-3); // rad / us
  const periodUs = 1000 / f_res_khz;
  const nSrc = vSrc.length;

  const tailExtendUs = Math.min(3.0, Math.max(2.0 * dt, 2.0 * tau_n_us, 0.5 * periodUs));
  const simEndUs = duration_us + tailExtendUs;
  const nSim = Math.max(nSrc, Math.floor(simEndUs / dt) + 1);
  const tOut = new Float64Array(nSim);
  const pOut = new Float64Array(nSim);

  const getDvDt = (k: number): number => {
    if (k <= 0 || k >= nSrc) return 0;
    return (vSrc[k] - vSrc[k - 1]) / dt;
  };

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

  return { tOut, pOut, lastActiveIdx };
}

function integrateLemOutflow(
  tOut: Float64Array,
  pOut: Float64Array,
  dt: number,
  tRelUs: number,
  p_cap_v: number,
  tau_n_us: number,
  volScale: number,
  nozzleDiameterUm: number,
  velocityEfficiency: number
): {
  qOut: Float64Array;
  volImpulse: number;
  qPeak: number;
  tJetUs: number;
  pPeak: number;
  subdropVolumesPl: number[];
  subdropVelocitiesMS: number[];
  dropVelMS: number;
  subdropVelSpreadMS: number;
} {
  const nSim = tOut.length;
  const qOut = new Float64Array(nSim);
  let q = 0;
  let volImpulse = 0;
  let currentLobeImpulse = 0;
  let currentLobeQ2Impulse = 0;
  let qPeak = 0;
  let jetting = false;
  let tJetUs = 0;
  let pPeak = 0;
  const subdropImpulses: number[] = [];
  const subdropQ2Impulses: number[] = [];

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
      const dImp = q * dt;
      volImpulse += dImp;
      currentLobeImpulse += dImp;
      currentLobeQ2Impulse += q * q * dt;
      tJetUs += dt;
      if (q > qPeak) qPeak = q;
    } else {
      if (currentLobeImpulse >= MIN_SUBDROP_IMPULSE_V_US) {
        subdropImpulses.push(currentLobeImpulse);
        subdropQ2Impulses.push(currentLobeQ2Impulse);
      }
      currentLobeImpulse = 0;
      currentLobeQ2Impulse = 0;
      q = 0;
      jetting = false;
    }
  }
  if (currentLobeImpulse >= MIN_SUBDROP_IMPULSE_V_US) {
    subdropImpulses.push(currentLobeImpulse);
    subdropQ2Impulses.push(currentLobeQ2Impulse);
  }

  const areaUm2 = (Math.PI / 4) * nozzleDiameterUm * nozzleDiameterUm;
  const velFactor = velocityEfficiency * ((1000 * volScale) / areaUm2);
  const subdropVolumesPl = subdropImpulses.map((imp) => imp * volScale);
  const subdropVelocitiesMS = subdropImpulses.map((imp, idx) =>
    imp > 0 ? velFactor * (subdropQ2Impulses[idx] / imp) : 0
  );

  let weightedVelNum = 0;
  let totalSubVol = 0;
  let minVel = Infinity;
  let maxVel = -Infinity;
  for (let j = 0; j < subdropVolumesPl.length; j++) {
    const vj = subdropVolumesPl[j];
    const uj = subdropVelocitiesMS[j];
    weightedVelNum += vj * uj;
    totalSubVol += vj;
    if (uj < minVel) minVel = uj;
    if (uj > maxVel) maxVel = uj;
  }
  const dropVelMS = totalSubVol > 0 ? weightedVelNum / totalSubVol : 0;
  const subdropVelSpreadMS =
    subdropVelocitiesMS.length >= 2 ? Math.max(0, maxVel - minVel) : 0;

  return {
    qOut,
    volImpulse,
    qPeak,
    tJetUs,
    pPeak,
    subdropVolumesPl,
    subdropVelocitiesMS,
    dropVelMS,
    subdropVelSpreadMS
  };
}

/**
 * Lumped Element Model (Helmholtz RLC acoustic-fluidic cavity) integrated with RK4 in float64:
 *   p'' + 2 * zeta * w0 * p' + w0^2 * p = -gain * w0 * dV/dt
 * Accumulates outflow across all positive ejection lobes (multi-drop grayscale compatible).
 */
export function simulateHelmholtzLEM(
  compiled: CompiledWaveform,
  paramsInput?: Partial<LemParams>
): SimulationResult {
  const params: LemParams = { ...DEFAULT_LEM_PARAMS, ...paramsInput };
  const p_cap_v = Math.max(0, params.p_cap_v);
  const tau_n_us = Math.max(0.02, params.tau_n_us);
  const volScale = Math.max(0.001, params.volume_scale_pl_per_v_us ?? 0.18);
  const nozzleDiameterUm = Math.max(
    1.0,
    params.nozzle_diameter_um ?? DEFAULT_NOZZLE_DIAMETER_UM
  );
  const velocityEfficiency = Math.max(
    0.05,
    Math.min(2.0, params.velocity_efficiency ?? DEFAULT_VELOCITY_EFFICIENCY)
  );
  const dt = compiled.dt_us;
  const vSrc = compiled.v;
  const nSrc = vSrc.length;

  const { tOut, pOut, lastActiveIdx } = integrateLemPressure(vSrc, compiled.duration_us, dt, params);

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

  const {
    qOut,
    volImpulse,
    qPeak,
    tJetUs,
    pPeak,
    subdropVolumesPl,
    subdropVelocitiesMS,
    dropVelMS,
    subdropVelSpreadMS
  } = integrateLemOutflow(
    tOut,
    pOut,
    dt,
    tRelUs,
    p_cap_v,
    tau_n_us,
    volScale,
    nozzleDiameterUm,
    velocityEfficiency
  );

  let sqSum = 0;
  let sqCount = 0;
  for (let k = lastActiveIdx; k < tOut.length; k++) {
    sqSum += pOut[k] * pOut[k];
    sqCount++;
  }
  const resRms = sqCount > 0 ? Math.sqrt(sqSum / sqCount) : 0;

  let offChannel: OffChannelSimulation | undefined;
  if (compiled.vOff) {
    offChannel = simulateHelmholtzLemOffChannel(compiled, params);
  }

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
    drop_vel_m_s: dropVelMS,
    subdrop_volumes_pl: subdropVolumesPl,
    subdrop_velocities_m_s: subdropVelocitiesMS,
    subdrop_vel_spread_m_s: subdropVelSpreadMS,
    subdrop_count: subdropVolumesPl.length,
    t_jet_us: tJetUs,
    residual_rms_v_eq: resRms,
    offChannel
  };
}

export function simulateHelmholtzLemOffChannel(
  compiled: CompiledWaveform,
  paramsInput?: Partial<LemParams>
): OffChannelSimulation {
  const params: LemParams = { ...DEFAULT_LEM_PARAMS, ...paramsInput };
  const p_cap_v = Math.max(0, params.p_cap_v);
  const tau_n_us = Math.max(0.02, params.tau_n_us);
  const volScale = Math.max(0.001, params.volume_scale_pl_per_v_us ?? 0.18);
  const nozzleDiameterUm = Math.max(
    1.0,
    params.nozzle_diameter_um ?? DEFAULT_NOZZLE_DIAMETER_UM
  );
  const velocityEfficiency = Math.max(
    0.05,
    Math.min(2.0, params.velocity_efficiency ?? DEFAULT_VELOCITY_EFFICIENCY)
  );
  const vOff = compiled.vOff;

  if (!vOff) {
    return { p_peak_v_eq: 0, residual_rms_v_eq: 0, jetting_margin_v_eq: p_cap_v, drop_vol_pl: 0 };
  }
  let maxAbs = 0;
  for (let i = 0; i < vOff.length; i++) {
    const a = Math.abs(vOff[i]);
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs < 1e-9) {
    return { p_peak_v_eq: 0, residual_rms_v_eq: 0, jetting_margin_v_eq: p_cap_v, drop_vol_pl: 0 };
  }

  const { tOut, pOut, lastActiveIdx } = integrateLemPressure(
    vOff,
    compiled.duration_us,
    compiled.dt_us,
    params
  );

  const outflow = integrateLemOutflow(
    tOut,
    pOut,
    compiled.dt_us,
    0,
    p_cap_v,
    tau_n_us,
    volScale,
    nozzleDiameterUm,
    velocityEfficiency
  );
  let sqSum = 0;
  let sqCount = 0;
  for (let k = lastActiveIdx; k < tOut.length; k++) {
    sqSum += pOut[k] * pOut[k];
    sqCount++;
  }

  return {
    p_peak_v_eq: outflow.pPeak,
    residual_rms_v_eq: sqCount > 0 ? Math.sqrt(sqSum / sqCount) : 0,
    jetting_margin_v_eq: p_cap_v - outflow.pPeak,
    drop_vol_pl: outflow.volImpulse * volScale
  };
}

function dppSafe(x: number): number {
  return Number.isFinite(x) ? x : 0;
}
