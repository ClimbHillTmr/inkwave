import { compileWaveform } from "../compiler.js";
import type {
  CalibrationOptions,
  CalibrationPoint,
  CalibrationPointFit,
  CalibrationResult,
  CompiledWaveform,
  FrequencyCalibrationOptions,
  FrequencyCalibrationPointFit,
  FrequencyCalibrationResult,
  FrequencySweepPoint,
  HoathFrequencyParams,
  InkWaveDocument
} from "../types.js";
import {
  computeBogyTalkeSampleCount,
  integrateNozzleOutflowImpulse,
  prepareBogyTalkeCalibrationPressure,
  type CachedBogyTalkePressure
} from "./bogyTalke.js";
import {
  computeLemSampleCount,
  prepareLemCalibrationPressure,
  type CachedLemPressure
} from "./lem.js";

export function parseCalibrationCsv(csvText: string): CalibrationPoint[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
  if (lines.length < 2) {
    throw new Error("Calibration CSV must contain a header and at least 1 data row");
  }
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const idxV = headers.findIndex((h) => h === "voltage_v" || h === "voltage" || h === "v");
  const idxDwell = headers.findIndex((h) => h === "dwell_us" || h === "timing_us");
  const idxSclk = headers.findIndex((h) => h === "sclk_ns" || h === "sclk");
  const idxVol = headers.findIndex((h) => h === "drop_vol_pl" || h === "volume_pl" || h === "vol_pl");
  const idxGroup = headers.findIndex((h) => h === "group" || h === "batch");
  const idxWfid = headers.findIndex((h) => h === "waveform_id" || h === "wfid");

  if (idxV < 0 || idxVol < 0 || (idxDwell < 0 && idxSclk < 0)) {
    throw new Error(
      "CSV requires columns: voltage_v, (dwell_us or sclk_ns), drop_vol_pl"
    );
  }

  const pts: CalibrationPoint[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const v = Number(cols[idxV]);
    const vol = Number(cols[idxVol]);
    const timing_us = idxDwell >= 0 ? Number(cols[idxDwell]) : Number(cols[idxSclk]) * 1e-3;
    if (!Number.isFinite(v) || !Number.isFinite(vol) || !Number.isFinite(timing_us)) {
      continue;
    }
    pts.push({
      voltage_v: v,
      timing_us,
      drop_vol_pl: vol,
      group: idxGroup >= 0 && cols[idxGroup] ? cols[idxGroup] : "default",
      waveform_id: idxWfid >= 0 && cols[idxWfid] ? cols[idxWfid] : undefined
    });
  }
  if (pts.length < 2) {
    throw new Error("Calibration CSV requires at least 2 valid numeric rows");
  }
  return pts;
}

function isCompiledWaveform(entry: InkWaveDocument | CompiledWaveform): entry is CompiledWaveform {
  return "t_us" in entry && "v" in entry && entry.t_us instanceof Float64Array;
}

function buildPointDoc(baseDoc: InkWaveDocument, pt: CalibrationPoint): InkWaveDocument {
  const doc: InkWaveDocument = structuredClone(baseDoc);
  if (doc.mode === "pwl" && doc.pwl) {
    delete doc.grayscale;
    const base = doc.pwl.baseline_v ?? 0;
    const peak = Math.max(
      1e-6,
      ...doc.pwl.segments.map((s) => Math.abs(s.to_v - base))
    );
    const scale = pt.voltage_v / peak;
    doc.pwl.segments = doc.pwl.segments.map((s) => {
      const next = { ...s, to_v: base + (s.to_v - base) * scale };
      if (next.phase === "dwell" && typeof next.dur_us === "number") {
        next.dur_us = pt.timing_us;
      }
      return next;
    });
  } else if (doc.mode === "shared-wall" && doc.sharedWall) {
    delete doc.grayscale;
    doc.sharedWall.drive_v = pt.voltage_v;
    doc.sharedWall.sclk_ns = pt.timing_us * 1000;
  }
  return doc;
}

function scaleCompiledForPoint(
  compiled: CompiledWaveform,
  pt: CalibrationPoint,
  dt_us: number
): CompiledWaveform {
  if (compiled.mode === "shared-wall" && compiled.sharedWall) {
    const sw = compiled.sharedWall;
    const doc: InkWaveDocument = {
      name: compiled.name,
      mode: "shared-wall",
      sharedWall: {
        sclk_ns: pt.timing_us * 1000,
        drive_v: pt.voltage_v,
        phaseCount: sw.phaseCount,
        alignment: sw.alignment,
        tracks: {
          activeOn: sw.b1_activeOn,
          activeOff: sw.b0_activeOff,
          inactive: sw.b2_inactive
        }
      }
    };
    return compileWaveform(doc, { dt_us });
  }

  // Generic PWL compiled waveform: scale amplitude around baseline_v and dwell segments if present
  const base = compiled.baseline_v;
  const peak = Math.max(1e-6, Math.abs(compiled.vMax - base), Math.abs(compiled.vMin - base));
  const vScale = pt.voltage_v / peak;
  const doc: InkWaveDocument = {
    name: compiled.name,
    mode: "pwl",
    pwl: {
      baseline_v: base,
      segments: compiled.segments.map((s) => ({
        kind: s.kind,
        dur_us: s.phase === "dwell" ? pt.timing_us : s.dur_us,
        to_v: base + (s.vEnd - base) * vScale,
        phase: s.phase,
        label: s.label
      }))
    }
  };
  return compileWaveform(doc, { dt_us });
}

