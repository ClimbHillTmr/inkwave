import { describe, expect, it } from "vitest";
import {
  BUILTIN_PRESETS,
  SYNTHETIC_SCOPE_CSV,
  alignScopeTrace,
  compileWaveform,
  exportAwgCsv,
  exportGenericCsv,
  exportSpicePwl,
  generatePythonScript,
  importGenericCsv,
  importSpicePwl,
  parseInkWaveJson5,
  parseOscilloscopeCsv,
  patchJson5Number
} from "../src/index.js";

describe("codecs and comment-preserving JSON5 patching", () => {
  it("round-trips SPICE PWL and generic CSV", () => {
    const doc = parseInkWaveJson5(BUILTIN_PRESETS[0].json5).doc!;
    const compiled = compileWaveform(doc);

    const spice = exportSpicePwl(compiled);
    expect(spice).toContain("PWL(");
    const reImportedSpice = compileWaveform(importSpicePwl(spice));
    expect(reImportedSpice.vMax).toBeCloseTo(compiled.vMax, 3);
    expect(reImportedSpice.duration_us).toBeCloseTo(compiled.duration_us, 3);

    const csv = exportGenericCsv(compiled);
    const reImportedCsv = compileWaveform(importGenericCsv(csv));
    expect(reImportedCsv.vMax).toBeCloseTo(compiled.vMax, 2);
  });

  it("parses SPICE PWL scientific notation (+ exponents), explicit +V signs, and multiline + continuations", () => {
    const spice = `
* Scientific notation & continuation test
Vdrv n1 0 PWL(0 0V, 5.0e-7 +2.4e+1V
+ 2.5e-6 +24V, 3.0e-6 0V)
`;
    const imported = importSpicePwl(spice, "SciNotation");
    const compiled = compileWaveform(imported);
    expect(compiled.vMax).toBeCloseTo(24, 3);
    expect(compiled.duration_us).toBeCloseTo(3.0, 3);
    expect(compiled.segments[0].dur_us).toBeCloseTo(0.5, 3);
    expect(compiled.segments[1].dur_us).toBeCloseTo(2.0, 3);
  });

  it("exports AWG CSV strictly normalized to [-1, 1]", () => {
    const doc = parseInkWaveJson5(BUILTIN_PRESETS[1].json5).doc!;
    const awg = exportAwgCsv(compileWaveform(doc));
    const rows = awg
      .split("\n")
      .filter((l) => l && !l.startsWith("#") && !l.startsWith("sample_index"));
    expect(rows.length).toBeGreaterThan(100);
    for (const r of rows) {
      const val = Number(r.split(",")[1]);
      expect(val).toBeGreaterThanOrEqual(-1);
      expect(val).toBeLessThanOrEqual(1);
    }
  });

  it("parses generic oscilloscope preamble CSV and estimates both dt_shift and dv_offset", () => {
    const doc = parseInkWaveJson5(BUILTIN_PRESETS[4].json5).doc!;
    const compiled = compileWaveform(doc);
    const trace = parseOscilloscopeCsv(SYNTHETIC_SCOPE_CSV);
    expect(trace.rawRows).toBeGreaterThan(30);
    const align = alignScopeTrace(compiled, trace);
    expect(align.rmse_v).toBeLessThan(2.5);

    // Inject a +2.5 V DC bias into the measured trace and verify automatic dv_offset recovery
    const biasedV = new Float64Array(trace.v.length);
    for (let i = 0; i < trace.v.length; i++) biasedV[i] = trace.v[i] + 2.5;
    const biasedTrace = { ...trace, v: biasedV };
    const alignBiased = alignScopeTrace(compiled, biasedTrace, { estimateDcOffset: true });
    expect(alignBiased.dv_offset_v).toBeCloseTo(align.dv_offset_v - 2.5, 1);
    expect(alignBiased.rmse_v).toBeCloseTo(align.rmse_v, 2);
  });

  it("generates standalone Python reproduction scripts for both Bogy-Talke 1D and Helmholtz LEM with outflow q(t)", () => {
    const btDoc = parseInkWaveJson5(BUILTIN_PRESETS[0].json5).doc!;
    const pyBt = generatePythonScript(btDoc, compileWaveform(btDoc));
    expect(pyBt).toContain("import numpy as np");
    expect(pyBt).toContain("matplotlib.pyplot");
    expect(pyBt).toContain("Bogy-Talke");
    expect(pyBt).toContain("drop_vol_pl");

    const lemDoc = parseInkWaveJson5(BUILTIN_PRESETS[4].json5).doc!;
    const pyLem = generatePythonScript(lemDoc, compileWaveform(lemDoc));
    expect(pyLem).toContain("Helmholtz LEM");
    expect(pyLem).toContain("f_res_khz");
    expect(pyLem).toContain("drop_vol_pl");
  });

  it("patches JSON5 segment numbers while preserving user comments", () => {
    const src = BUILTIN_PRESETS[0].json5;
    const patched = patchJson5Number(src, { kind: "segment", index: 1, field: "to_v", value: 28.5 });
    expect(patched).toContain("// Clean-room textbook unipolar trapezoid");
    const parsed = parseInkWaveJson5(patched);
    expect(parsed.ok).toBe(true);
    expect(parsed.doc!.pwl!.segments[1].to_v).toBeCloseTo(28.5, 4);
  });
});
