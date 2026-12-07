import { describe, expect, it } from "vitest";
import {
  compileWaveform,
  getHeadProfileById,
  parseInkWaveJson5,
  runDrc,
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
});