function fitLinearBaseline(points: CalibrationPoint[]): number[] {
  // Linear OLS per group: drop_vol = a + b * voltage_v
  const groups = Array.from(new Set(points.map((p) => p.group)));
  const preds = new Array<number>(points.length).fill(0);
  for (const grp of groups) {
    const idxs = points.map((p, i) => (p.group === grp ? i : -1)).filter((i) => i >= 0);
    const n = idxs.length;
    if (n < 2) {
      idxs.forEach((i) => (preds[i] = points[i].drop_vol_pl));
      continue;
    }
    let sx = 0;
    let sy = 0;
    for (const i of idxs) {
      sx += points[i].voltage_v;
      sy += points[i].drop_vol_pl;
    }
    const mx = sx / n;
    const my = sy / n;
    let num = 0;
    let den = 0;
    for (const i of idxs) {
      const dx = points[i].voltage_v - mx;
      num += dx * (points[i].drop_vol_pl - my);
      den += dx * dx;
    }
    const slope = den > 1e-12 ? num / den : 0;
    const intercept = my - slope * mx;
    for (const i of idxs) {
      preds[i] = Math.max(0, intercept + slope * points[i].voltage_v);
    }
  }
  return preds;
}

export function calibratePhysicsModel(
  baseDoc: InkWaveDocument,
  points: CalibrationPoint[],
  engine: "bogy-talke-1d" | "lem-helmholtz" = "bogy-talke-1d",
  onProgressOrOptions?: ((pct: number) => void) | CalibrationOptions
): CalibrationResult {
  const opts: CalibrationOptions =
    typeof onProgressOrOptions === "function"
      ? { onProgress: onProgressOrOptions }
      : onProgressOrOptions ?? {};
  const onProgress = opts.onProgress;
  const fitTauN = opts.fitTauN ?? true;
  const waveformsById = opts.waveformsById;

  const dt_us = 0.02;
  const compiledPoints = points.map((pt) => {
    const matched = pt.waveform_id && waveformsById ? waveformsById[pt.waveform_id] : undefined;
    if (matched) {
      if (isCompiledWaveform(matched)) {
        return scaleCompiledForPoint(matched, pt, dt_us);
      }
      return compileWaveform(buildPointDoc(matched, pt), { dt_us });
    }
    return compileWaveform(buildPointDoc(baseDoc, pt), { dt_us });
  });
  const groups = Array.from(new Set(points.map((p) => p.group)));
  const groupIndices = groups.map((grp) => ({
    grp,
    idxs: points.map((p, i) => (p.group === grp ? i : -1)).filter((i) => i >= 0)
  }));

  const defaultTauN =
    engine === "bogy-talke-1d"
      ? baseDoc.physics?.bogyTalke?.tau_n_us ?? 0.45
      : baseDoc.physics?.lem?.tau_n_us ?? 0.45;
  const defaultTauR = baseDoc.physics?.bogyTalke?.tau_r_us ?? 0.12;
  const defaultGain = baseDoc.physics?.lem?.gain ?? 1.6;
  const maxTailTauN = Math.max(2.0, defaultTauN);

  const btPressureCache = new Map<string, CachedBogyTalkePressure[]>();
  const lemPressureCache = new Map<string, CachedLemPressure[]>();
  const rawImpulses = new Float64Array(compiledPoints.length);

  const getBtPressures = (p1: number, p2: number): CachedBogyTalkePressure[] => {
    const key = `${p1}|${p2}`;
    let cached = btPressureCache.get(key);
    if (!cached) {
      cached = compiledPoints.map((c) =>
        prepareBogyTalkeCalibrationPressure(c, p1, p2, defaultTauR, maxTailTauN)
      );
      btPressureCache.set(key, cached);
    }
    return cached;
  };

  const getLemPressures = (p1: number, p2: number): CachedLemPressure[] => {
    const key = `${p1}|${p2}`;
    let cached = lemPressureCache.get(key);
    if (!cached) {
      cached = compiledPoints.map((c) =>
        prepareLemCalibrationPressure(c, p1, p2, defaultGain, maxTailTauN)
      );
      lemPressureCache.set(key, cached);
    }
    return cached;
  };

  const evalCandidate = (
    p1: number, // t_a_us or f_res_khz
    p2: number, // r_ref or zeta
    p3: number, // p_cap_v
    p4: number // tau_n_us
  ): { rmse: number; preds: number[]; scales: Record<string, number> } => {
    if (engine === "bogy-talke-1d") {
      const traces = getBtPressures(p1, p2);
      for (let i = 0; i < traces.length; i++) {
        const tr = traces[i];
        const nSim = computeBogyTalkeSampleCount(tr.duration_us, tr.dt, tr.nSrc, tr.t_a_us, p4);
        rawImpulses[i] = integrateNozzleOutflowImpulse(
          tr.tOut,
          tr.pOut,
          nSim,
          tr.dt,
          tr.tRelUs,
          p3,
          p4
        );
      }
    } else {
      const traces = getLemPressures(p1, p2);
      for (let i = 0; i < traces.length; i++) {
        const tr = traces[i];
        const nSim = computeLemSampleCount(tr.duration_us, tr.dt, tr.nSrc, tr.f_res_khz, p4);
        rawImpulses[i] = integrateNozzleOutflowImpulse(
          tr.tOut,
          tr.pOut,
          nSim,
          tr.dt,
          tr.tRelUs,
          p3,
          p4
        );
      }
    }

    const scales: Record<string, number> = {};
    const preds = new Array<number>(points.length).fill(0);
    let sqErr = 0;

    for (const { grp, idxs } of groupIndices) {
      let num = 0;
      let den = 0;
      for (const i of idxs) {
        num += rawImpulses[i] * points[i].drop_vol_pl;
        den += rawImpulses[i] * rawImpulses[i];
      }
      if (den <= 1e-12) {
        return { rmse: 1e9, preds, scales };
      }
      const s = Math.max(0.001, num / den);
      scales[grp] = s;
      for (const i of idxs) {
        const pred = s * rawImpulses[i];
        preds[i] = pred;
        const err = pred - points[i].drop_vol_pl;
        sqErr += err * err;
      }
    }

    return { rmse: Math.sqrt(sqErr / points.length), preds, scales };
  };

  // Broadened coarse grid covering MEMS (1.2..2.5 us), shared-wall (1.8..3.5 us), and bulk PZT (4.5..6.0 us)
  let bestP1 = engine === "bogy-talke-1d" ? 2.2 : 180;
  let bestP2 = engine === "bogy-talke-1d" ? 0.72 : 0.18;
  let bestP3 = 15;
  let bestP4 = defaultTauN;
  let bestEval = { rmse: Infinity, preds: [] as number[], scales: {} as Record<string, number> };

  const p1Grid =
    engine === "bogy-talke-1d"
      ? [1.2, 1.7, 2.2, 2.8, 3.5, 4.3, 5.2, 6.0]
      : [60, 100, 140, 180, 230, 300];
  const p2Grid = engine === "bogy-talke-1d" ? [0.5, 0.65, 0.78, 0.88] : [0.08, 0.16, 0.24, 0.35];
  const p3Grid = [8, 12, 16, 20, 25];
  const p4Grid = fitTauN ? [0.25, 0.45, 0.75] : [defaultTauN];

  const totalCoarse = p1Grid.length * p2Grid.length * p3Grid.length * p4Grid.length;
  let stepCount = 0;

  for (const p1 of p1Grid) {
    for (const p2 of p2Grid) {
      for (const p3 of p3Grid) {
        for (const p4 of p4Grid) {
          const res = evalCandidate(p1, p2, p3, p4);
          if (res.rmse < bestEval.rmse) {
            bestEval = res;
            bestP1 = p1;
            bestP2 = p2;
            bestP3 = p3;
            bestP4 = p4;
          }
          stepCount++;
          if (onProgress && stepCount % 20 === 0) {
            onProgress(Math.round((stepCount / totalCoarse) * 70));
          }
        }
      }
    }
  }

  // Local 4D coordinate & pairwise refinement (converges cleanly across [1.2, 6.0] us without 3^4 blowup)
  let d1 = engine === "bogy-talke-1d" ? 0.35 : 22;
  let d2 = 0.06;
  let d3 = 2.0;
  let d4 = fitTauN ? 0.14 : 0;

  const clampParams = (c1: number, c2: number, c3: number, c4: number) => ({
    c1: engine === "bogy-talke-1d" ? Math.min(7.5, Math.max(0.4, c1)) : Math.min(450, Math.max(25, c1)),
    c2: engine === "bogy-talke-1d" ? Math.min(0.95, Math.max(0.1, c2)) : Math.min(0.9, Math.max(0.02, c2)),
    c3: Math.min(40, Math.max(1, c3)),
    c4: Math.min(2.0, Math.max(0.05, c4))
  });

  for (let round = 0; round < 4; round++) {
    // Joint 3D refinement of (p1, p2, p3) at current p4
    for (const s1 of [-1, 0, 1]) {
      for (const s2 of [-1, 0, 1]) {
        for (const s3 of [-1, 0, 1]) {
          if (s1 === 0 && s2 === 0 && s3 === 0) continue;
          const cl = clampParams(bestP1 + s1 * d1, bestP2 + s2 * d2, bestP3 + s3 * d3, bestP4);
          const res = evalCandidate(cl.c1, cl.c2, cl.c3, cl.c4);
          if (res.rmse < bestEval.rmse) {
            bestEval = res;
            bestP1 = cl.c1;
            bestP2 = cl.c2;
            bestP3 = cl.c3;
            bestP4 = cl.c4;
          }
        }
      }
    }
    // Refine p4 (tau_n_us) jointly with p3 (p_cap_v) when enabled
    if (fitTauN && d4 > 1e-4) {
      for (const s4 of [-1, 1]) {
        for (const s3 of [-1, 0, 1]) {
          const cl = clampParams(bestP1, bestP2, bestP3 + s3 * d3, bestP4 + s4 * d4);
          const res = evalCandidate(cl.c1, cl.c2, cl.c3, cl.c4);
          if (res.rmse < bestEval.rmse) {
            bestEval = res;
            bestP1 = cl.c1;
            bestP2 = cl.c2;
            bestP3 = cl.c3;
            bestP4 = cl.c4;
          }
        }
      }
    }
    d1 *= 0.45;
    d2 *= 0.45;
    d3 *= 0.45;
    d4 *= 0.45;
    onProgress?.(72 + round * 7);
  }

  onProgress?.(100);

  const roundedP1 = engine === "bogy-talke-1d" ? Number(bestP1.toFixed(3)) : Number(bestP1.toFixed(2));
  const roundedP2 = Number(bestP2.toFixed(3));
  const roundedP3 = Number(bestP3.toFixed(2));
  const roundedP4 = Number(bestP4.toFixed(3));
  const finalEval = evalCandidate(roundedP1, roundedP2, roundedP3, roundedP4);
  if (finalEval.rmse <= bestEval.rmse * 1.05 + 1e-6) {
    bestEval = finalEval;
    bestP1 = roundedP1;
    bestP2 = roundedP2;
    bestP3 = roundedP3;
    bestP4 = roundedP4;
  }

  const bestParams: Record<string, number> =
    engine === "bogy-talke-1d"
      ? {
          t_a_us: bestP1,
          r_ref: bestP2,
          p_cap_v: bestP3,
          tau_n_us: bestP4
        }
      : {
          f_res_khz: bestP1,
          zeta: bestP2,
          p_cap_v: bestP3,
          tau_n_us: bestP4
        };

  const linearPreds = fitLinearBaseline(points);
  let linSqErr = 0;
  const pointFits: CalibrationPointFit[] = points.map((pt, i) => {
    const linErr = linearPreds[i] - pt.drop_vol_pl;
    linSqErr += linErr * linErr;
    return {
      point: pt,
      predicted_pl: bestEval.preds[i] ?? 0,
      linear_baseline_pl: linearPreds[i],
      residual_pl: (bestEval.preds[i] ?? 0) - pt.drop_vol_pl
    };
  });
  const linearRmse = Math.sqrt(linSqErr / points.length);
  const improvement = bestEval.rmse > 1e-9 ? linearRmse / bestEval.rmse : 1.0;

  return {
    engine,
    bestParams,
    groupScales: bestEval.scales,
    modelRmse_pl: bestEval.rmse,
    linearBaselineRmse_pl: linearRmse,
    improvementFactor: improvement,
    points: pointFits
  };
}

