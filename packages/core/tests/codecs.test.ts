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

  it("parses generic oscilloscope preamble CSV and aligns it to design waveform", () => {
    const doc = parseInkWaveJson5(BUILTIN_PRESETS[4].json5).doc!;
    const compiled = compileWaveform(doc);
    const trace = parseOscilloscopeCsv(SYNTHETIC_SCOPE_CSV);
    expect(trace.rawRows).toBeGreaterThan(30);
    const align = alignScopeTrace(compiled, trace);
    expect(align.rmse_v).toBeLessThan(2.5);
  });

  it("generates standalone Python reproduction script", () => {
    const doc = parseInkWaveJson5(BUILTIN_PRESETS[0].json5).doc!;
    const py = generatePythonScript(doc, compileWaveform(doc));
    expect(py).toContain("import numpy as np");
    expect(py).toContain("matplotlib.pyplot");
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
