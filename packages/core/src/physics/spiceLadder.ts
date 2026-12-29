import type {
  CompiledWaveform,
  MultiShotBurstResult,
  MultiShotBurstShotResult,
  OffChannelSimulation,
  SimulationResult,
  SpiceLadderParams
} from "../types.js";

/**
 * Default symmetric Chamber/2 4-section distributed RLC ladder with parallel
 * meniscus capillary compliance (C_m) and Laplace threshold rectifier diode (D_jet).
 * All parameters are synthetic textbook/literature estimates (generic 25 um nozzle class).
 *
 * Literature basis:
 *   S. Sivaramakrishnan & P. Boltryk, "Multiphysics Modelling of Piezo Inkjet Printheads",
 *   COMSOL Conference Cambridge (2014) — symmetric Chamber/2 + Cm1 + D1 topology.
 *   R. J. Morris, Helmholtz acoustic impedance equivalent circuit analogies.
 */
export const DEFAULT_SPICE_LADDER_PARAMS: SpiceLadderParams = {
  r_in: 2.2e12, // Pa·s/m³ (manifold viscous resistance)
  l_in: 2.0e7, // Pa·s²/m³ (manifold acoustic inertance)
  r_c: 6.5e11, // Pa·s/m³ (per-section chamber viscous resistance)
  l_c: 1.2e7, // Pa·s²/m³ (per-section chamber acoustic inertance)
  c_c2: 1.6e-21, // m³/Pa (per-node chamber compressibility compliance V/(rho*c^2); total ~1.44e-20 m³/Pa)
  sections_per_half: 4,
  piezo_gain_pa_per_v: 1850, // Pa/V equivalent piezo pressure drive (24 V -> 44.4 kPa)
  r_n: 1.2e12, // Pa·s/m³ (nozzle orifice viscous resistance)
  l_n: 1.2e7, // Pa·s²/m³ (nozzle inertance)
  c_m: 1.2e-20, // m³/Pa (meniscus capillary compliance C_m)
  p_cap_pa: 4800, // Pa (~48 mbar, generic 25 um nozzle @ 30 mN/m: 4*0.03/25e-6 = 4800 Pa)
  diode_ideality: 0.08, // Soft threshold transition fraction of p_cap_pa
  pressure_per_v_eq: 320, // Display scaling Pa per V-eq unit (4800 Pa == 15 V-eq)
  volume_scale_factor: 1.0,
  nozzle_diameter_um: 25.0,
  velocity_efficiency: 0.85
};

const MIN_SUBDROP_VOL_PL = 1e-4;

/**
 * Smooth capillary threshold rectifier D_jet conducting only when meniscus pressure exceeds p_cap_pa.
 * Sub-threshold pressure charges C_m only (zero droplet ejection).
 */
function diodeJetFlow(pMenPa: number, pCapPa: number, rNozzle: number, ideality: number): number {
  const excess = pMenPa - pCapPa;
  if (excess <= -6 * Math.max(1, pCapPa * ideality)) return 0;
  const rJet = Math.max(1e9, rNozzle * 0.45);
  const vSmooth = Math.max(10, pCapPa * Math.max(0.02, ideality));
  // Smooth softplus -> strictly 0 far below threshold, linear excess/rJet above threshold
  const x = excess / vSmooth;
  const softExcess = x > 30 ? excess : x < -30 ? 0 : vSmooth * Math.log1p(Math.exp(x));
  // Subtract baseline leakage at excess = 0 so sub-threshold stays cleanly suppressed
  const trueExcess = Math.max(0, excess);
  const q = trueExcess > 0 ? (0.85 * trueExcess + 0.15 * softExcess) / rJet : 0;
  return q;
}

/**
 * State layout for symmetric Chamber/2 ladder with M sections per half:
 *   Left half nodes:   0 .. M-1 (manifold end grounded; node M-1 adjacent to center)
 *   Center node:       M        (feeds central nozzle R_n, L_n)
 *   Right half nodes:  M+1 .. 2M
 *   Charge states:     q[0 .. 2M] = C_c2 * (p[k] - p_pzt)
 *   Left currents:     iL[0 .. M]   (iL[0] from ground->node 0, iL[k] from k-1->k, iL[M] from M-1->center)
 *   Right currents:    iR[0 .. M]   (iR[0] from ground->node 2M, iR[k] inward toward center, iR[M] -> center)
 *   Nozzle current:    iN           (from center node -> meniscus node)
 *   Meniscus pressure: pM           (across C_m in parallel with D_jet)
 */
