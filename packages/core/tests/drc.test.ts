import { describe, expect, it } from "vitest";
import {
  DEFAULT_OFF_CHANNEL_WARN_RATIO,
  compileWaveform,
  createDefaultCrosstalkModel,
  getHeadProfileById,
  getPresetDocument,
  parseInkWaveJson5,
  runDrc,
  runPhysicsSimulation,
  simulateBogyTalke1D
} from "../src/index.js";

describe("DRC linter", () => {
  it("flags slew violation, voltage over-max, and non-zero baseline return", () => {
    const parsed = parseInkWaveJson5(`{
      name: "Violating Wave",
      mode: "pwl",
      headProfileId: "generic-mems-thinfilm",
      pwl: {
        baseline_v: 0,
        segments: [
          { kind: "ramp", dur_us: 0.1, to_v: 45, phase: "draw" },
          { kind: "hold", dur_us: 1.0, to_v: 45, phase: "dwell" },
          { kind: "ramp", dur_us: 0.5, to_v: 3, phase: "release" }
        ]
      }
    }`);
    const compiled = compileWaveform(parsed.doc!);
    const profile = getHeadProfileById(parsed.doc!.headProfileId);
    const sim = simulateBogyTalke1D(compiled, profile.defaultPhysics.bogyTalke);
    const report = runDrc(compiled, profile, sim);

    const ids = report.issues.map((i) => i.id);
    expect(ids).toContain("voltage-over-max");
    expect(ids).toContain("slew-exceeded");
    expect(ids).toContain("baseline-unreturned");
    expect(report.errorCount).toBeGreaterThanOrEqual(3);
  });

  it("flags instantaneous high-voltage step segments as slew-exceeded", () => {
    const parsed = parseInkWaveJson5(`{
      name: "Instant Step",
      mode: "pwl",
      headProfileId: "generic-mems-thinfilm",
      pwl: {
        baseline_v: 0,
        segments: [
          { kind: "step", to_v: 25, phase: "draw" },
          { kind: "hold", dur_us: 2.0, to_v: 25, phase: "dwell" },
          { kind: "ramp", dur_us: 0.5, to_v: 0, phase: "release" }
        ]
      }
    }`);
    const compiled = compileWaveform(parsed.doc!);
    const profile = getHeadProfileById("generic-mems-thinfilm");
    const report = runDrc(compiled, profile);
    expect(report.issues.some((i) => i.id === "slew-exceeded")).toBe(true);
  });

  it("flags concurrent activeOn and inactive edges in shared-wall mode", () => {
    const parsed = parseInkWaveJson5(`{
      name: "Concurrent Edge",
      mode: "shared-wall",
      headProfileId: "generic-shear-sharedwall",
      sharedWall: {
        sclk_ns: 200,
        drive_v: 15,
        tracks: {
          activeOn:  "01100",
          inactive:  "00100",
          activeOff: "00100"
        }
      }
    }`);
    const compiled = compileWaveform(parsed.doc!);
    const profile = getHeadProfileById("generic-shear-sharedwall");
    const report = runDrc(compiled, profile);
    expect(report.issues.some((i) => i.id === "concurrent-edges")).toBe(true);
  });

  it("verifies off-channel meniscus agitation passes while overdriven vOff triggers off-channel-jetting-risk", () => {
    const safeDoc = getPresetDocument("shared-wall-meniscus-agitation")!;
    const safeCompiled = compileWaveform(safeDoc);
    const safeProfile = getHeadProfileById(safeDoc.headProfileId);
    const safeSim = runPhysicsSimulation(safeCompiled, safeDoc.physics);
    const safeReport = runDrc(safeCompiled, safeProfile, safeSim);

    expect(safeSim.offChannel).toBeDefined();
    expect(safeSim.offChannel!.p_peak_v_eq).toBeGreaterThan(0);
    expect(safeSim.offChannel!.jetting_margin_v_eq).toBeGreaterThan(0);
    expect(safeReport.issues.some((i) => i.id === "off-channel-jetting-risk")).toBe(false);

    // Now overdrive activeOff with a full resonant draw+release pulse so off-channel would eject!
    const badOffDoc = structuredClone(safeDoc);
    badOffDoc.sharedWall!.tracks.activeOff = "01.........0............";
    badOffDoc.sharedWall!.tracks.inactive  = "0............1.....0....";
    badOffDoc.sharedWall!.tracks.activeOn  = "01.........0............";
    const badCompiled = compileWaveform(badOffDoc);
    const badSim = runPhysicsSimulation(badCompiled, badOffDoc.physics);
    const badReport = runDrc(badCompiled, safeProfile, badSim);

    expect(badSim.offChannel!.p_peak_v_eq).toBeGreaterThanOrEqual(badSim.p_cap_v);
    expect(badSim.offChannel!.jetting_margin_v_eq).toBeLessThanOrEqual(0);
    const offIssue = badReport.issues.find((i) => i.id === "off-channel-jetting-risk");
    expect(offIssue?.severity).toBe("error");
  });

  it("computes slot-aware fMax_khz and scan speed ceiling at targetDpi", () => {
    const rjhDoc = getPresetDocument("shared-wall-mid-rjh-grayscale")!;
    const compiled = compileWaveform(rjhDoc, { grayscaleLevel: "GL1" });
    const profile = getHeadProfileById(rjhDoc.headProfileId);
    const sim = runPhysicsSimulation(compiled, rjhDoc.physics);

    const report360 = runDrc(compiled, profile, sim, { targetDpi: 360 });
    const report1440 = runDrc(compiled, profile, sim, { targetDpi: 1440 });

    // 60 samples * 0.22 us = 13.2 us * 3 phases = 39.6 us -> fMax ≈ 25.25 kHz
    expect(report360.metrics.slotCount).toBe(3);
    expect(report360.metrics.fMax_khz).toBeCloseTo(1000 / (13.2 * 3), 2);
    expect(report360.metrics.maxScanSpeed_mm_s).toBeCloseTo(
      report360.metrics.fMax_khz * 1000 * (25.4 / 360),
      2
    );
    expect(report1440.metrics.maxScanSpeed_mm_s).toBeCloseTo(
      report360.metrics.maxScanSpeed_mm_s / 4,
      2
    );
  });

  it("audits parameter provenance (missing vs assumption) and honors allowAssumptionProvenance", () => {
    const uniDoc = getPresetDocument("unipolar-resonance")!;
    const compiled = compileWaveform(uniDoc);
    const profile = getHeadProfileById(uniDoc.headProfileId);
    const sim = runPhysicsSimulation(compiled, uniDoc.physics);

    const strictReport = runDrc(compiled, profile, sim);
    expect(strictReport.metrics.provenanceSummary).toBeDefined();
    expect(strictReport.metrics.provenanceSummary!.missingCount).toBe(0);
    expect(strictReport.metrics.provenanceSummary!.assumptionCount).toBeGreaterThan(0);
    const warnIssue = strictReport.issues.find((i) => i.id === "provenance-assumption");
    expect(warnIssue?.severity).toBe("warn");

    const relaxedReport = runDrc(compiled, profile, sim, { allowAssumptionProvenance: true });
    const infoIssue = relaxedReport.issues.find((i) => i.id === "provenance-assumption");
    expect(infoIssue?.severity).toBe("info");

    // Custom profile without provenance triggers provenance-missing warning
    const bareProfile = { ...structuredClone(profile), provenance: undefined, provenanceDefault: undefined };
    const missingReport = runDrc(compiled, bareProfile, sim);
    expect(missingReport.metrics.provenanceSummary!.missingCount).toBeGreaterThan(0);
    expect(missingReport.issues.some((i) => i.id === "provenance-missing")).toBe(true);
  });

  it("runs Voit (2011) same-phase crosstalk DRC and exposes offChannelWarnRatio provenance", () => {
    const agitDoc = getPresetDocument("shared-wall-meniscus-agitation")!;
    const compiled = compileWaveform(agitDoc);
    const profile = getHeadProfileById(agitDoc.headProfileId);
    const sim = runPhysicsSimulation(compiled, agitDoc.physics);

    const report = runDrc(compiled, profile, sim);
    expect(report.metrics.offChannelWarnRatioUsed).toBe(DEFAULT_OFF_CHANNEL_WARN_RATIO);
    expect(report.metrics.offChannelWarnRatioProvenanceLevel).toBe("assumption");
    expect(report.metrics.crosstalkDoseDeviationPct).toBeCloseTo(6.0, 2);
    expect(report.metrics.crosstalkVelocityDeviationPct).toBeCloseTo(9.0, 2);

    const ctWarn = report.issues.find((i) => i.id === "same-phase-crosstalk-dose-deviation");
    expect(ctWarn?.severity).toBe("warn");
    expect(ctWarn?.params.isPlaceholderModel).toBe(1);

    // High measured coupling exceeds doseErrorPct (10%) -> error
    const highCt = createDefaultCrosstalkModel(3);
    highCt.provenance = {
      level: "measured",
      source: "Synthetic unit-test high-crosstalk override",
      date: "2026-12-29"
    };
    highCt.weights = [
      { deltaNozzle: -3, deltaCycle: 0, weightVel: -0.08, weightVol: -0.06, kind: "same-phase" },
      { deltaNozzle: 3, deltaCycle: 0, weightVel: -0.08, weightVol: -0.06, kind: "same-phase" }
    ];
    const errReport = runDrc(compiled, profile, sim, { crosstalkConfig: highCt });
    const ctErr = errReport.issues.find((i) => i.id === "same-phase-crosstalk-dose-deviation");
    expect(ctErr?.severity).toBe("error");
    expect(ctErr?.params.isPlaceholderModel).toBe(0);
  });
});