// ---------------------------------------------------------------------------
// Hoath (2015) Analytical Frequency-Response Model & (f_H, Q) Calibration Mode
// ---------------------------------------------------------------------------
// Literature basis:
//   S. D. Hoath, "A Simple Model for DoD Inkjet Frequency Response",
//   Proc. IS&T NIP31 / Digital Fabrication 2015, pp. 8–12 (2015).
//
// Governing closed-form equations (pulse width ≈ OPW = 1 / (2 * f_H), zero phase offset φ = 0):
//   OPW = 1 / (2 * f_H)   (OPW_us = 500 / f_H_khz)
//   B   ≈ f_H / Q         (flat operating bandwidth)
//   a(f) = 2 * pi * f_H * sqrt(1 - 1 / (4 * Q^2)) / f   (damped Helmholtz oscillator, Q > 0.5)
//        or 2 * pi * f_H / f                             (high-Q undamped simplification)
//   b(f) = pi * f_H / (Q * f)
//   D(a, b) = (1 - exp(-b))^2 + 4 * exp(-b) * sin^2(a / 2)   [= 1 + exp(-2b) - 2*cos(a)*exp(-b)]
//   R(f)    = (1 - cos(a) * exp(-b)) / D(a, b)
//   R(N, f) = ((1 - cos(a)*exp(-b))*(1 - cos(N*a)*exp(-N*b)) + sin(a)*sin(N*a)*exp(-(N+1)*b)) / D(a, b)
//
// Clean-room & non-misattribution notice:
//   The built-in SYNTHETIC_FREQ_SWEEP_CSV below uses purely synthetic GS6-scale textbook parameters
//   (6 pL sub-drop class, f_H = 140 kHz, Q = 5.0, OPW ≈ 3.57 µs, v0 = 6.0 m/s; nozzle scaling
//   referenced to Jackson & Condie 2019 GS12 = 35 µm). It is NOT hardware-measured data.
//   Do NOT attribute XJ1001's public Hoath (2015) parameters (f_H ≈ 188 kHz, Q ≈ 6.5–7) to any
//   other printhead model.

