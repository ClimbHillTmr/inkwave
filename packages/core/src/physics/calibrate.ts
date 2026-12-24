import { compileWaveform } from "../compiler.js";
import type {
  CalibrationPoint,
  CalibrationPointFit,
  CalibrationResult,
  InkWaveDocument,
  PhysicsConfig
} from "../types.js";
import { runPhysicsSimulation } from "./index.js";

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
      waveform_id: idxWfid >= 0 ? cols[idxWfid] : undefined
    });
  }
  if (pts.length < 2) {
    throw new Error("Calibration CSV requires at least 2 valid numeric rows");
  }
  return pts;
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
    doc.sharedWall.drive_v = pt.voltage_v;
    doc.sharedWall.sclk_ns = pt.timing_us * 1000;
  }
  return doc;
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
  onProgress?: (pct: number) => void
): CalibrationResult {
  const dt_us = 0.02;
  const compiledPoints = points.map((pt) => compileWaveform(buildPointDoc(baseDoc, pt), { dt_us }));
  const groups = Array.from(new Set(points.map((p) => p.group)));

  const evalCandidate = (
    p1: number, // t_a_us or f_res_khz
    p2: number, // r_ref or zeta
    p3: number // p_cap_v
  ): { rmse: number; preds: number[]; scales: Record<string, number> } => {
    const rawImpulses = compiledPoints.map((c) => {
      const cfg: PhysicsConfig =
        engine === "bogy-talke-1d"
          ? {
              engine,
              dt_us,
              bogyTalke: {
                t_a_us: p1,
                r_ref: p2,
                p_cap_v: p3,
                tau_n_us: baseDoc.physics?.bogyTalke?.tau_n_us ?? 0.45,
                tau_r_us: baseDoc.physics?.bogyTalke?.tau_r_us ?? 0.12,
                volume_scale_pl_per_v_us: 1.0
              }
            }
          : {
              engine,
              dt_us,
              lem: {
                f_res_khz: p1,
                zeta: p2,
                gain: baseDoc.physics?.lem?.gain ?? 1.6,
                p_cap_v: p3,
                tau_n_us: baseDoc.physics?.lem?.tau_n_us ?? 0.45,
                volume_scale_pl_per_v_us: 1.0
              }
            };
      return runPhysicsSimulation(c, cfg).vol_impulse_v_us;
    });

    const scales: Record<string, number> = {};
    const preds = new Array<number>(points.length).fill(0);
    let sqErr = 0;

    for (const grp of groups) {
      const idxs = points.map((p, i) => (p.group === grp ? i : -1)).filter((i) => i >= 0);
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

  // Coarse grid search
  let bestP1 = engine === "bogy-talke-1d" ? 2.2 : 180;
  let bestP2 = engine === "bogy-talke-1d" ? 0.72 : 0.18;
  let bestP3 = 15;
  let bestEval = { rmse: Infinity, preds: [] as number[], scales: {} as Record<string, number> };

  const p1Grid =
    engine === "bogy-talke-1d" ? [1.6, 1.9, 2.2, 2.6, 3.0, 3.5] : [100, 140, 180, 220, 260];
  const p2Grid = engine === "bogy-talke-1d" ? [0.55, 0.68, 0.75, 0.85] : [0.1, 0.16, 0.22, 0.3];
  const p3Grid = [10, 13, 15, 17, 20];

  const totalCoarse = p1Grid.length * p2Grid.length * p3Grid.length;
  let stepCount = 0;

  for (const p1 of p1Grid) {
    for (const p2 of p2Grid) {
      for (const p3 of p3Grid) {
        const res = evalCandidate(p1, p2, p3);
        if (res.rmse < bestEval.rmse) {
          bestEval = res;
          bestP1 = p1;
          bestP2 = p2;
          bestP3 = p3;
        }
        stepCount++;
        if (onProgress && stepCount % 12 === 0) {
          onProgress(Math.round((stepCount / totalCoarse) * 70));
        }
      }
    }
  }

  // Local coordinate refinement
  let d1 = engine === "bogy-talke-1d" ? 0.15 : 15;
  let d2 = 0.04;
  let d3 = 1.0;
  for (let round = 0; round < 3; round++) {
    for (const s1 of [-1, 0, 1]) {
      for (const s2 of [-1, 0, 1]) {
        for (const s3 of [-1, 0, 1]) {
          const c1 = Math.max(0.2, bestP1 + s1 * d1);
          const c2 =
            engine === "bogy-talke-1d"
              ? Math.min(0.95, Math.max(0.1, bestP2 + s2 * d2))
              : Math.min(0.9, Math.max(0.02, bestP2 + s2 * d2));
          const c3 = Math.max(1, bestP3 + s3 * d3);
          const res = evalCandidate(c1, c2, c3);
          if (res.rmse < bestEval.rmse) {
            bestEval = res;
            bestP1 = c1;
            bestP2 = c2;
            bestP3 = c3;
          }
        }
      }
    }
    d1 *= 0.45;
    d2 *= 0.45;
    d3 *= 0.45;
    onProgress?.(75 + round * 8);
  }

  onProgress?.(100);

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

  const bestParams: Record<string, number> =
    engine === "bogy-talke-1d"
      ? { t_a_us: Number(bestP1.toFixed(3)), r_ref: Number(bestP2.toFixed(3)), p_cap_v: Number(bestP3.toFixed(2)) }
      : { f_res_khz: Number(bestP1.toFixed(2)), zeta: Number(bestP2.toFixed(3)), p_cap_v: Number(bestP3.toFixed(2)) };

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
