import { compileWaveform } from "../compiler.js";
import type {
  GrayscaleVelocityConsistencyLevel,
  GrayscaleVelocityConsistencyResult,
  InkWaveDocument,
  PhysicsConfig,
  Sweep1DPoint,
  Sweep2DResult,
  Sweep2DSummary,
  SweepCellClassification,
  SweepTargetSpec
} from "../types.js";
import { DEFAULT_NCE_PARAMS } from "./nceViscothermal.js";
import { DEFAULT_SPICE_LADDER_PARAMS } from "./spiceLadder.js";
import { runPhysicsSimulation } from "./index.js";

export interface SweepRunOptions {
  target?: SweepTargetSpec;
  nozzleDiameter_um?: number;
}

function withOptionalNozzle(
  physics: PhysicsConfig | undefined,
  nozzleDiameter_um: number | undefined
): PhysicsConfig | undefined {
  if (nozzleDiameter_um === undefined) return physics;
  const base: PhysicsConfig = physics ? structuredClone(physics) : { engine: "bogy-talke-1d" };
  if (base.engine === "lem-helmholtz") {
    base.lem = {
      f_res_khz: base.lem?.f_res_khz ?? 180,
      zeta: base.lem?.zeta ?? 0.18,
      gain: base.lem?.gain ?? 1.6,
      p_cap_v: base.lem?.p_cap_v ?? 15,
      tau_n_us: base.lem?.tau_n_us ?? 0.45,
      volume_scale_pl_per_v_us: base.lem?.volume_scale_pl_per_v_us ?? 0.18,
      velocity_efficiency: base.lem?.velocity_efficiency,
      ...base.lem,
      nozzle_diameter_um: base.lem?.nozzle_diameter_um ?? nozzleDiameter_um
    };
  } else if (base.engine === "nce-viscothermal-1d") {
    base.nceViscothermal = {
      ...DEFAULT_NCE_PARAMS,
      ...base.nceViscothermal,
      nozzle_diameter_um: base.nceViscothermal?.nozzle_diameter_um ?? nozzleDiameter_um
    };
  } else if (base.engine === "spice-ladder") {
    base.spiceLadder = {
      ...DEFAULT_SPICE_LADDER_PARAMS,
      ...base.spiceLadder,
      nozzle_diameter_um: base.spiceLadder?.nozzle_diameter_um ?? nozzleDiameter_um
    };
  } else {
    base.bogyTalke = {
      t_a_us: base.bogyTalke?.t_a_us ?? 2.2,
      r_ref: base.bogyTalke?.r_ref ?? 0.72,
      p_cap_v: base.bogyTalke?.p_cap_v ?? 15,
      tau_n_us: base.bogyTalke?.tau_n_us ?? 0.45,
      tau_r_us: base.bogyTalke?.tau_r_us ?? 0.12,
      volume_scale_pl_per_v_us: base.bogyTalke?.volume_scale_pl_per_v_us ?? 0.18,
      velocity_efficiency: base.bogyTalke?.velocity_efficiency,
      ...base.bogyTalke,
      nozzle_diameter_um: base.bogyTalke?.nozzle_diameter_um ?? nozzleDiameter_um
    };
  }
  return base;
}

/**
 * Classifies a sweep operating point against dual volume & velocity targets,
 * explicitly flagging the Reinhold (2010) trap ("vol-pass-vel-fail") where drop
 * volume satisfies spec while drop velocity (or inter-subdrop velocity spread) fails.
 *
 * Literature basis:
 *   I. Reinhold et al., "Inkjet Printing of Phase-Change Materials With Xaar1001 Printheads",
 *   Proc. IS&T NIP26 / Digital Fabrication 2010, pp. 319–322 (2010).
 *   (Sub-drop volume scales linearly while velocity error reaches worst-case 1.5 m/s.)
 */
