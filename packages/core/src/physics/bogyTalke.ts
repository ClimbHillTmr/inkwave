import type {
  BogyTalkeParams,
  CompiledWaveform,
  OffChannelSimulation,
  SimulationResult
} from "../types.js";

export const DEFAULT_BOGY_TALKE_PARAMS: BogyTalkeParams = {
  t_a_us: 2.2,
  r_ref: 0.72,
  p_cap_v: 15.0,
  tau_n_us: 0.45,
  tau_r_us: 0.12,
  volume_scale_pl_per_v_us: 0.18,
  nozzle_diameter_um: 25.0,
  velocity_efficiency: 0.85
};

const DEFAULT_NOZZLE_DIAMETER_UM = 25.0;
const DEFAULT_VELOCITY_EFFICIENCY = 0.85;
const MIN_SUBDROP_IMPULSE_V_US = 1e-4;

function integrateNozzleOutflow(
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
  const subdropImpulses: number[] = [];
  const subdropQ2Impulses: number[] = [];

  for (let k = 0; k < nSim; k++) {
    if (tOut[k] < tRelUs) continue;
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

  // Momentum-flux averaged 1D orifice velocity per lobe:
  //   A_n = (pi / 4) * D_n^2 [um^2], 1 pL / (us * um^2) = 1000 m/s
  //   v_lobe = kappa_v * (1000 * s_V / A_n) * (integral(q^2 dt) / integral(q dt))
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
    subdropVolumesPl,
    subdropVelocitiesMS,
    dropVelMS,
    subdropVelSpreadMS
  };
}

export function integrateNozzleOutflowImpulse(
  tOut: Float64Array,
  pOut: Float64Array,
  nSim: number,
  dt: number,
  tRelUs: number,
  p_cap_v: number,
  tau_n_us: number
): number {
  const pCap = Math.max(0.0, p_cap_v);
  const tauN = Math.max(0.02, tau_n_us);
  const end = Math.min(nSim, tOut.length, pOut.length);
  let q = 0;
  let volImpulse = 0;
  let jetting = false;

  for (let k = 0; k < end; k++) {
    if (tOut[k] < tRelUs) continue;
    if (!jetting) {
      if (pOut[k] > pCap) {
        jetting = true;
      } else {
        continue;
      }
    }
    const drive = pOut[k] - pCap;
    q += (drive - q) * (dt / tauN);
    if (q > 0) {
      const dImp = q * dt;
      volImpulse += dImp;
    } else {
      q = 0;
      jetting = false;
    }
  }
  return volImpulse;
}

export interface CachedBogyTalkePressure {
  tOut: Float64Array;
  pOut: Float64Array;
  dt: number;
  duration_us: number;
  nSrc: number;
  t_a_us: number;
  tRelUs: number;
}

export function computeBogyTalkeSampleCount(
  duration_us: number,
  dt: number,
  nSrc: number,
  t_a_us: number,
  tau_n_us: number
): number {
  const tA = Math.max(0.05, t_a_us);
  const tauN = Math.max(0.02, tau_n_us);
  const tailExtendUs = Math.min(3.0, Math.max(2.0 * dt, 2.0 * tauN, 0.75 * tA));
  const simEndUs = duration_us + tailExtendUs;
  return Math.max(nSrc, Math.floor(simEndUs / dt) + 1);
}

export function prepareBogyTalkeCalibrationPressure(
  compiled: CompiledWaveform,
  t_a_us: number,
  r_ref: number,
  tau_r_us: number,
  maxTailTauNUs = 2.0
): CachedBogyTalkePressure {
  const dt = compiled.dt_us;
  const vSrc = compiled.v;
  const nSrc = vSrc.length;
  const params: BogyTalkeParams = {
    ...DEFAULT_BOGY_TALKE_PARAMS,
    t_a_us,
    r_ref,
    tau_n_us: maxTailTauNUs,
    tau_r_us
  };
  const { tOut, pOut, impulses } = computeBogyTalkePressure(
    vSrc,
    compiled.baseline_v,
    compiled.duration_us,
    dt,
    params
  );

  let tRelUs = 0;
  if (compiled.mode === "pwl") {
    const relSeg = compiled.segments.find(
      (s) => s.phase === "release" || s.phase === "reinforce" || s.phase === "eject"
    );
    if (relSeg) {
      tRelUs = relSeg.tStart_us;
    } else if (impulses.length > 1) {
      tRelUs = impulses[1].idx * dt;
    }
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
    t_a_us: Math.max(0.05, t_a_us),
    tRelUs
  };
}