export const SYNTHETIC_FREQ_SWEEP_CSV = `# Purely synthetic GS6-scale Hoath (2015) frequency-sweep benchmark (NOT measured hardware data)
# Synthetic generator: f_H = 140 kHz (OPW = 3.571 us), Q = 5.0, v0 = 6.0 m/s, 6 pL class (nozzle scaled from Jackson & Condie 2019 GS12 = 35 um)
freq_khz,drop_vel_m_s,group
5,6.0058,gs6_synthetic
8,6.0129,gs6_synthetic
10,5.9916,gs6_synthetic
12,5.9864,gs6_synthetic
14,6.0226,gs6_synthetic
16,6.0007,gs6_synthetic
18,5.9826,gs6_synthetic
20,6.0689,gs6_synthetic
22,5.9598,gs6_synthetic
24,6.0482,gs6_synthetic
26,5.8564,gs6_synthetic
28,6.2709,gs6_synthetic
30,5.8122,gs6_synthetic
32,5.7557,gs6_synthetic
35,6.5114,gs6_synthetic
38,5.6879,gs6_synthetic
40,5.4130,gs6_synthetic
44,6.3272,gs6_synthetic
46.7,7.0598,gs6_synthetic
50,6.0707,gs6_synthetic
54,5.0886,gs6_synthetic
58,5.0160,gs6_synthetic
64,6.3497,gs6_synthetic
70,8.3898,gs6_synthetic`;