interface LadderState {
  state: Float64Array;
  nNodes: number;
  nHalfInd: number;
  offIL: number;
  offIR: number;
  offIN: number;
  offPM: number;
}

function createLadderState(m: number): LadderState {
  const nNodes = 2 * m + 1;
  const nHalfInd = m + 1;
  const offIL = nNodes;
  const offIR = offIL + nHalfInd;
  const offIN = offIR + nHalfInd;
  const offPM = offIN + 1;
  return {
    state: new Float64Array(offPM + 1),
    nNodes,
    nHalfInd,
    offIL,
    offIR,
    offIN,
    offPM
  };
}

function integrateLadderStepRK4(
  s: LadderState,
  m: number,
  pPztPa: number,
  hSec: number,
  params: SpiceLadderParams
): { pMidPa: number; qJetM3S: number } {
  const rIn = Math.max(1e9, params.r_in);
  const lIn = Math.max(1e3, params.l_in);
  const rC = Math.max(1e9, params.r_c);
  const lC = Math.max(1e3, params.l_c);
  const cNode = Math.max(1e-22, params.c_c2);
  const rN = Math.max(1e9, params.r_n);
  const lN = Math.max(1e3, params.l_n);
  const cM = Math.max(1e-22, params.c_m);
  const pCapPa = Math.max(0, params.p_cap_pa);
  const ideality = Math.max(0.02, params.diode_ideality ?? 0.12);

  const nTotal = s.state.length;
  const y = s.state;
  const k1 = new Float64Array(nTotal);
  const k2 = new Float64Array(nTotal);
  const k3 = new Float64Array(nTotal);
  const k4 = new Float64Array(nTotal);
  const tmp = new Float64Array(nTotal);
  const pNodes = new Float64Array(s.nNodes);

  const evalRhs = (vec: Float64Array, out: Float64Array) => {
    for (let j = 0; j < s.nNodes; j++) {
      pNodes[j] = vec[j] / cNode + pPztPa;
    }
    const pMid = pNodes[m];
    const iN = vec[s.offIN];
    const pM = vec[s.offPM];

    // Left branch currents (positive = flowing toward center)
    for (let j = 0; j < s.nHalfInd; j++) {
      const iCur = vec[s.offIL + j];
      const pUp = j === 0 ? 0 : pNodes[j - 1];
      const pDn = pNodes[j];
      const R = j === 0 ? rIn : rC;
      const L = j === 0 ? lIn : lC;
      out[s.offIL + j] = (pUp - pDn - R * iCur) / L;
    }

    // Right branch currents (index 0 at right manifold -> M at center)
    for (let j = 0; j < s.nHalfInd; j++) {
      const iCur = vec[s.offIR + j];
      const pUp = j === 0 ? 0 : pNodes[2 * m + 1 - j];
      const pDn = j === m ? pMid : pNodes[2 * m - j];
      const R = j === 0 ? rIn : rC;
      const L = j === 0 ? lIn : lC;
      out[s.offIR + j] = (pUp - pDn - R * iCur) / L;
    }

    // Left node charge derivatives
    for (let j = 0; j < m; j++) {
      out[j] = vec[s.offIL + j] - vec[s.offIL + j + 1];
    }
    // Center node charge derivative
    out[m] = vec[s.offIL + m] + vec[s.offIR + m] - iN;
    // Right node charge derivatives
    for (let j = 0; j < m; j++) {
      const nodeIdx = 2 * m - j;
      out[nodeIdx] = vec[s.offIR + j] - vec[s.offIR + j + 1];
    }

    // Nozzle inductor & meniscus C_m || D_jet parallel branch
    const qJet = diodeJetFlow(pM, pCapPa, rN, ideality);
    out[s.offIN] = (pMid - pM - rN * iN) / lN;
    out[s.offPM] = (iN - qJet) / cM;
  };

  evalRhs(y, k1);
  for (let i = 0; i < nTotal; i++) tmp[i] = y[i] + 0.5 * hSec * k1[i];
  evalRhs(tmp, k2);
  for (let i = 0; i < nTotal; i++) tmp[i] = y[i] + 0.5 * hSec * k2[i];
  evalRhs(tmp, k3);
  for (let i = 0; i < nTotal; i++) tmp[i] = y[i] + hSec * k3[i];
  evalRhs(tmp, k4);

  const w = hSec / 6;
  for (let i = 0; i < nTotal; i++) {
    const next = y[i] + w * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    y[i] = Number.isFinite(next) ? next : 0;
  }

  const pMidPa = y[m] / cNode + pPztPa;
  const qJetM3S = diodeJetFlow(y[s.offPM], pCapPa, rN, ideality);
  return { pMidPa, qJetM3S };
}

