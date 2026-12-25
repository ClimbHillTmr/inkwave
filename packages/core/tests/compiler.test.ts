import { describe, expect, it } from "vitest";
import { BUILTIN_PRESETS, compileWaveform, getPresetDocument, parseInkWaveJson5 } from "../src/index.js";

describe("compiler", () => {
  it("computes reciprocal duration from slew_v_per_us and vice versa", () => {
    const parsed = parseInkWaveJson5(`{
      name: "Slew Test",
      mode: "pwl",
      pwl: {
        baseline_v: 0,
        segments: [
          { kind: "ramp", slew_v_per_us: 40, to_v: 20, phase: "draw" },
          { kind: "hold", dur_us: 2.0, to_v: 20, phase: "dwell" },
          { kind: "ramp", dur_us: 0.5, to_v: 0, phase: "release" }
        ]
      }
    }`);
    expect(parsed.ok).toBe(true);
    const compiled = compileWaveform(parsed.doc!);
    expect(compiled.segments[0].dur_us).toBeCloseTo(0.5, 6);
    expect(compiled.segments[2].slew_v_per_us).toBeCloseTo(-40, 6);
    expect(compiled.duration_us).toBeCloseTo(3.0, 6);
  });

  it("assigns realistic high slew rate to instantaneous step segments instead of 0", () => {
    const parsed = parseInkWaveJson5(`{
      name: "Step Slew Test",
      mode: "pwl",
      pwl: {
        baseline_v: 0,
        segments: [
          { kind: "step", to_v: 24, phase: "draw" },
          { kind: "hold", dur_us: 1.5, to_v: 24, phase: "dwell" },
          { kind: "ramp", dur_us: 0.5, to_v: 0, phase: "release" }
        ]
      }
    }`);
    expect(parsed.ok).toBe(true);
    const compiled = compileWaveform(parsed.doc!);
    expect(compiled.segments[0].slew_v_per_us).toBeGreaterThan(1000);
    expect(compiled.peakSlew_v_per_us).toBeGreaterThan(1000);
  });

  it("compiles shared-wall b1/b2/b0 into exact bipolar v_wall_on and zero v_wall_off", () => {
    const preset = BUILTIN_PRESETS.find((p) => p.id === "shared-wall-differential")!;
    const parsed = parseInkWaveJson5(preset.json5);
    expect(parsed.ok).toBe(true);
    const compiled = compileWaveform(parsed.doc!);
    expect(compiled.sharedWall).toBeDefined();
    const sw = compiled.sharedWall!;
    expect(sw.nSamples).toBe(24);
    expect(sw.alignment).toBe("right-aligned");
    expect(sw.vWallOn[1]).toBeCloseTo(18, 6); // b1=1, b2=0 -> +18V
    expect(sw.vWallOn[11]).toBeCloseTo(-18, 6); // b1=0, b2=1 -> -18V
    expect(sw.vWallOff.every((v) => v === 0)).toBe(true); // pure quiescent off-channel
    expect(sw.concurrentActInactIndices).toEqual([]);
  });

  it("rejects mismatched shared-wall track lengths in parser and compiler", () => {
    const badJson5 = `{
      name: "Mismatched Tracks",
      mode: "shared-wall",
      sharedWall: {
        sclk_ns: 200,
        drive_v: 16,
        tracks: {
          activeOn:  "01100",
          inactive:  "0000000",
          activeOff: "00000"
        }
      }
    }`;
    const parsed = parseInkWaveJson5(badJson5);
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.some((e) => e.includes("length mismatch"))).toBe(true);

    expect(() =>
      compileWaveform({
        name: "Mismatched Direct",
        mode: "shared-wall",
        sharedWall: {
          sclk_ns: 200,
          drive_v: 16,
          tracks: { activeOn: "01100", inactive: "0000000", activeOff: "00000" }
        }
      })
    ).toThrow(/length mismatch/i);
  });

  it("wires left-aligned (LHJ) vs right-aligned (RJH) padding in shared-wall grayscale", () => {
    const rjhDoc = getPresetDocument("shared-wall-mid-rjh-grayscale")!;
    const lhjDoc = getPresetDocument("shared-wall-mid-lhj-comparison")!;

    const rjhGl1 = compileWaveform(rjhDoc, { grayscaleLevel: "GL1" });
    const lhjGl1 = compileWaveform(lhjDoc, { grayscaleLevel: "GL1" });

    expect(rjhGl1.sharedWall!.alignment).toBe("right-aligned");
    expect(lhjGl1.sharedWall!.alignment).toBe("left-aligned");
    // Both pad to the 3-slot (60-sample) full grayscale frame
    expect(rjhGl1.sharedWall!.nSamples).toBe(60);
    expect(lhjGl1.sharedWall!.nSamples).toBe(60);
    // RJH pads leading zeros (fires late); LHJ pads trailing zeros (fires early)
    expect(rjhGl1.sharedWall!.startMarginSamples).toBeGreaterThanOrEqual(40);
    expect(rjhGl1.sharedWall!.endMarginSamples).toBeLessThan(10);
    expect(lhjGl1.sharedWall!.startMarginSamples).toBeLessThan(5);
    expect(lhjGl1.sharedWall!.endMarginSamples).toBeGreaterThanOrEqual(40);
  });

  it("selects grayscale level and generates overlay traces", () => {
    const preset = BUILTIN_PRESETS.find((p) => p.id === "grayscale-multidrop")!;
    const parsed = parseInkWaveJson5(preset.json5);
    expect(parsed.ok).toBe(true);
    const gl0 = compileWaveform(parsed.doc!, { grayscaleLevel: "GL0" });
    const gl3 = compileWaveform(parsed.doc!, { grayscaleLevel: "GL3" });
    expect(gl0.vMax).toBeCloseTo(6, 5);
    expect(gl3.vMax).toBeCloseTo(23, 5);
    expect(gl3.grayscaleTraces?.length).toBe(4);
    expect(getPresetDocument("unipolar-resonance")?.name).toBe("Unipolar Resonance Trapezoid");
    expect(getPresetDocument("nonexistent-id")).toBeNull();
  });
});
