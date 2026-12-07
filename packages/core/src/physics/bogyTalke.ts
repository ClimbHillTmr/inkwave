import type { BogyTalkeParams, CompiledWaveform, SimulationResult } from "../types.js";

export const DEFAULT_BOGY_TALKE_PARAMS: BogyTalkeParams = {
  t_a_us: 2.2,
  r_ref: 0.72,
  p_cap_v: 15.0,
  tau_n_us: 0.45,
  tau_r_us: 0.12,
  volume_scale_pl_per_v_us: 0.18
};

/**
 * 1D Bogy & Talke (1984) compressible acoustic cavity + inertial-capillary nozzle outflow model.
 * Unifies continuous PWL ramps and discrete shared-wall voltage steps via discrete dV impulses.
 */
export function simulateBogyTalke1D(
  compiled: CompiledWaveform,
  paramsInput?: Partial<BogyTalkeParams>
): SimulationResult {
  const params: BogyTalkeParams = { ...DEFAULT_BOGY_TALKE_PARAMS, ...paramsInput };
  const t_a_us = Math.max(0.05, params.t_a_us);
  const r_ref = Math.min(0.99, Math.max(0.01, params.r_ref));
  const p_cap_v = Math.max(0.0, params.p_cap_v);
  const tau_n_us = Math.max(0.02, params.tau_n_us);
  const tau_r_us = Math.max(0.01, params.tau_r_us);
  const volScale = Math.max(0.001, params.volume_scale_pl_per_v_us ?? 0.18);

  const dt = compiled.dt_us;
  const vSrc = compiled.v;
  const nSrc = vSrc.length;

  // Build voltage change impulses (outward deflection +dV -> negative cavity pressure -dV)
  const impulses: Array<{ idx: number; amp: number }> = [];
  let prev = compiled.baseline_v;
  for (let i = 0; i < nSrc; i++) {
    const dv = vSrc[i] - prev;
    if (Math.abs(dv) > 1e-9) {
      impulses.push({ idx: i, amp: -dv });
      prev = vSrc[i];
    }
  }
  if (Math.abs(prev - compiled.baseline_v) > 1e-9) {
    impulses.push({ idx: nSrc, amp: -(compiled.baseline_v - prev) });
  }

  // Extend simulation window slightly beyond waveform end to capture settling & outflow
  const simEndUs = Math.max(compiled.duration_us + 2.0 * dt, compiled.duration_us + 1.5 * tau_n_us);
  const nSim = Math.max(nSrc, Math.floor(simEndUs / dt) + 1);
  const tOut = new Float64Array(nSim);
  const pOut = new Float64Array(nSim);
  const qOut = new Float64Array(nSim);

  for (let k = 0; k < nSim; k++) {
    tOut[k] = k * dt;
  }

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
    // Shared-wall: first release after initial draw
    let sawDraw = false;
    for (let i = 0; i < nSrc; i++) {
      if (vSrc[i] > 1e-6) sawDraw = true;
      else if (sawDraw && vSrc[i] <= 1e-6) {
        tRelUs = i * dt;
        break;
      }
    }
  }

  // Superpose open-open cavity reflections m = 0..7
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
      for (let k = startK; k < nSim; k++) {
        const tau = tOut[k] - t0;
        pOut[k] += step * (1 - Math.exp(-tau / tau_r_us));
      }
    }
  }

  // Meniscus capillary threshold + viscous-inertial nozzle outflow
  let q = 0;
  let volImpulse = 0;
  let qPeak = 0;
  let jetting = false;
  let tJetUs = 0;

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
      volImpulse += q * dt;
      tJetUs += dt;
      if (q > qPeak) qPeak = q;
    } else {
      break;
    }
  }

  // Peak pressure after release & residual oscillation RMS after last active edge
  let pPeak = 0;
  for (let k = 0; k < nSim; k++) {
    if (tOut[k] >= tRelUs && pOut[k] > pPeak) {
      pPeak = pOut[k];
    }
  }
  const tLastActive =
    impulses.length > 0 ? impulses[impulses.length - 1].idx * dt : compiled.duration_us;
  let sqSum = 0;
  let sqCount = 0;
  for (let k = 0; k < nSim; k++) {
    if (tOut[k] >= tLastActive) {
      sqSum += pOut[k] * pOut[k];
      sqCount++;
    }
  }
  const resRms = sqCount > 0 ? Math.sqrt(sqSum / sqCount) : 0;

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
    t_jet_us: tJetUs,
    residual_rms_v_eq: resRms
  };
}