function runLadderTrace(
  vSrc: Float64Array,
  baselineV: number,
  durationUs: number,
  dtUs: number,
  params: SpiceLadderParams,
  tailExtendUs: number,
  initialState?: Float64Array
): {
  tOut: Float64Array;
  pMidPa: Float64Array;
  pMenPa: Float64Array;
  qJetM3S: Float64Array;
  finalState: Float64Array;
  tLastActive: number;
} {
  const m = Math.max(1, Math.min(8, Math.round(params.sections_per_half ?? 4)));
  const ladder = createLadderState(m);
  if (initialState && initialState.length === ladder.state.length) {
    ladder.state.set(initialState);
  }

  const nSrc = vSrc.length;
  const simEndUs = durationUs + Math.max(0, tailExtendUs);
  const nSim = Math.max(nSrc, Math.floor(simEndUs / dtUs) + 1);

  const tOut = new Float64Array(nSim);
  const pMidPa = new Float64Array(nSim);
  const pMenPa = new Float64Array(nSim);
  const qJetM3S = new Float64Array(nSim);

  // Estimate fastest natural frequency to choose a rock-solid RK4 sub-step
  const wMax = Math.max(
    1 / Math.sqrt(Math.max(1e-20, params.l_c * params.c_c2)),
    1 / Math.sqrt(Math.max(1e-20, params.l_n * params.c_m))
  );
  const dtSec = dtUs * 1e-6;
  const subSteps = Math.max(4, Math.min(64, Math.ceil((wMax * dtSec) / 0.2)));
  const hSec = dtSec / subSteps;

  let lastActiveIdx = 0;
  let prevV = baselineV;

  for (let k = 0; k < nSim; k++) {
    tOut[k] = k * dtUs;
    const vk = k < nSrc ? vSrc[k] : baselineV;
    if (Math.abs(vk - prevV) > 1e-6) {
      lastActiveIdx = k;
      prevV = vk;
    }
    // Negative sign: rising draw voltage lowers cavity pressure; falling release spikes positive
    const pPztPa = -params.piezo_gain_pa_per_v * (vk - baselineV);
    let lastMid = 0;
    let lastJet = 0;
    for (let s = 0; s < subSteps; s++) {
      const r = integrateLadderStepRK4(ladder, m, pPztPa, hSec, params);
      lastMid = r.pMidPa;
      lastJet = r.qJetM3S;
    }
    pMidPa[k] = lastMid;
    pMenPa[k] = ladder.state[ladder.offPM];
    qJetM3S[k] = lastJet;
  }

  return {
    tOut,
    pMidPa,
    pMenPa,
    qJetM3S,
    finalState: new Float64Array(ladder.state),
    tLastActive: lastActiveIdx * dtUs
  };
}

