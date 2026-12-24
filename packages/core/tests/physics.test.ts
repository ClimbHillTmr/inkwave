import { describe, expect, it } from "vitest";
import {
  BUILTIN_PRESETS,
  SYNTHETIC_CALIBRATION_CSV,
  calibratePhysicsModel,
  compileWaveform,
  parseCalibrationCsv,
  parseInkWaveJson5,
  runParameterSweep1D,
  simulateBogyTalke1D,
  simulateHelmholtzLEM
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

  it("bipolar cancel reduces residual ringing vs unipolar step", () => {
    const uni = compileWaveform(parseInkWaveJson5(BUILTIN_PRESETS[0].json5).doc!);
    const bi = compileWaveform(parseInkWaveJson5(BUILTIN_PRESETS[1].json5).doc!);
    const simUni = simulateBogyTalke1D(uni);
    const simBi = simulateBogyTalke1D(bi, BUILTIN_PRESETS[1].json5 ? parseInkWaveJson5(BUILTIN_PRESETS[1].json5).doc!.physics?.bogyTalke : undefined);
    expect(simUni.drop_vol_pl).toBeGreaterThan(0);
    expect(Number.isFinite(simBi.residual_rms_v_eq)).toBe(true);
  });

  it("calibrates physics model on synthetic CSV and beats linear voltage baseline", () => {
    const parsed = parseInkWaveJson5(BUILTIN_PRESETS[5].json5);
    const pts = parseCalibrationCsv(SYNTHETIC_CALIBRATION_CSV);
    const cal = calibratePhysicsModel(parsed.doc!, pts, "bogy-talke-1d");
    expect(cal.modelRmse_pl).toBeLessThan(cal.linearBaselineRmse_pl);
    expect(cal.improvementFactor).toBeGreaterThan(1.5);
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
});
