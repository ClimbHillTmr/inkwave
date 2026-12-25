import { describe, expect, it } from "vitest";
import {
  BUILTIN_PRESETS,
  compileWaveform,
  computeRenderMaxTimeUs,
  getPresetDocument,
  parseInkWaveJson5,
  renderWaveformSvg,
  runPhysicsSimulation
} from "../src/index.js";

describe("zero-DOM SVG renderer", () => {
  it("renders valid SVG across all 10 built-in presets and 3 skins without DOM", () => {
    const skins = ["nature-light", "dark-slides", "mono-print"] as const;
    expect(BUILTIN_PRESETS.length).toBe(10);
    for (const preset of BUILTIN_PRESETS) {
      const parsed = parseInkWaveJson5(preset.json5);
      expect(parsed.ok, `${preset.id}: ${parsed.errors.join("; ")}`).toBe(true);
      const compiled = compileWaveform(parsed.doc!);
      const sim = runPhysicsSimulation(compiled, parsed.doc!.physics);
      for (const skin of skins) {
        const svg = renderWaveformSvg(compiled, sim, { skin, lang: "en" });
        expect(svg.startsWith("<svg ")).toBe(true);
        expect(svg.endsWith("</svg>")).toBe(true);
        expect(svg).toContain("Voltage (V)");
        expect(svg).toContain("Pressure (V-eq)");
        expect(svg).not.toContain("SIMULATION ONLY");
      }
    }
    const gsDoc = parseInkWaveJson5(BUILTIN_PRESETS[2].json5).doc!;
    const gsComp = compileWaveform(gsDoc);
    const gsSvg = renderWaveformSvg(gsComp, runPhysicsSimulation(gsComp, gsDoc.physics), {
      showGrayscaleOverlay: true
    });
    expect(gsSvg).toContain("Other GL");
  });

  it("extends acoustic x-axis tail beyond duration_us and shows RJH/LHJ tags on shared-wall SVGs", () => {
    const rjhDoc = getPresetDocument("shared-wall-mid-rjh-grayscale")!;
    const lhjDoc = getPresetDocument("shared-wall-mid-lhj-comparison")!;
    const rjhComp = compileWaveform(rjhDoc);
    const lhjComp = compileWaveform(lhjDoc);
    const rjhSim = runPhysicsSimulation(rjhComp, rjhDoc.physics);
    const lhjSim = runPhysicsSimulation(lhjComp, lhjDoc.physics);

    expect(computeRenderMaxTimeUs(rjhComp, rjhSim)).toBeGreaterThan(rjhComp.duration_us);
    expect(renderWaveformSvg(rjhComp, rjhSim)).toContain("Shared-wall (RJH)");
    expect(renderWaveformSvg(lhjComp, lhjSim)).toContain("Shared-wall (LHJ)");
  });
});