function summarizeJettingLobes(
  tOut: Float64Array,
  qJetM3S: Float64Array,
  dtUs: number,
  tRelUs: number,
  params: SpiceLadderParams
): {
  qProxy: Float64Array;
  volPl: number;
  volImpulseVEqUs: number;
  qPeakProxy: number;
  tJetUs: number;
  subdropVolumesPl: number[];
  subdropVelocitiesMS: number[];
  dropVelMS: number;
  subdropVelSpreadMS: number;
} {
  const n = tOut.length;
  const qProxy = new Float64Array(n);
  const scale = Math.max(1e-4, params.volume_scale_factor ?? 1.0);
  const paPerVEq = Math.max(1.0, params.pressure_per_v_eq ?? DEFAULT_SPICE_LADDER_PARAMS.pressure_per_v_eq!);
  const nozzleDiameterUm = Math.max(1.0, params.nozzle_diameter_um ?? 25.0);
  const velocityEfficiency = Math.max(0.05, Math.min(2.0, params.velocity_efficiency ?? 0.85));
  const areaM2 = (Math.PI / 4) * (nozzleDiameterUm * 1e-6) ** 2;
  const dtSec = dtUs * 1e-6;
  const m3ToPl = 1e15;

  let totalVolPl = 0;
  let lobeVolPl = 0;
  let lobeU2Dt = 0;
  let qPeak = 0;
  let tJetUs = 0;
  const subdropVolumesPl: number[] = [];
  const subdropVelocitiesMS: number[] = [];

  for (let k = 0; k < n; k++) {
    if (tOut[k] < tRelUs) continue;
    const qRaw = qJetM3S[k] * scale;
    if (qRaw > 1e-18) {
      const qDisplay = (qRaw * params.r_n) / paPerVEq;
      qProxy[k] = qDisplay;
      if (qDisplay > qPeak) qPeak = qDisplay;
      const dVolPl = qRaw * dtSec * m3ToPl;
      totalVolPl += dVolPl;
      lobeVolPl += dVolPl;
      const uInst = qRaw / areaM2;
      lobeU2Dt += uInst * dVolPl;
      tJetUs += dtUs;
    } else if (lobeVolPl >= MIN_SUBDROP_VOL_PL) {
      subdropVolumesPl.push(lobeVolPl);
      subdropVelocitiesMS.push(velocityEfficiency * (lobeU2Dt / lobeVolPl));
      lobeVolPl = 0;
      lobeU2Dt = 0;
    } else {
      lobeVolPl = 0;
      lobeU2Dt = 0;
    }
  }
  if (lobeVolPl >= MIN_SUBDROP_VOL_PL) {
    subdropVolumesPl.push(lobeVolPl);
    subdropVelocitiesMS.push(velocityEfficiency * (lobeU2Dt / lobeVolPl));
  }

  let weightedVel = 0;
  let sumV = 0;
  let minVel = Infinity;
  let maxVel = -Infinity;
  for (let j = 0; j < subdropVolumesPl.length; j++) {
    weightedVel += subdropVolumesPl[j] * subdropVelocitiesMS[j];
    sumV += subdropVolumesPl[j];
    if (subdropVelocitiesMS[j] < minVel) minVel = subdropVelocitiesMS[j];
    if (subdropVelocitiesMS[j] > maxVel) maxVel = subdropVelocitiesMS[j];
  }
  const dropVelMS = sumV > 0 ? weightedVel / sumV : 0;
  const subdropVelSpreadMS =
    subdropVelocitiesMS.length >= 2 ? Math.max(0, maxVel - minVel) : 0;

  return {
    qProxy,
    volPl: totalVolPl,
    volImpulseVEqUs: totalVolPl / 0.18,
    qPeakProxy: qPeak,
    tJetUs,
    subdropVolumesPl,
    subdropVelocitiesMS,
    dropVelMS,
    subdropVelSpreadMS
  };
}

function findReleaseTimeUs(compiled: CompiledWaveform): number {
  if (compiled.mode === "pwl") {
    const relSeg = compiled.segments.find(
      (s) => s.phase === "release" || s.phase === "reinforce" || s.phase === "eject"
    );
    return relSeg ? relSeg.tStart_us : compiled.duration_us * 0.25;
  }
  let sawDraw = false;
  for (let i = 0; i < compiled.v.length; i++) {
    if (compiled.v[i] > 1e-6) sawDraw = true;
    else if (sawDraw && compiled.v[i] <= 1e-6) return i * compiled.dt_us;
  }
  return 0;
}

/**
 * Symmetric Chamber/2 4-section distributed RLC ladder with parallel meniscus
 * capillary compliance (C_m) and Laplace threshold rectifier diode (D_jet).
 */