function computeHoathAB(
  freq_khz: number,
  f_h_khz: number,
  q_factor: number,
  dampedFrequency: boolean
): { a: number; b: number } {
  if (!Number.isFinite(freq_khz) || freq_khz <= 0) {
    throw new RangeError("freq_khz must be a strictly positive finite number");
  }
  if (!Number.isFinite(f_h_khz) || f_h_khz <= 0) {
    throw new RangeError("f_h_khz must be a strictly positive finite number");
  }
  const minQ = dampedFrequency ? 0.5001 : 0.1;
  if (!Number.isFinite(q_factor) || q_factor <= minQ) {
    throw new RangeError(`q_factor must be > ${minQ} for underdamped Helmholtz response`);
  }
  const dampFactor = dampedFrequency ? Math.sqrt(1 - 1 / (4 * q_factor * q_factor)) : 1.0;
  const a = (2 * Math.PI * f_h_khz * dampFactor) / freq_khz;
  const b = (Math.PI * f_h_khz) / (q_factor * freq_khz);
  return { a, b };
}

/**
 * Evaluates Hoath (2015) steady-state continuous-train frequency response R(f)
 * using the cancellation-free denominator D(a, b) = (1 - e^-b)^2 + 4 e^-b sin^2(a/2).
 */
export function evaluateHoathSteadyStateR(
  freq_khz: number,
  f_h_khz: number,
  q_factor: number,
  dampedFrequency = true
): number {
  const { a, b } = computeHoathAB(freq_khz, f_h_khz, q_factor, dampedFrequency);
  if (b > 50) return 1.0;
  const eb = Math.exp(-b);
  const sinHalf = Math.sin(0.5 * a);
  const oneMinusEb = 1 - eb;
  const denom = oneMinusEb * oneMinusEb + 4 * eb * sinHalf * sinHalf;
  if (denom <= 1e-18) return 1.0;
  return (1 - Math.cos(a) * eb) / denom;
}

/**
 * Evaluates Hoath (2015) finite N-pulse burst frequency response R(N, f).
 * Exact closed-form equivalence: R(N, f) === sum_{k=0}^{N-1} exp(-k*b) * cos(k*a).
 * Guarantees R(1, f) === 1 and lim_{N -> Infinity} R(N, f) === R(f).
 */
