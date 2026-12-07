import { describe, expect, it } from "vitest";
import {
  BUILTIN_PRESETS,
  compileWaveform,
  parseInkWaveJson5,
  renderWaveformSvg,
  runPhysicsSimulation
} from "../src/index.js";

describe("zero-DOM SVG renderer", () => {
  it("renders valid SVG across all 6 presets and 3 skins without DOM", () => {
    const skins = ["nature-light", "dark-slides", "mono-print"] as const;
    for (const preset of BUILTIN_PRESETS) {
      const parsed = parseInkWaveJson5(preset.json5);
      expect(parsed.ok).toBe(true);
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
});