export function simulateSpiceLadder(
  compiled: CompiledWaveform,
  paramsInput?: Partial<SpiceLadderParams>
): SimulationResult {
  const params: SpiceLadderParams = { ...DEFAULT_SPICE_LADDER_PARAMS, ...paramsInput };
  const paPerVEq = Math.max(1.0, params.pressure_per_v_eq ?? DEFAULT_SPICE_LADDER_PARAMS.pressure_per_v_eq!);
  const tailExtendUs = 4.0;
  const trace = runLadderTrace(
    compiled.v,
    compiled.baseline_v,
    compiled.duration_us,
    compiled.dt_us,
    params,
    tailExtendUs
  );

  const n = trace.tOut.length;
  const pVEq = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    pVEq[k] = trace.pMenPa[k] / paPerVEq;
  }

  const tRelUs = findReleaseTimeUs(compiled);
  const jet = summarizeJettingLobes(trace.tOut, trace.qJetM3S, compiled.dt_us, tRelUs, params);

  let pPeak = 0;
  for (let k = 0; k < n; k++) {
    if (trace.tOut[k] >= tRelUs && pVEq[k] > pPeak) pPeak = pVEq[k];
  }

  let sqSum = 0;
  let sqCnt = 0;
  for (let k = 0; k < n; k++) {
    if (trace.tOut[k] >= trace.tLastActive) {
      sqSum += pVEq[k] * pVEq[k];
      sqCnt++;
    }
  }
  const resRms = sqCnt > 0 ? Math.sqrt(sqSum / sqCnt) : 0;

  let offChannel: OffChannelSimulation | undefined;
  if (compiled.vOff) {
    let maxAbs = 0;
    for (let i = 0; i < compiled.vOff.length; i++) {
      const a = Math.abs(compiled.vOff[i]);
      if (a > maxAbs) maxAbs = a;
    }
    const pCapVEq = params.p_cap_pa / paPerVEq;
    if (maxAbs < 1e-9) {
      offChannel = { p_peak_v_eq: 0, residual_rms_v_eq: 0, jetting_margin_v_eq: pCapVEq, drop_vol_pl: 0 };
    } else {
      const offTrace = runLadderTrace(compiled.vOff, 0, compiled.duration_us, compiled.dt_us, params, tailExtendUs);
      const offJet = summarizeJettingLobes(offTrace.tOut, offTrace.qJetM3S, compiled.dt_us, 0, params);
      let offPeak = 0;
      let offSq = 0;
      let offCnt = 0;
      for (let k = 0; k < offTrace.tOut.length; k++) {
        const pv = offTrace.pMenPa[k] / paPerVEq;
        if (pv > offPeak) offPeak = pv;
        if (offTrace.tOut[k] >= offTrace.tLastActive) {
          offSq += pv * pv;
          offCnt++;
        }
      }
      offChannel = {
        p_peak_v_eq: offPeak,
        residual_rms_v_eq: offCnt > 0 ? Math.sqrt(offSq / offCnt) : 0,
        jetting_margin_v_eq: pCapVEq - offPeak,
        drop_vol_pl: offJet.volPl
      };
    }
  }

  return {
    engine: "spice-ladder",
    t_us: trace.tOut,
    p_v_eq: pVEq,
    q_proxy: jet.qProxy,
    p_cap_v: params.p_cap_pa / paPerVEq,
    t_rel_us: tRelUs,
    p_peak_v_eq: pPeak,
    q_peak_proxy: jet.qPeakProxy,
    vol_impulse_v_us: jet.volImpulseVEqUs,
    drop_vol_pl: jet.volPl,
    drop_vel_m_s: jet.dropVelMS,
    subdrop_volumes_pl: jet.subdropVolumesPl,
    subdrop_velocities_m_s: jet.subdropVelocitiesMS,
    subdrop_vel_spread_m_s: jet.subdropVelSpreadMS,
    subdrop_count: jet.subdropVolumesPl.length,
    t_jet_us: jet.tJetUs,
    residual_rms_v_eq: resRms,
    offChannel
  };
}

/**
 * Multi-shot DoD burst simulation carrying full RLC acoustic state and meniscus C_m charge
 * between consecutive firing pulses. Demonstrates flat shot-to-shot volume at low DoD
 * frequency (e.g. 20–33 kHz) vs acoustic modulation/droop at high frequency (e.g. 150–200 kHz).
 */
