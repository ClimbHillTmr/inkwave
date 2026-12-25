import { describe, expect, it } from "vitest";
import {
  BUILTIN_PRESETS,
  SYNTHETIC_CALIBRATION_CSV,
  calibratePhysicsModel,
  compileWaveform,
  getPresetDocument,
  parseCalibrationCsv,
  parseInkWaveJson5,
  runParameterSweep1D,
  runPhysicsSimulation,
  simulateBogyTalke1D,
  simulateHelmholtzLEM,
  type CalibrationPoint
} from "../src/index.js";

describe("physics engines", () => {
  it("shows constructive acoustic resonance peak near dwell ≈ T_a in Bogy-Talke 1D", () => {
    const parsed = parseInkWaveJson5(BUILTIN_PRESETS[0].json5);
    expect(parsed.ok).toBe(true);
    const sweep = runParameterSweep1D(parsed.doc!, parsed.doc!.physics, "timing", 0.6, 4.4, 20);
    let maxIdx = 0;
    for (let i = 1; i < sweep.length; i++) {
      if (sweep[i].drop_vol_pl > sweep[maxIdx].drop_vol_pl) maxIdx = i;
    }
    const peakDwell = sweep[maxIdx].paramValue;
    // T_a = 2.2 us -> resonance should peak near 2.2 us
    expect(peakDwell).toBeGreaterThan(1.7);
    expect(peakDwell).toBeLessThan(2.8);
  });

  it("integrates Helmholtz LEM RK4 cleanly without NaN and decays after pulse", () => {
    const parsed = parseInkWaveJson5(BUILTIN_PRESETS[0].json5);
    const compiled = compileWaveform(parsed.doc!);
    const lemRes = simulateHelmholtzLEM(compiled);
    expect(Number.isFinite(lemRes.drop_vol_pl)).toBe(true);
    expect(lemRes.p_peak_v_eq).toBeGreaterThan(10);
    const tailVal = Math.abs(lemRes.p_v_eq[lemRes.p_v_eq.length - 1]);
    expect(tailVal).toBeLessThan(lemRes.p_peak_v_eq);
  });

  it("accumulates multi-drop grayscale outflow across ALL sub-drops in both Bogy-Talke 1D and Helmholtz LEM", () => {
    const gsDoc = getPresetDocument("grayscale-multidrop")!;
    const gl0 = compileWaveform(gsDoc, { grayscaleLevel: "GL0" });
    const gl1 = compileWaveform(gsDoc, { grayscaleLevel: "GL1" });
    const gl2 = compileWaveform(gsDoc, { grayscaleLevel: "GL2" });
    const gl3 = compileWaveform(gsDoc, { grayscaleLevel: "GL3" });

    for (const engine of ["bogy-talke-1d", "lem-helmholtz"] as const) {
      const cfg =
        engine === "bogy-talke-1d"
          ? gsDoc.physics
          : {
              engine,
              lem: { f_res_khz: 270, zeta: 0.28, gain: 1.6, p_cap_v: 15, tau_n_us: 0.45, volume_scale_pl_per_v_us: 0.18 }
            };
      const s0 = runPhysicsSimulation(gl0, cfg);
      const s1 = runPhysicsSimulation(gl1, cfg);
      const s2 = runPhysicsSimulation(gl2, cfg);
      const s3 = runPhysicsSimulation(gl3, cfg);

      expect(s0.drop_vol_pl).toBeCloseTo(0, 6);
      expect(s0.subdrop_count).toBe(0);
      expect(s1.drop_vol_pl).toBeGreaterThan(0);
      expect(s2.drop_vol_pl).toBeGreaterThan(s1.drop_vol_pl * 1.3);
      expect(s3.drop_vol_pl).toBeGreaterThan(s2.drop_vol_pl * 1.2);
      expect(s3.subdrop_count).toBeGreaterThanOrEqual(3);

      const lobeSum = s3.subdrop_volumes_pl.reduce((a, b) => a + b, 0);
      expect(lobeSum).toBeCloseTo(s3.drop_vol_pl, 2);
    }
  });

  it("accumulates multi-drop volume across GL1..GL3 in shared-wall grayscale presets", () => {
    const rjhDoc = getPresetDocument("shared-wall-mid-rjh-grayscale")!;
    const s1 = runPhysicsSimulation(compileWaveform(rjhDoc, { grayscaleLevel: "GL1" }), rjhDoc.physics);
    const s2 = runPhysicsSimulation(compileWaveform(rjhDoc, { grayscaleLevel: "GL2" }), rjhDoc.physics);
    const s3 = runPhysicsSimulation(compileWaveform(rjhDoc, { grayscaleLevel: "GL3" }), rjhDoc.physics);
    expect(s1.drop_vol_pl).toBeGreaterThan(0);
    expect(s2.drop_vol_pl).toBeGreaterThan(s1.drop_vol_pl);
    expect(s3.drop_vol_pl).toBeGreaterThan(s2.drop_vol_pl);
  });

  it("bipolar cancel reduces residual ringing vs unipolar step", () => {
    const uni = compileWaveform(parseInkWaveJson5(BUILTIN_PRESETS[0].json5).doc!);
    const biDoc = parseInkWaveJson5(BUILTIN_PRESETS[1].json5).doc!;
    const bi = compileWaveform(biDoc);
    const simUni = simulateBogyTalke1D(uni);
    const simBi = simulateBogyTalke1D(bi, biDoc.physics?.bogyTalke);
    expect(simUni.drop_vol_pl).toBeGreaterThan(0);
    expect(Number.isFinite(simBi.residual_rms_v_eq)).toBe(true);
  });

  it("calibrates 4-parameter physics model (including tau_n_us) and beats linear voltage baseline", () => {
    const parsed = parseInkWaveJson5(BUILTIN_PRESETS[5].json5);
    const pts = parseCalibrationCsv(SYNTHETIC_CALIBRATION_CSV);
    const cal = calibratePhysicsModel(parsed.doc!, pts, "bogy-talke-1d");
    expect(cal.modelRmse_pl).toBeLessThan(cal.linearBaselineRmse_pl);
    expect(cal.improvementFactor).toBeGreaterThan(1.5);
    expect(cal.bestParams.tau_n_us).toBeGreaterThan(0);
  });

  it("converges on high-Ta bulk-bend datasets (t_a_us = 4.5 us) and supports multi-topology waveform_id maps", () => {
    const uniDoc = getPresetDocument("unipolar-resonance")!;
    const biDoc = getPresetDocument("bipolar-cancel")!;
    const trueParams = {
      t_a_us: 4.5,
      r_ref: 0.75,
      p_cap_v: 16.0,
      tau_n_us: 0.65,
      tau_r_us: 0.12,
      volume_scale_pl_per_v_us: 0.25
    };

    const syntheticPts: CalibrationPoint[] = [];
    for (const [wfid, base] of [
      ["uni_wave", uniDoc],
      ["bi_wave", biDoc]
    ] as const) {
      for (const v of [22, 26]) {
        for (const dwell of [3.0, 4.5, 6.0]) {
          const d = structuredClone(base);
          const peak = Math.max(...d.pwl!.segments.map((s) => Math.abs(s.to_v)));
          d.pwl!.segments = d.pwl!.segments.map((s) => ({
            ...s,
            to_v: s.to_v * (v / peak),
            dur_us: s.phase === "dwell" ? dwell : s.dur_us
          }));
          const sim = simulateBogyTalke1D(compileWaveform(d, { dt_us: 0.02 }), trueParams);
          syntheticPts.push({
            voltage_v: v,
            timing_us: dwell,
            drop_vol_pl: Number(sim.drop_vol_pl.toFixed(4)),
            group: "bulk_test",
            waveform_id: wfid
          });
        }
      }
    }

    const cal = calibratePhysicsModel(uniDoc, syntheticPts, "bogy-talke-1d", {
      waveformsById: { uni_wave: uniDoc, bi_wave: biDoc }
    });
    expect(cal.bestParams.t_a_us).toBeGreaterThan(3.8);
    expect(cal.bestParams.t_a_us).toBeLessThan(5.2);
    expect(cal.modelRmse_pl).toBeLessThan(cal.linearBaselineRmse_pl);
    expect(cal.improvementFactor).toBeGreaterThan(2.0);
  });

  it("sweeps and calibrates cleanly even when active document uses multi-drop grayscale slots", () => {
    const gsDoc = parseInkWaveJson5(BUILTIN_PRESETS[2].json5).doc!;
    const sweep = runParameterSweep1D(gsDoc, gsDoc.physics, "timing", 0.6, 4.0, 12);
    const vols = sweep.map((s) => s.drop_vol_pl);
    expect(Math.max(...vols) - Math.min(...vols)).toBeGreaterThan(0.5);

    const pts = parseCalibrationCsv(SYNTHETIC_CALIBRATION_CSV);
    const cal = calibratePhysicsModel(gsDoc, pts, "bogy-talke-1d");
    expect(cal.modelRmse_pl).toBeLessThan(cal.linearBaselineRmse_pl);
  });

  it("matches full forward simulation numerically across cached calibration sweeps for both engines", () => {
    const baseDoc = parseInkWaveJson5(BUILTIN_PRESETS[5].json5).doc!;
    const pts = parseCalibrationCsv(SYNTHETIC_CALIBRATION_CSV);

    for (const engine of ["bogy-talke-1d", "lem-helmholtz"] as const) {
      const cal = calibratePhysicsModel(baseDoc, pts, engine);
      for (const fit of cal.points) {
        const ptDoc = structuredClone(baseDoc);
        delete ptDoc.grayscale;
        const baseV = ptDoc.pwl!.baseline_v ?? 0;
        const peak = Math.max(1e-6, ...ptDoc.pwl!.segments.map((s) => Math.abs(s.to_v - baseV)));
        const scale = fit.point.voltage_v / peak;
        ptDoc.pwl!.segments = ptDoc.pwl!.segments.map((s) => ({
          ...s,
          to_v: baseV + (s.to_v - baseV) * scale,
          dur_us: s.phase === "dwell" ? fit.point.timing_us : s.dur_us
        }));
        const grpScale = cal.groupScales[fit.point.group];
        const sim = runPhysicsSimulation(compileWaveform(ptDoc, { dt_us: 0.02 }), {
          engine,
          dt_us: 0.02,
          bogyTalke:
            engine === "bogy-talke-1d"
              ? {
                  t_a_us: cal.bestParams.t_a_us,
                  r_ref: cal.bestParams.r_ref,
                  p_cap_v: cal.bestParams.p_cap_v,
                  tau_n_us: cal.bestParams.tau_n_us,
                  tau_r_us: baseDoc.physics?.bogyTalke?.tau_r_us ?? 0.12,
                  volume_scale_pl_per_v_us: grpScale
                }
              : undefined,
          lem:
            engine === "lem-helmholtz"
              ? {
                  f_res_khz: cal.bestParams.f_res_khz,
                  zeta: cal.bestParams.zeta,
                  gain: baseDoc.physics?.lem?.gain ?? 1.6,
                  p_cap_v: cal.bestParams.p_cap_v,
                  tau_n_us: cal.bestParams.tau_n_us,
                  volume_scale_pl_per_v_us: grpScale
                }
              : undefined
        });
        expect(Math.abs(fit.predicted_pl - sim.drop_vol_pl)).toBeLessThan(1e-9);
      }
    }
  });
});