export function classifySweepCell(
  dropVolPl: number,
  dropVelMS: number,
  subdropVelSpreadMS: number,
  target: SweepTargetSpec
): SweepCellClassification {
  if (!Number.isFinite(dropVolPl) || dropVolPl <= 1e-6 || !Number.isFinite(dropVelMS) || dropVelMS <= 1e-6) {
    return "no-jet";
  }
  const volTol =
    target.volTol_pl !== undefined
      ? Math.max(0, target.volTol_pl)
      : Math.abs(target.targetVol_pl) * ((target.volTolPct ?? 10.0) / 100);
  // Default ±0.75 m/s = 1.5 m/s full span (Reinhold 2010 worst-case benchmark)
  const velTol = target.velTol_m_s !== undefined ? Math.max(0, target.velTol_m_s) : 0.75;
  const maxSpread = target.maxSubdropVelSpread_m_s ?? 1.5;

  const volOk = Math.abs(dropVolPl - target.targetVol_pl) <= volTol + 1e-9;
  const velOk =
    Math.abs(dropVelMS - target.targetVel_m_s) <= velTol + 1e-9 &&
    subdropVelSpreadMS <= maxSpread + 1e-9;

  if (volOk && velOk) return "both-pass";
  if (volOk && !velOk) return "vol-pass-vel-fail";
  if (!volOk && velOk) return "vol-fail-vel-pass";
  return "both-fail";
}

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
  steps = 25,
  options?: SweepRunOptions
): Sweep1DPoint[] {
  const n = Math.max(2, steps);
  const points: Sweep1DPoint[] = [];
  const effectivePhysics = withOptionalNozzle(physics, options?.nozzleDiameter_um);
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
    const compiled = compileWaveform(modified, { dt_us: effectivePhysics?.dt_us ?? 0.02 });
    const sim = runPhysicsSimulation(compiled, effectivePhysics);
    const classification = options?.target
      ? classifySweepCell(sim.drop_vol_pl, sim.drop_vel_m_s, sim.subdrop_vel_spread_m_s, options.target)
      : undefined;
    points.push({
      paramValue: val,
      drop_vol_pl: sim.drop_vol_pl,
      drop_vel_m_s: sim.drop_vel_m_s,
      subdrop_vel_spread_m_s: sim.subdrop_vel_spread_m_s,
      p_peak_v_eq: sim.p_peak_v_eq,
      residual_rms_v_eq: sim.residual_rms_v_eq,
      ...(classification ? { classification } : {})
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
  voltSteps: number,
  options?: SweepRunOptions
): Sweep2DResult {
  const nx = Math.max(2, timingSteps);
  const ny = Math.max(2, voltSteps);
  const effectivePhysics = withOptionalNozzle(physics, options?.nozzleDiameter_um);
  const target = options?.target;
  const xValues: number[] = [];
  const yValues: number[] = [];
  const dropVolGrid: number[][] = [];
  const dropVelGrid: number[][] = [];
  const subdropVelSpreadGrid: number[][] = [];
  const residualRmsGrid: number[][] = [];
  const classificationGrid: SweepCellClassification[][] | undefined = target ? [] : undefined;

  for (let ix = 0; ix < nx; ix++) {
    xValues.push(timingMin + ((timingMax - timingMin) * ix) / (nx - 1));
  }
  for (let iy = 0; iy < ny; iy++) {
    yValues.push(voltScaleMin + ((voltScaleMax - voltScaleMin) * iy) / (ny - 1));
  }

  let minVol = Infinity;
  let maxVol = -Infinity;
  let minVel = Infinity;
  let maxVel = -Infinity;

  let noJetCount = 0;
  let bothPassCount = 0;
  let volPassVelFailCount = 0;
  let volFailVelPassCount = 0;
  let bothFailCount = 0;
  let worstVelErrorAmongVolPass = 0;

  for (let iy = 0; iy < ny; iy++) {
    const rowVol: number[] = [];
    const rowVel: number[] = [];
    const rowSpread: number[] = [];
    const rowRms: number[] = [];
    const rowClass: SweepCellClassification[] | undefined = target ? [] : undefined;
    for (let ix = 0; ix < nx; ix++) {
      const modified = cloneWithParams(doc, yValues[iy], xValues[ix]);
      const compiled = compileWaveform(modified, { dt_us: effectivePhysics?.dt_us ?? 0.02 });
      const sim = runPhysicsSimulation(compiled, effectivePhysics);
      rowVol.push(sim.drop_vol_pl);
      rowVel.push(sim.drop_vel_m_s);
      rowSpread.push(sim.subdrop_vel_spread_m_s);
      rowRms.push(sim.residual_rms_v_eq);
      if (sim.drop_vol_pl < minVol) minVol = sim.drop_vol_pl;
      if (sim.drop_vol_pl > maxVol) maxVol = sim.drop_vol_pl;
      if (sim.drop_vel_m_s < minVel) minVel = sim.drop_vel_m_s;
      if (sim.drop_vel_m_s > maxVel) maxVel = sim.drop_vel_m_s;

      if (target && rowClass) {
        const cls = classifySweepCell(
          sim.drop_vol_pl,
          sim.drop_vel_m_s,
          sim.subdrop_vel_spread_m_s,
          target
        );
        rowClass.push(cls);
        if (cls === "no-jet") noJetCount++;
        else if (cls === "both-pass") {
          bothPassCount++;
          const velErr = Math.abs(sim.drop_vel_m_s - target.targetVel_m_s);
          if (velErr > worstVelErrorAmongVolPass) worstVelErrorAmongVolPass = velErr;
        } else if (cls === "vol-pass-vel-fail") {
          volPassVelFailCount++;
          const velErr = Math.abs(sim.drop_vel_m_s - target.targetVel_m_s);
          if (velErr > worstVelErrorAmongVolPass) worstVelErrorAmongVolPass = velErr;
        } else if (cls === "vol-fail-vel-pass") {
          volFailVelPassCount++;
        } else {
          bothFailCount++;
        }
      }
    }
    dropVolGrid.push(rowVol);
    dropVelGrid.push(rowVel);
    subdropVelSpreadGrid.push(rowSpread);
    residualRmsGrid.push(rowRms);
    if (classificationGrid && rowClass) classificationGrid.push(rowClass);
  }

  let summary: Sweep2DSummary | undefined;
  if (target) {
    const totalCount = nx * ny;
    const totalVolPass = bothPassCount + volPassVelFailCount;
    summary = {
      totalCount,
      noJetCount,
      bothPassCount,
      volPassVelFailCount,
      volFailVelPassCount,
      bothFailCount,
      falsePassRateAmongVolPass: totalVolPass > 0 ? volPassVelFailCount / totalVolPass : 0,
      worstVelErrorAmongVolPass_m_s: worstVelErrorAmongVolPass
    };
  }

  return {
    xLabel: doc.mode === "shared-wall" ? "SClk (ns)" : "Dwell (µs)",
    yLabel: "Voltage Scale (×)",
    xValues,
    yValues,
    dropVolGrid,
    dropVelGrid,
    subdropVelSpreadGrid,
    residualRmsGrid,
    minVol_pl: Number.isFinite(minVol) ? minVol : 0,
    maxVol_pl: Number.isFinite(maxVol) ? maxVol : 1,
    minVel_m_s: Number.isFinite(minVel) ? minVel : 0,
    maxVel_m_s: Number.isFinite(maxVel) ? maxVel : 0,
    ...(target ? { targetSpec: target, classificationGrid, summary } : {})
  };
}

/**
 * Evaluates velocity consistency across all non-tickle grayscale levels of a document
 * (Reinhold et al., IS&T NIP26 2010, pp. 319–322: flags multi-drop velocity spread > 1.5 m/s).
 */
export function evaluateGrayscaleVelocityConsistency(
  doc: InkWaveDocument,
  physics?: PhysicsConfig,
  maxAllowedSpread_m_s = 1.5
): GrayscaleVelocityConsistencyResult {
  const effectivePhysics = physics ?? doc.physics;
  const levels: GrayscaleVelocityConsistencyLevel[] = [];
  const warnings: string[] = [];

  const targetLevels =
    doc.grayscale && doc.grayscale.levels.length > 0
      ? doc.grayscale.levels.filter((l) => !l.isTickle)
      : [{ level: "default", activeSlots: [] as string[] }];

  for (const lvl of targetLevels) {
    const compiled = compileWaveform(doc, {
      dt_us: effectivePhysics?.dt_us ?? 0.01,
      ...(doc.grayscale ? { grayscaleLevel: lvl.level } : {})
    });
    const sim = runPhysicsSimulation(compiled, effectivePhysics);
    if (sim.drop_vol_pl <= 1e-6 && lvl.isTickle) continue;
    levels.push({
      level: lvl.level,
      drop_vol_pl: sim.drop_vol_pl,
      drop_vel_m_s: sim.drop_vel_m_s,
      subdrop_count: sim.subdrop_count,
      subdrop_velocities_m_s: sim.subdrop_velocities_m_s,
      subdrop_vel_spread_m_s: sim.subdrop_vel_spread_m_s
    });
  }

  const jettingLevels = levels.filter((l) => l.drop_vol_pl > 1e-6 && l.drop_vel_m_s > 1e-6);
  let globalMinVel = Infinity;
  let globalMaxVel = -Infinity;
  let maxInternalSpread = 0;

  for (const l of jettingLevels) {
    if (l.drop_vel_m_s < globalMinVel) globalMinVel = l.drop_vel_m_s;
    if (l.drop_vel_m_s > globalMaxVel) globalMaxVel = l.drop_vel_m_s;
    if (l.subdrop_vel_spread_m_s > maxInternalSpread) {
      maxInternalSpread = l.subdrop_vel_spread_m_s;
    }
  }

  const levelSpread =
    jettingLevels.length >= 2 ? Math.max(0, globalMaxVel - globalMinVel) : 0;
  const globalVelSpread = Math.max(levelSpread, maxInternalSpread);
  const passes = globalVelSpread <= maxAllowedSpread_m_s + 1e-9;

  if (!passes) {
    warnings.push(
      `Grayscale velocity spread (${globalVelSpread.toFixed(2)} m/s) exceeds ${maxAllowedSpread_m_s.toFixed(2)} m/s limit (Reinhold et al., NIP26 2010 worst-case benchmark); dot placement drift expected across gray levels even if drop volumes scale linearly.`
    );
  }

  return {
    levels,
    globalMinVel_m_s: Number.isFinite(globalMinVel) ? globalMinVel : 0,
    globalMaxVel_m_s: Number.isFinite(globalMaxVel) ? globalMaxVel : 0,
    globalVelSpread_m_s: globalVelSpread,
    maxAllowedSpread_m_s,
    passesVelocityConsistency: passes,
    warnings
  };
}