export function evaluateHoathBurstR(
  freq_khz: number,
  nPulses: number,
  f_h_khz: number,
  q_factor: number,
  dampedFrequency = true
): number {
  if (!Number.isFinite(nPulses)) {
    return evaluateHoathSteadyStateR(freq_khz, f_h_khz, q_factor, dampedFrequency);
  }
  const N = Math.round(nPulses);
  if (N < 1) {
    throw new RangeError("nPulses must be an integer >= 1 (or Infinity for steady state)");
  }
  if (N === 1) {
    // Validate inputs then return exact analytical limit 1
    computeHoathAB(freq_khz, f_h_khz, q_factor, dampedFrequency);
    return 1.0;
  }
  const { a, b } = computeHoathAB(freq_khz, f_h_khz, q_factor, dampedFrequency);
  if (b > 50) return 1.0;
  const eb = Math.exp(-b);
  const sinHalf = Math.sin(0.5 * a);
  const oneMinusEb = 1 - eb;
  const denom = oneMinusEb * oneMinusEb + 4 * eb * sinHalf * sinHalf;
  if (denom <= 1e-18) return N;

  const nb = N * b;
  const eNb = nb > 700 ? 0 : Math.exp(-nb);
  const eN1b = nb + b > 700 ? 0 : Math.exp(-(nb + b));
  const num =
    (1 - Math.cos(a) * eb) * (1 - Math.cos(N * a) * eNb) +
    Math.sin(a) * Math.sin(N * a) * eN1b;
  return num / denom;
}

export function parseFrequencySweepCsv(csvText: string): FrequencySweepPoint[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
  if (lines.length < 2) {
    throw new Error("Frequency-sweep CSV must contain a header and at least 1 data row");
  }
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const idxF = headers.findIndex(
    (h) => h === "freq_khz" || h === "frequency_khz" || h === "f_khz" || h === "freq"
  );
  const idxResp = headers.findIndex(
    (h) =>
      h === "response" ||
      h === "drop_vel_m_s" ||
      h === "velocity_m_s" ||
      h === "vel_m_s" ||
      h === "drop_vol_pl" ||
      h === "volume_pl" ||
      h === "relative_response" ||
      h === "ratio"
  );
  const idxN = headers.findIndex((h) => h === "n_pulses" || h === "burst_n" || h === "npulses");
  const idxGroup = headers.findIndex((h) => h === "group" || h === "batch");

  if (idxF < 0 || idxResp < 0) {
    throw new Error(
      "Frequency-sweep CSV requires columns: freq_khz and (drop_vel_m_s | drop_vol_pl | response)"
    );
  }

  const respHeader = headers[idxResp];
  const observable: FrequencySweepPoint["observable"] =
    respHeader.includes("vel")
      ? "velocity_m_s"
      : respHeader.includes("vol")
        ? "drop_vol_pl"
        : "ratio";

  const pts: FrequencySweepPoint[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const freq_khz = Number(cols[idxF]);
    const response = Number(cols[idxResp]);
    if (!Number.isFinite(freq_khz) || freq_khz <= 0 || !Number.isFinite(response)) {
      continue;
    }
    let nPulses: number | undefined;
    if (idxN >= 0 && cols[idxN]) {
      const rawN = cols[idxN].toLowerCase();
      if (rawN !== "inf" && rawN !== "infinity" && rawN !== "steady") {
        const parsedN = Number(cols[idxN]);
        if (Number.isFinite(parsedN) && parsedN >= 1) {
          nPulses = Math.round(parsedN);
        }
      }
    }
    pts.push({
      freq_khz,
      response,
      ...(nPulses !== undefined ? { nPulses } : {}),
      group: idxGroup >= 0 && cols[idxGroup] ? cols[idxGroup] : "default",
      observable
    });
  }

  if (pts.length < 3) {
    throw new Error("Frequency-sweep CSV requires at least 3 valid numeric rows");
  }
  return pts;
}

/**
 * Fits Hoath (2015) analytical frequency-response parameters (f_H, Q, y0[, alpha])
 * via 2D coarse grid search + Top-3 multi-basin coordinate refinement with exact closed-form OLS.
 * Assumes drive pulse width is approximately matched to OPW = 1 / (2 * f_H) (zero phase offset).
 */
