import { compileWaveform } from "../compiler.js";
import type {
  InkWaveDocument,
  PhysicsConfig,
  Sweep1DPoint,
  Sweep2DResult
} from "../types.js";
import { runPhysicsSimulation } from "./index.js";

function cloneWithParams(
  doc: InkWaveDocument,
  voltageScale: number,
  timingValue: number
): InkWaveDocument {
  const next: InkWaveDocument = structuredClone(doc);
  if (next.mode === "pwl" && next.pwl) {
    const base = next.pwl.baseline_v ?? 0;
    const mapSegs = (segs: typeof next.pwl.segments) =>
      segs.map((seg) => {
        const copy = { ...seg, to_v: base + (seg.to_v - base) * voltageScale };
        if (copy.phase === "dwell" && typeof copy.dur_us === "number") {
          copy.dur_us = timingValue;
        }
        return copy;
      });
    next.pwl.segments = mapSegs(next.pwl.segments);
    if (next.grayscale?.slots) {
      next.grayscale.slots = next.grayscale.slots.map((slot) => ({
        ...slot,
        segments: slot.segments ? mapSegs(slot.segments) : slot.segments
      }));
    }
  } else if (next.mode === "shared-wall" && next.sharedWall) {
    next.sharedWall.drive_v = next.sharedWall.drive_v * voltageScale;
    next.sharedWall.sclk_ns = timingValue;
  }
  return next;
}

export function runParameterSweep1D(
  doc: InkWaveDocument,
  physics: PhysicsConfig | undefined,
  axis: "timing" | "voltage",
  minVal: number,
  maxVal: number,
  steps = 25
): Sweep1DPoint[] {
  const n = Math.max(2, steps);
  const points: Sweep1DPoint[] = [];
  const defaultTiming =
    doc.mode === "shared-wall"
      ? doc.sharedWall?.sclk_ns ?? 200
      : doc.pwl?.segments.find((s) => s.phase === "dwell")?.dur_us ?? 2.2;

  for (let i = 0; i < n; i++) {
    const val = minVal + ((maxVal - minVal) * i) / (n - 1);
    const modified =
      axis === "timing"
        ? cloneWithParams(doc, 1.0, val)
        : cloneWithParams(doc, val, defaultTiming);
    const compiled = compileWaveform(modified, { dt_us: physics?.dt_us ?? 0.02 });
    const sim = runPhysicsSimulation(compiled, physics);
    points.push({
      paramValue: val,
      drop_vol_pl: sim.drop_vol_pl,
      p_peak_v_eq: sim.p_peak_v_eq,
      residual_rms_v_eq: sim.residual_rms_v_eq
    });
  }
  return points;
}

export function runParameterSweep2D(
  doc: InkWaveDocument,
  physics: PhysicsConfig | undefined,
  timingMin: number,
  timingMax: number,
  timingSteps: number,
  voltScaleMin: number,
  voltScaleMax: number,
  voltSteps: number
): Sweep2DResult {
  const nx = Math.max(2, timingSteps);
  const ny = Math.max(2, voltSteps);
  const xValues: number[] = [];
  const yValues: number[] = [];
  const dropVolGrid: number[][] = [];
  const residualRmsGrid: number[][] = [];

  for (let ix = 0; ix < nx; ix++) {
    xValues.push(timingMin + ((timingMax - timingMin) * ix) / (nx - 1));
  }
  for (let iy = 0; iy < ny; iy++) {
    yValues.push(voltScaleMin + ((voltScaleMax - voltScaleMin) * iy) / (ny - 1));
  }

  let minVol = Infinity;
  let maxVol = -Infinity;

  for (let iy = 0; iy < ny; iy++) {
    const rowVol: number[] = [];
    const rowRms: number[] = [];
    for (let ix = 0; ix < nx; ix++) {
      const modified = cloneWithParams(doc, yValues[iy], xValues[ix]);
      const compiled = compileWaveform(modified, { dt_us: physics?.dt_us ?? 0.02 });
      const sim = runPhysicsSimulation(compiled, physics);
      rowVol.push(sim.drop_vol_pl);
      rowRms.push(sim.residual_rms_v_eq);
      if (sim.drop_vol_pl < minVol) minVol = sim.drop_vol_pl;
      if (sim.drop_vol_pl > maxVol) maxVol = sim.drop_vol_pl;
    }
    dropVolGrid.push(rowVol);
    residualRmsGrid.push(rowRms);
  }

  return {
    xLabel: doc.mode === "shared-wall" ? "SClk (ns)" : "Dwell (µs)",
    yLabel: "Voltage Scale (×)",
    xValues,
    yValues,
    dropVolGrid,
    residualRmsGrid,
    minVol_pl: Number.isFinite(minVol) ? minVol : 0,
    maxVol_pl: Number.isFinite(maxVol) ? maxVol : 1
  };
}
