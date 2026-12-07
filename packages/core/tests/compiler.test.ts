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

  it("compiles shared-wall b1/b2/b0 into exact bipolar v_wall_on and zero v_wall_off", () => {
    const preset = BUILTIN_PRESETS.find((p) => p.id === "shared-wall-differential")!;
    const parsed = parseInkWaveJson5(preset.json5);
    expect(parsed.ok).toBe(true);
    const compiled = compileWaveform(parsed.doc!);
    expect(compiled.sharedWall).toBeDefined();
    const sw = compiled.sharedWall!;
    expect(sw.nSamples).toBe(24);
    expect(sw.vWallOn[1]).toBeCloseTo(18, 6); // b1=1, b2=0 -> +18V
    expect(sw.vWallOn[11]).toBeCloseTo(-18, 6); // b1=0, b2=1 -> -18V
    expect(sw.vWallOff.every((v) => v === 0)).toBe(true); // pure quiescent off-channel
    expect(sw.concurrentActInactIndices).toEqual([]);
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
