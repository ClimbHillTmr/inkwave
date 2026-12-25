import { compileWaveform } from "../compiler.js";
import type {
  CalibrationOptions,
  CalibrationPoint,
  CalibrationPointFit,
  CalibrationResult,
  CompiledWaveform,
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
