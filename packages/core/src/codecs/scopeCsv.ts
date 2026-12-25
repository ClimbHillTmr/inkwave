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

    // Inspect metadata/header hints before checking numeric rows
    const lower = line.toLowerCase();
    const parts = line.split(",").map((p) => p.trim());
    const maybeT = parts.length >= 2 ? Number(parts[0]) : NaN;
    const maybeV = parts.length >= 2 ? Number(parts[1]) : NaN;
    const isNumericRow = parts.length >= 2 && Number.isFinite(maybeT) && Number.isFinite(maybeV);

    if (!isNumericRow) {
      if (lower.includes("horizontal units")) {
        const unitCol = (parts[1] ?? "").toLowerCase();
        if (unitCol === "s" || unitCol === "sec") {
          timeScaleToUs = 1e6;
          detectedTimeUnit = "s";
        } else if (unitCol === "ms") {
          timeScaleToUs = 1e3;
          detectedTimeUnit = "ms";
        } else if (unitCol === "ns") {
          timeScaleToUs = 1e-3;
          detectedTimeUnit = "ns";
        } else if (unitCol === "us" || unitCol === "µs") {
          timeScaleToUs = 1;
          detectedTimeUnit = "us";
        }
      } else {
        const col0 = (parts[0] ?? "").toLowerCase();
        const col1 = (parts[1] ?? "").toLowerCase();
        if (/\(ns\)|\bt_ns\b/.test(col0)) {
          timeScaleToUs = 1e-3;
          detectedTimeUnit = "ns";
        } else if (/\(ms\)|\bt_ms\b/.test(col0)) {
          timeScaleToUs = 1e3;
          detectedTimeUnit = "ms";
        } else if (/\(us\)|\(µs\)|\bt_us\b/.test(col0)) {
          timeScaleToUs = 1;
          detectedTimeUnit = "us";
        } else if (/\(s\)|\(sec\)|\bt_s\b/.test(col0)) {
          timeScaleToUs = 1e6;
          detectedTimeUnit = "s";
        }
        if (/\(mv\)|\bv_mv\b/.test(col1) || lower.includes("vertical units,mv")) {
          voltScaleToV = 1e-3;
          detectedVoltageUnit = "mV";
        }
      }
      continue;
    }

    tVals.push(maybeT);
    vVals.push(maybeV);
  }

  if (tVals.length < 3) {
    throw new Error("Oscilloscope CSV must contain at least 3 numeric (time, voltage) rows");
  }

  // Auto-detect seconds if time span is tiny (< 1e-2) and unit wasn't explicitly set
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

function estimateOptimalDvOffset(
  compiled: CompiledWaveform,
  trace: ScopeTrace,
  dt_shift_us: number
): number {
  let diffSum = 0;
  let count = 0;
  const step = Math.max(1, Math.floor(compiled.t_us.length / 400));
  for (let i = 0; i < compiled.t_us.length; i += step) {
    const tk = compiled.t_us[i];
    const meas = interpolateTraceAt(trace.t_us, trace.v, tk - dt_shift_us);
    if (meas === null) continue;
    diffSum += compiled.v[i] - meas;
    count++;
  }
  return count > 0 ? diffSum / count : 0;
}

export function alignScopeTrace(
  compiled: CompiledWaveform,
  trace: ScopeTrace,
  options?: { estimateDcOffset?: boolean }
): ScopeAlignment {
  const estimateDcOffset = options?.estimateDcOffset ?? true;
  const scopeSpan = trace.t_us[trace.t_us.length - 1] - trace.t_us[0];
  const minShift = -scopeSpan * 0.5;
  const maxShift = compiled.duration_us * 0.5;
  const steps = 60;

  const evalShift = (shift: number): ScopeAlignment => {
    const dv = estimateDcOffset ? estimateOptimalDvOffset(compiled, trace, shift) : 0;
    return evaluateScopeAlignment(compiled, trace, shift, dv);
  };

  let best = evalShift(0);

  for (let i = 0; i <= steps; i++) {
    const shift = minShift + ((maxShift - minShift) * i) / steps;
    const cand = evalShift(shift);
    if (cand.overlapCount >= 10 && cand.rmse_v < best.rmse_v) {
      best = cand;
    }
  }
  // Fine search around best shift
  const fineRadius = (maxShift - minShift) / steps;
  for (let i = -10; i <= 10; i++) {
    const shift = best.dt_shift_us + (fineRadius * i) / 10;
    const cand = evalShift(shift);
    if (cand.overlapCount >= 10 && cand.rmse_v < best.rmse_v) {
      best = cand;
    }
  }
  return {
    ...best,
    dt_shift_us: Number(best.dt_shift_us.toFixed(4)),
    dv_offset_v: Number(best.dv_offset_v.toFixed(4))
  };
}
