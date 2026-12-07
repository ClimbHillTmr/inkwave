import type { CompiledWaveform, ScopeAlignment, ScopeTrace } from "../types.js";

/**
 * Tolerant oscilloscope CSV parser supporting Tektronix, Keysight, Rigol preambles and SI units.
 */
export function parseOscilloscopeCsv(csvText: string, sourceName = "scope.csv"): ScopeTrace {
  const lines = csvText.split(/\r?\n/);
  let timeScaleToUs = 1; // default us
  let voltScaleToV = 1; // default V
  let detectedTimeUnit = "us";
  let detectedVoltageUnit = "V";

  const tVals: number[] = [];
  const vVals: number[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    // Inspect metadata/header hints
    const lower = line.toLowerCase();
    if (lower.includes("horizontal units") && lower.includes(",s")) {
      timeScaleToUs = 1e6;
      detectedTimeUnit = "s";
    } else if (lower.includes("(ns)") || lower.includes("t_ns")) {
      timeScaleToUs = 1e-3;
      detectedTimeUnit = "ns";
    } else if (lower.includes("(ms)") || lower.includes("t_ms")) {
      timeScaleToUs = 1e3;
      detectedTimeUnit = "ms";
    } else if (lower.includes("(s)") || lower === "time,ch1" || lower.startsWith("time,")) {
      // Heuristic updated below if values look like seconds (< 1e-3)
      if (lower.includes("(s)")) {
        timeScaleToUs = 1e6;
        detectedTimeUnit = "s";
      }
    }
    if (lower.includes("(mv)") || lower.includes("v_mv")) {
      voltScaleToV = 1e-3;
      detectedVoltageUnit = "mV";
    }

    // Check if row starts with two numeric columns
    const parts = line.split(",").map((p) => p.trim());
    if (parts.length < 2) continue;
    const tNum = Number(parts[0]);
    const vNum = Number(parts[1]);
    if (Number.isFinite(tNum) && Number.isFinite(vNum)) {
      tVals.push(tNum);
      vVals.push(vNum);
    }
  }

  if (tVals.length < 3) {
    throw new Error("Oscilloscope CSV must contain at least 3 numeric (time, voltage) rows");
  }

  // Auto-detect seconds if time span is tiny (< 1e-2) and unit wasn't explicitly ns/ms/us
  const spanRaw = Math.abs(tVals[tVals.length - 1] - tVals[0]);
  if (detectedTimeUnit === "us" && spanRaw > 0 && spanRaw < 1e-2) {
    timeScaleToUs = 1e6;
    detectedTimeUnit = "s (auto)";
  }

  const t0 = tVals[0];
  const tUs = new Float64Array(tVals.length);
  const vArr = new Float64Array(vVals.length);
  for (let i = 0; i < tVals.length; i++) {
    tUs[i] = (tVals[i] - t0) * timeScaleToUs;
    vArr[i] = vVals[i] * voltScaleToV;
  }

  return {
    sourceName,
    t_us: tUs,
    v: vArr,
    rawRows: tVals.length,
    detectedTimeUnit,
    detectedVoltageUnit
  };
}

function interpolateTraceAt(t_us: Float64Array, v: Float64Array, queryT: number): number | null {
  const n = t_us.length;
  if (n === 0 || queryT < t_us[0] || queryT > t_us[n - 1]) return null;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t_us[mid] <= queryT) lo = mid;
    else hi = mid;
  }
  const dt = t_us[hi] - t_us[lo];
  if (dt <= 1e-12) return v[lo];
  const a = (queryT - t_us[lo]) / dt;
  return v[lo] + (v[hi] - v[lo]) * a;
}

export function evaluateScopeAlignment(
  compiled: CompiledWaveform,
  trace: ScopeTrace,
  dt_shift_us: number,
  dv_offset_v: number
): ScopeAlignment {
  let sqErr = 0;
  let maxErr = 0;
  let count = 0;
  const step = Math.max(1, Math.floor(compiled.t_us.length / 400));
  for (let i = 0; i < compiled.t_us.length; i += step) {
    const tk = compiled.t_us[i];
    const meas = interpolateTraceAt(trace.t_us, trace.v, tk - dt_shift_us);
    if (meas === null) continue;
    const err = meas + dv_offset_v - compiled.v[i];
    const absE = Math.abs(err);
    if (absE > maxErr) maxErr = absE;
    sqErr += err * err;
    count++;
  }
  return {
    dt_shift_us,
    dv_offset_v,
    rmse_v: count > 0 ? Math.sqrt(sqErr / count) : Infinity,
    maxAbsError_v: maxErr,
    overlapCount: count
  };
}

export function alignScopeTrace(compiled: CompiledWaveform, trace: ScopeTrace): ScopeAlignment {
  const scopeSpan = trace.t_us[trace.t_us.length - 1] - trace.t_us[0];
  const minShift = -scopeSpan * 0.5;
  const maxShift = compiled.duration_us * 0.5;
  const steps = 60;
  let best = evaluateScopeAlignment(compiled, trace, 0, 0);

  for (let i = 0; i <= steps; i++) {
    const shift = minShift + ((maxShift - minShift) * i) / steps;
    const cand = evaluateScopeAlignment(compiled, trace, shift, 0);
    if (cand.overlapCount >= 10 && cand.rmse_v < best.rmse_v) {
      best = cand;
    }
  }
  // Fine search around best shift
  const fineRadius = (maxShift - minShift) / steps;
  for (let i = -10; i <= 10; i++) {
    const shift = best.dt_shift_us + (fineRadius * i) / 10;
    const cand = evaluateScopeAlignment(compiled, trace, shift, 0);
    if (cand.overlapCount >= 10 && cand.rmse_v < best.rmse_v) {
      best = cand;
    }
  }
  return best;
}