export function simulateMultiShotBurst(
  compiled: CompiledWaveform,
  paramsInput?: Partial<SpiceLadderParams>,
  opts: { shots: number; freq_khz: number } = { shots: 6, freq_khz: 33 }
): MultiShotBurstResult {
  const params: SpiceLadderParams = { ...DEFAULT_SPICE_LADDER_PARAMS, ...paramsInput };
  const paPerVEq = Math.max(1.0, params.pressure_per_v_eq ?? DEFAULT_SPICE_LADDER_PARAMS.pressure_per_v_eq!);
  const shots = Math.max(1, Math.min(32, Math.round(opts.shots)));
  const freqKhz = Math.max(0.5, Math.min(500, opts.freq_khz));
  const periodUs = 1000 / freqKhz;
  const dt = compiled.dt_us;
  const m = Math.max(1, Math.min(8, Math.round(params.sections_per_half ?? 4)));
  const ladder = createLadderState(m);

  const shotResults: MultiShotBurstShotResult[] = [];
  const totalSamples = Math.max(compiled.v.length, Math.ceil((shots * periodUs) / dt));
  const tAll = new Float64Array(totalSamples);
  const pAll = new Float64Array(totalSamples);
  const menAll = new Float64Array(totalSamples);

  const periodSteps = Math.max(1, Math.round(periodUs / dt));
  const tRelLocal = findReleaseTimeUs(compiled);
  let cursor = 0;
  let shot1Vol = 0;
  let currentState: Float64Array | undefined = new Float64Array(ladder.state.length);

  for (let sIdx = 0; sIdx < shots; sIdx++) {
    const startUs = sIdx * periodUs;
    const initMenPa = currentState[ladder.offPM];
    const initMenChargeFl = initMenPa * params.c_m * 1e15;

    const tailUs = Math.max(0, periodUs - compiled.duration_us);
    const trace = runLadderTrace(
      compiled.v,
      compiled.baseline_v,
      compiled.duration_us,
      dt,
      params,
      tailUs,
      currentState
    );
    currentState = trace.finalState;

    const nShot = Math.min(trace.tOut.length, periodSteps);
    for (let k = 0; k < nShot && cursor + k < totalSamples; k++) {
      tAll[cursor + k] = startUs + trace.tOut[k];
      pAll[cursor + k] = trace.pMenPa[k] / paPerVEq;
      menAll[cursor + k] = trace.pMenPa[k];
    }
    cursor += nShot;

    const shotT = trace.tOut.subarray(0, nShot);
    const shotQ = trace.qJetM3S.subarray(0, nShot);
    const jet = summarizeJettingLobes(shotT, shotQ, dt, Math.min(tRelLocal, periodUs), params);
    let pPeakPa = 0;
    for (let k = 0; k < nShot; k++) {
      if (trace.pMenPa[k] > pPeakPa) pPeakPa = trace.pMenPa[k];
    }
    if (sIdx === 0) shot1Vol = jet.volPl;

    shotResults.push({
      shotIndex: sIdx + 1,
      startTime_us: Number(startUs.toFixed(3)),
      drop_vol_pl: jet.volPl,
      drop_vel_m_s: jet.dropVelMS,
      p_peak_pa: pPeakPa,
      p_peak_v_eq: pPeakPa / paPerVEq,
      ratio_to_shot1: shot1Vol > 1e-9 ? jet.volPl / shot1Vol : jet.volPl > 1e-9 ? 1 : 0,
      initial_meniscus_pressure_pa: initMenPa,
      initial_meniscus_charge_fl: initMenChargeFl
    });
  }

  let minRatio = Infinity;
  let maxRatio = -Infinity;
  for (const r of shotResults) {
    if (r.ratio_to_shot1 < minRatio) minRatio = r.ratio_to_shot1;
    if (r.ratio_to_shot1 > maxRatio) maxRatio = r.ratio_to_shot1;
  }
  if (!Number.isFinite(minRatio)) minRatio = 0;
  if (!Number.isFinite(maxRatio)) maxRatio = 0;

  return {
    shots,
    dod_freq_khz: freqKhz,
    period_us: periodUs,
    shotResults,
    minRatio,
    maxRatio,
    modulationSpanPct: (maxRatio - minRatio) * 100,
    lastToFirstRatio: shotResults[shotResults.length - 1]?.ratio_to_shot1 ?? 0,
    t_us: tAll.subarray(0, cursor),
    p_v_eq: pAll.subarray(0, cursor),
    meniscus_p_pa: menAll.subarray(0, cursor)
  };
}