function computeBogyTalkePressure(
  vSrc: Float64Array,
  baseline_v: number,
  duration_us: number,
  dt: number,
  params: BogyTalkeParams
): {
  tOut: Float64Array;
  pOut: Float64Array;
  impulses: Array<{ idx: number; amp: number }>;
  tLastActive: number;
} {
  const t_a_us = Math.max(0.05, params.t_a_us);
  const r_ref = Math.min(0.99, Math.max(0.01, params.r_ref));
  const tau_n_us = Math.max(0.02, params.tau_n_us);
  const tau_r_us = Math.max(0.01, params.tau_r_us);
  const nSrc = vSrc.length;

  const impulses: Array<{ idx: number; amp: number }> = [];
  let prev = baseline_v;
  for (let i = 0; i < nSrc; i++) {
    const dv = vSrc[i] - prev;
    if (Math.abs(dv) > 1e-9) {
      impulses.push({ idx: i, amp: -dv });
      prev = vSrc[i];
    }
  }
  if (Math.abs(prev - baseline_v) > 1e-9) {
    impulses.push({ idx: nSrc, amp: -(baseline_v - prev) });
  }

  const tailExtendUs = Math.min(3.0, Math.max(2.0 * dt, 2.0 * tau_n_us, 0.75 * t_a_us));
  const simEndUs = duration_us + tailExtendUs;
  const nSim = Math.max(nSrc, Math.floor(simEndUs / dt) + 1);
  const tOut = new Float64Array(nSim);
  const pOut = new Float64Array(nSim);

  for (let k = 0; k < nSim; k++) {
    tOut[k] = k * dt;
  }

  const expDecayStep = Math.exp(-dt / tau_r_us);
  for (const imp of impulses) {
    const te = imp.idx * dt;
    for (let m = 0; m < 8; m++) {
      const t0 = te + m * t_a_us;
      if (t0 > simEndUs) break;
      const step =
        m === 0
          ? imp.amp
          : imp.amp * (m % 2 === 0 ? 1 : -1) * Math.pow(r_ref, m - 1) * (1 + r_ref);
      const startK = Math.max(0, Math.ceil((t0 - 1e-12) / dt));
      if (startK < nSim) {
        let expTerm = Math.exp(-(tOut[startK] - t0) / tau_r_us);
        for (let k = startK; k < nSim; k++) {
          pOut[k] += step * (1 - expTerm);
          expTerm *= expDecayStep;
        }
      }
    }
  }

  const tLastActive =
    impulses.length > 0 ? impulses[impulses.length - 1].idx * dt : duration_us;

  return { tOut, pOut, impulses, tLastActive };
}

/**
 * 1D Bogy & Talke (1984) compressible acoustic cavity + inertial-capillary nozzle outflow model.
 * Unifies continuous PWL ramps and discrete shared-wall voltage steps via discrete dV impulses.
 * Accumulates outflow across all positive ejection lobes (multi-drop grayscale compatible).
 */
export function simulateBogyTalke1D(
  compiled: CompiledWaveform,
  paramsInput?: Partial<BogyTalkeParams>
): SimulationResult {
  const params: BogyTalkeParams = { ...DEFAULT_BOGY_TALKE_PARAMS, ...paramsInput };
  const p_cap_v = Math.max(0.0, params.p_cap_v);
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

  const { tOut, pOut, impulses, tLastActive } = computeBogyTalkePressure(
    vSrc,
    compiled.baseline_v,
    compiled.duration_us,
    dt,
    params
  );

  // Determine release time (first positive->return or negative->return transition after initial draw)
  let tRelUs = 0;
  if (compiled.mode === "pwl") {
    const relSeg = compiled.segments.find(
      (s) => s.phase === "release" || s.phase === "reinforce" || s.phase === "eject"
    );
    if (relSeg) {
      tRelUs = relSeg.tStart_us;
    } else if (impulses.length > 1) {
      tRelUs = impulses[1].idx * dt;
    }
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
    subdropVolumesPl,
    subdropVelocitiesMS,
    dropVelMS,
    subdropVelSpreadMS
  } = integrateNozzleOutflow(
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

  let pPeak = 0;
  for (let k = 0; k < tOut.length; k++) {
    if (tOut[k] >= tRelUs && pOut[k] > pPeak) {
      pPeak = pOut[k];
    }
  }

  let sqSum = 0;
  let sqCount = 0;
  for (let k = 0; k < tOut.length; k++) {
    if (tOut[k] >= tLastActive) {
      sqSum += pOut[k] * pOut[k];
      sqCount++;
    }
  }
  const resRms = sqCount > 0 ? Math.sqrt(sqSum / sqCount) : 0;

  let offChannel: OffChannelSimulation | undefined;
  if (compiled.vOff) {
    offChannel = simulateBogyTalkeOffChannel(compiled, params);
  }

  return {
    engine: "bogy-talke-1d",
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

export function simulateBogyTalkeOffChannel(
  compiled: CompiledWaveform,
  paramsInput?: Partial<BogyTalkeParams>
): OffChannelSimulation {
  const params: BogyTalkeParams = { ...DEFAULT_BOGY_TALKE_PARAMS, ...paramsInput };
  const p_cap_v = Math.max(0.0, params.p_cap_v);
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

  const { tOut, pOut, tLastActive } = computeBogyTalkePressure(
    vOff,
    0,
    compiled.duration_us,
    compiled.dt_us,
    params
  );

  // Check full window (t >= 0) so immediate negative-wall squeeze pulses are caught
  let pPeak = 0;
  let sqSum = 0;
  let sqCount = 0;
  for (let k = 0; k < tOut.length; k++) {
    if (pOut[k] > pPeak) pPeak = pOut[k];
    if (tOut[k] >= tLastActive) {
      sqSum += pOut[k] * pOut[k];
      sqCount++;
    }
  }
  const outflow = integrateNozzleOutflow(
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

  return {
    p_peak_v_eq: pPeak,
    residual_rms_v_eq: sqCount > 0 ? Math.sqrt(sqSum / sqCount) : 0,
    jetting_margin_v_eq: p_cap_v - pPeak,
    drop_vol_pl: outflow.volImpulse * volScale
  };
}
