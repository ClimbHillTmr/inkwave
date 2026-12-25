import { describe, expect, it } from "vitest";
import {
  BUILTIN_PRESETS,
  DEFAULT_HEAD_PROFILES,
  compileWaveform,
  createRegistry,
  parseInkWaveJson5,
  runDrc,
  validatePluginPack,
  type InkWavePluginPack
} from "../src/index.js";

describe("zero-fork plugin pack registry", () => {
  it("preloads built-in profiles, presets, and demo calibration dataset", () => {
    const reg = createRegistry();
    expect(reg.getAllHeadProfiles().length).toBe(DEFAULT_HEAD_PROFILES.length);
    expect(reg.getAllPresets().length).toBe(BUILTIN_PRESETS.length);
    expect(reg.getAllCalibrationDatasets().length).toBeGreaterThanOrEqual(1);
    expect(reg.listPluginPacks()).toEqual([]);
  });

  it("registers, lists, applies DRC rules from, and cleanly unregisters an InkWavePluginPack", () => {
    const reg = createRegistry();
    const baseProfileCount = reg.getAllHeadProfiles().length;
    const basePresetCount = reg.getAllPresets().length;

    const pack: InkWavePluginPack = {
      id: "demo-lab-pack",
      name: "Demo Lab Extension Pack",
      version: "1.0.0",
      notice: "Synthetic local test pack",
      headProfiles: [
        {
          ...DEFAULT_HEAD_PROFILES[0],
          id: "demo-lab-custom-head",
          name: "Demo Lab Custom Head",
          vMax_v: 20
        }
      ],
      presets: [
        {
          id: "demo-lab-preset",
          title: "Demo Lab Pulse",
          titleZh: "实验室测试脉冲",
          summary: "Synthetic test preset",
          summaryZh: "合成测试预设",
          json5: BUILTIN_PRESETS[0].json5
        }
      ],
      calibrationDatasets: [
        {
          id: "demo-lab-csv",
          name: "Demo Lab Dataset",
          csv: "voltage_v,dwell_us,drop_vol_pl\n18,2.0,2.0\n22,2.0,3.2\n"
        }
      ],
      drcRules: [
        () => [
          {
            id: "pack-custom-info",
            severity: "info",
            messageKey: "pack.notice",
            params: { source: "demo-lab-pack" }
          }
        ]
      ]
    };

    expect(validatePluginPack(pack).ok).toBe(true);
    reg.registerPluginPack(pack);

    expect(reg.listPluginPacks().map((p) => p.id)).toEqual(["demo-lab-pack"]);
    expect(reg.getAllHeadProfiles().length).toBe(baseProfileCount + 1);
    expect(reg.getHeadProfile("demo-lab-custom-head").vMax_v).toBe(20);
    expect(reg.getAllPresets().length).toBe(basePresetCount + 1);
    expect(reg.calibrationDatasets.has("demo-lab-csv")).toBe(true);
    expect(reg.drcRules.length).toBe(1);

    const compiled = compileWaveform(parseInkWaveJson5(BUILTIN_PRESETS[0].json5).doc!);
    const report = runDrc(compiled, reg.getHeadProfile("demo-lab-custom-head"), undefined, {
      customRules: reg.drcRules
    });
    expect(report.issues.some((i) => i.id === "pack-custom-info")).toBe(true);
    expect(report.issues.some((i) => i.id === "voltage-over-max")).toBe(true);

    // Unregister restores baseline state cleanly
    expect(reg.unregisterPluginPack("demo-lab-pack")).toBe(true);
    expect(reg.listPluginPacks()).toEqual([]);
    expect(reg.getAllHeadProfiles().length).toBe(baseProfileCount);
    expect(reg.getAllPresets().length).toBe(basePresetCount);
    expect(reg.calibrationDatasets.has("demo-lab-csv")).toBe(false);
    expect(reg.drcRules.length).toBe(0);
  });

  it("rejects malformed plugin packs", () => {
    const check = validatePluginPack({ id: "", name: 123, presets: "invalid" });
    expect(check.ok).toBe(false);
    expect(check.errors.length).toBeGreaterThanOrEqual(2);
  });
});