export function calibrateFrequencyResponse(
  points: FrequencySweepPoint[],
  options?: FrequencyCalibrationOptions
): FrequencyCalibrationResult {
  if (!Array.isArray(points) || points.length < 3) {
    throw new Error("calibrateFrequencyResponse requires at least 3 valid frequency-sweep points");
  }
  for (const p of points) {
    if (!Number.isFinite(p.freq_khz) || p.freq_khz <= 0 || !Number.isFinite(p.response)) {
      throw new RangeError("All FrequencySweepPoint entries must have finite freq_khz > 0 and finite response");
    }
  }

  const mode = options?.mode ?? "strict";
  const dampedFrequency = options?.dampedFrequency ?? true;
  const defaultN = options?.nPulses;
  const fHMin = Math.max(5, options?.fHBounds_khz?.[0] ?? 40);
  const fHMax = Math.max(fHMin + 5, options?.fHBounds_khz?.[1] ?? 350);
  const qMin = Math.max(dampedFrequency ? 0.6 : 0.2, options?.qBounds?.[0] ?? 1.5);
  const qMax = Math.max(qMin + 0.2, options?.qBounds?.[1] ?? 16.0);
  const onProgress = options?.onProgress;

  const n = points.length;
  let yMean = 0;
  let maxFreq = 0;
  for (let i = 0; i < n; i++) {
    yMean += points[i].response;
    if (points[i].freq_khz > maxFreq) maxFreq = points[i].freq_khz;
  }
  yMean /= n;
  let ssTot = 0;
  for (let i = 0; i < n; i++) {
    const dy = points[i].response - yMean;
    ssTot += dy * dy;
  }
  const baselineRmse = Math.sqrt(ssTot / n);

  const rBuf = new Float64Array(n);

  const evalCandidate = (
    fH: number,
    Q: number
  ): { rmse: number; y0: number; alpha: number; preds: number[]; rVals: number[] } => {
    for (let i = 0; i < n; i++) {
      const nPulse = points[i].nPulses ?? defaultN;
      rBuf[i] =
        nPulse !== undefined && Number.isFinite(nPulse)
          ? evaluateHoathBurstR(points[i].freq_khz, nPulse, fH, Q, dampedFrequency)
          : evaluateHoathSteadyStateR(points[i].freq_khz, fH, Q, dampedFrequency);
    }

    let y0 = yMean;
    let alpha = 1.0;

    if (mode === "strict") {
      // Closed-form OLS: minimize sum((y_i - y0 * R_i)^2)
      let num = 0;
      let den = 0;
      for (let i = 0; i < n; i++) {
        num += rBuf[i] * points[i].response;
        den += rBuf[i] * rBuf[i];
      }
      y0 = den > 1e-12 ? Math.max(1e-6, num / den) : Math.max(1e-6, yMean);
      alpha = 1.0;
    } else {
      // Coupled model: y_hat = y0 + c * (R - 1), where c = y0 * alpha -> exact 2-var OLS
      let sx = 0;
      let sy = 0;
      for (let i = 0; i < n; i++) {
        sx += rBuf[i] - 1;
        sy += points[i].response;
      }
      const mx = sx / n;
      const my = sy / n;
      let sxx = 0;
      let sxy = 0;
      for (let i = 0; i < n; i++) {
        const dx = rBuf[i] - 1 - mx;
        sxx += dx * dx;
        sxy += dx * (points[i].response - my);
      }
      const cSlope = sxx > 1e-12 ? sxy / sxx : 0;
      y0 = Math.max(1e-6, my - cSlope * mx);
      alpha = Math.min(3.0, Math.max(0.05, cSlope / y0));
    }

    let sqErr = 0;
    const preds = new Array<number>(n);
    const rVals = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      const rVal = rBuf[i];
      rVals[i] = rVal;
      const pred = mode === "strict" ? y0 * rVal : y0 * (1 + alpha * (rVal - 1));
      preds[i] = pred;
      const err = pred - points[i].response;
      sqErr += err * err;
    }
    return { rmse: Math.sqrt(sqErr / n), y0, alpha, preds, rVals };
  };

  // 1) Coarse 2D grid over (f_H, Q)
  const fHStep = Math.max(1.0, Math.min(5.0, (fHMax - fHMin) / 40));
  const fHGrid: number[] = [];
  for (let f = fHMin; f <= fHMax + 1e-9; f += fHStep) {
    fHGrid.push(Math.min(fHMax, f));
  }
  const nQ = 30;
  const logQMin = Math.log(qMin);
  const logQMax = Math.log(qMax);
  const qGrid: number[] = [];
  for (let j = 0; j < nQ; j++) {
    qGrid.push(Math.exp(logQMin + ((logQMax - logQMin) * j) / (nQ - 1)));
  }

  const coarseCandidates: Array<{ fH: number; Q: number; rmse: number }> = [];
  const totalCoarse = fHGrid.length * qGrid.length;
  let stepCount = 0;

  for (const fH of fHGrid) {
    let bestQForF = qGrid[0];
    let bestRmseForF = Infinity;
    for (const Q of qGrid) {
      const res = evalCandidate(fH, Q);
      if (res.rmse < bestRmseForF) {
        bestRmseForF = res.rmse;
        bestQForF = Q;
      }
      stepCount++;
      if (onProgress && stepCount % 100 === 0) {
        onProgress(Math.round((stepCount / totalCoarse) * 65));
      }
    }
    coarseCandidates.push({ fH, Q: bestQForF, rmse: bestRmseForF });
  }

  // Select top-3 well-separated basins in f_H (prevents sub-harmonic alias lock-in)
  coarseCandidates.sort((a, b) => a.rmse - b.rmse);
  const minBasinSepKhz = Math.max(10, (fHMax - fHMin) * 0.05);
  const seeds: Array<{ fH: number; Q: number; rmse: number }> = [];
  for (const cand of coarseCandidates) {
    if (seeds.every((s) => Math.abs(s.fH - cand.fH) >= minBasinSepKhz)) {
      seeds.push(cand);
      if (seeds.length >= 3) break;
    }
  }
  if (seeds.length === 0) {
    seeds.push({ fH: (fHMin + fHMax) / 2, Q: Math.sqrt(qMin * qMax), rmse: Infinity });
  }

  // 2) Multi-basin 2D local refinement (6 shrinking rounds)
  let globalBestFH = seeds[0].fH;
  let globalBestQ = seeds[0].Q;
  let globalBestEval = evalCandidate(globalBestFH, globalBestQ);

  for (let bIdx = 0; bIdx < seeds.length; bIdx++) {
    let curFH = seeds[bIdx].fH;
    let curQ = seeds[bIdx].Q;
    let curEval = evalCandidate(curFH, curQ);
    let df = Math.max(1.0, fHStep);
    let dq = Math.max(0.25, curQ * 0.2);

    for (let round = 0; round < 6; round++) {
      let improved = true;
      let iter = 0;
      while (improved && iter < 4) {
        improved = false;
        iter++;
        for (const sf of [-1, 0, 1]) {
          for (const sq of [-1, 0, 1]) {
            if (sf === 0 && sq === 0) continue;
            const nf = Math.min(fHMax, Math.max(fHMin, curFH + sf * df));
            const nq = Math.min(qMax, Math.max(qMin, curQ + sq * dq));
            const ev = evalCandidate(nf, nq);
            if (ev.rmse < curEval.rmse - 1e-12) {
              curFH = nf;
              curQ = nq;
              curEval = ev;
              improved = true;
            }
          }
        }
      }
      df *= 0.45;
      dq *= 0.45;
    }

    if (curEval.rmse < globalBestEval.rmse) {
      globalBestFH = curFH;
      globalBestQ = curQ;
      globalBestEval = curEval;
    }
    onProgress?.(70 + Math.round(((bIdx + 1) / seeds.length) * 28));
  }

  const f_h_khz = Number(globalBestFH.toFixed(3));
  const q_factor = Number(globalBestQ.toFixed(3));
  const finalEval = evalCandidate(f_h_khz, q_factor);
  const opw_us = Number((500 / f_h_khz).toFixed(4));
  const bandwidth_khz = Number((f_h_khz / q_factor).toFixed(3));
  const zeta_equiv = Number((1 / (2 * q_factor)).toFixed(5));

  const ssRes = finalEval.rmse * finalEval.rmse * n;
  const rSquared = ssTot > 1e-12 ? Math.max(-10, 1 - ssRes / ssTot) : 1.0;
  const improvementFactor =
    finalEval.rmse > 1e-12 ? baselineRmse / finalEval.rmse : 1.0;

  const warnings: string[] = [];
  if (maxFreq < f_h_khz / 4) {
    warnings.push(
      `Identifiability warning: max sweep frequency (${maxFreq.toFixed(1)} kHz) is below f_H/4 (${(f_h_khz / 4).toFixed(1)} kHz); sub-harmonic ripples may be too weak to uniquely resolve f_H and Q.`
    );
  }
  if (f_h_khz <= fHMin + 0.5 || f_h_khz >= fHMax - 0.5) {
    warnings.push(
      `Fitted f_H (${f_h_khz} kHz) hit search boundary [${fHMin}, ${fHMax}] kHz; widen fHBounds_khz if unexpected.`
    );
  }
  if (q_factor <= qMin + 0.05 || q_factor >= qMax - 0.05) {
    warnings.push(
      `Fitted Q (${q_factor}) hit search boundary [${qMin}, ${qMax}]; widen qBounds if unexpected.`
    );
  }

  const fitPoints: FrequencyCalibrationPointFit[] = points.map((pt, i) => ({
    point: pt,
    predicted: finalEval.preds[i],
    rFactor: finalEval.rVals[i],
    residual: finalEval.preds[i] - pt.response
  }));

  const params: HoathFrequencyParams = {
    f_h_khz,
    q_factor,
    y0: Number(finalEval.y0.toFixed(5)),
    ...(mode === "coupled" ? { alpha: Number(finalEval.alpha.toFixed(4)) } : {}),
    opw_us,
    bandwidth_khz,
    zeta_equiv,
    mode,
    dampedFrequency
  };

  onProgress?.(100);

  return {
    params,
    rmse: finalEval.rmse,
    baselineRmse,
    rSquared,
    improvementFactor,
    points: fitPoints,
    warnings,
    provenance: {
      level: "literature",
      source: "Hoath, Proc. IS&T NIP31 / Digital Fabrication 2015, pp. 8–12 (analytical Helmholtz R(f)/R(N,f) fit)",
      date: "2026-12-29",
      applicability:
        "Assumes drive pulse width ≈ OPW = 1/(2*f_H) (zero phase offset φ=0) and linear single-mode Helmholtz cavity damping (Q > 0.5)"
    }
  };
}
