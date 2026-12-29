import { describe, expect, it } from "vitest";
import {
  BUILTIN_PRESETS,
  DEFAULT_HEAD_PROFILES,
  DEFAULT_OFF_CHANNEL_WARN_RATIO,
  DEFAULT_OFF_CHANNEL_WARN_RATIO_PROVENANCE,
  PROVENANCE_LEVEL_META,
  compileWaveform,
  createRegistry,
  getHeadProfileById,
  parseInkWaveJson5,
  runDrc,
  validatePluginPack,
  type InkWavePluginPack,
  type ParameterProvenance
} from "../src/index.js";

const MEASURED_PROV: ParameterProvenance = {
  level: "measured",
  source: "Synthetic local test fixture calibration run #42",
  date: "2026-12-29"
};

describe("zero-fork plugin pack registry", () => {
  it("preloads 5 clean built-in profiles with full provenance, aliases removed fine profile, and loads presets", () => {
    const reg = createRegistry();
    expect(DEFAULT_HEAD_PROFILES.length).toBe(5);
    expect(DEFAULT_HEAD_PROFILES.some((p) => p.id === "generic-shared-wall-fine")).toBe(false);
    expect(reg.getAllHeadProfiles().length).toBe(DEFAULT_HEAD_PROFILES.length);
    expect(reg.getAllPresets().length).toBe(BUILTIN_PRESETS.length);
    expect(reg.getAllCalibrationDatasets().length).toBeGreaterThanOrEqual(1);
    expect(reg.getCalibrationDatasets("time-domain").length).toBe(1);
    expect(reg.getCalibrationDatasets("frequency-response").length).toBe(0);
    expect(reg.listPluginPacks()).toEqual([]);

    // Silent alias for removed generic-shared-wall-fine -> generic-shear-sharedwall
    expect(getHeadProfileById("generic-shared-wall-fine").id).toBe("generic-shear-sharedwall");
    expect(reg.getHeadProfile("generic-shared-wall-fine").id).toBe("generic-shear-sharedwall");

    // GS6-scale mid profile carries public 6 pL class and scaled nozzle diameter
    const gs6 = reg.getHeadProfile("generic-shared-wall-mid");
    expect(gs6.nominalDropClass_pl).toBe(6.0);
    expect(gs6.nozzleDiameter_um).toBeCloseTo(27.8, 1);
    expect(gs6.provenance?.nozzleDiameter_um?.level).toBe("assumption");
    expect(gs6.provenance?.offChannelWarnRatio?.level).toBe("assumption");
    expect(DEFAULT_OFF_CHANNEL_WARN_RATIO).toBe(0.85);
    expect(DEFAULT_OFF_CHANNEL_WARN_RATIO_PROVENANCE.level).toBe("assumption");
    expect(PROVENANCE_LEVEL_META.assumption.requiresVerification).toBe(true);

    // Every built-in preset references an existing built-in profile
    const builtInIds = new Set(DEFAULT_HEAD_PROFILES.map((p) => p.id));
    for (const preset of BUILTIN_PRESETS) {
      const parsed = parseInkWaveJson5(preset.json5);
      expect(parsed.ok).toBe(true);
      expect(builtInIds.has(parsed.doc!.headProfileId!)).toBe(true);
    }
  });

  it("registers, lists, applies DRC rules from, and cleanly unregisters a v1 InkWavePluginPack", () => {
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

  it("supports all 5 v2.0 override channels (profile, crosstalk, latency, freq prior, fluidics) and deterministic multi-pack rollback", () => {
    const reg = createRegistry();
    const origTa = reg.getHeadProfile("generic-shared-wall-mid").defaultPhysics.bogyTalke!.t_a_us;

    const packA: InkWavePluginPack = {
      schemaVersion: "2.0",
      id: "pack-a",
      name: "Lab Baseline Overrides",
      headProfileOverrides: [
        {
          targetProfileId: "generic-shared-wall-mid",
          constraints: { offChannelWarnRatio: 0.78, nozzleDiameter_um: 26.5 },
          defaultPhysics: { bogyTalke: { t_a_us: 2.35, r_ref: 0.76 } },
          provenance: {
            offChannelWarnRatio: MEASURED_PROV,
            "defaultPhysics.bogyTalke.t_a_us": MEASURED_PROV
          }
        }
      ],
      crosstalkOverrides: [
        {
          id: "xt-global",
          weights: [{ deltaNozzle: 3, deltaCycle: 0, weightVel: -0.04, weightVol: -0.025 }],
          doseWarnPct: 4.5,
          provenance: MEASURED_PROV
        },
        {
          id: "xt-gs6",
          headProfileId: "generic-shared-wall-mid",
          phaseCount: 3,
          weights: [
            { deltaNozzle: 3, deltaCycle: 0, weightVel: -0.032, weightVol: -0.02, kind: "same-phase" },
            { deltaNozzle: -3, deltaCycle: 0, weightVel: -0.032, weightVol: -0.02, kind: "same-phase" }
          ],
          provenance: MEASURED_PROV
        }
      ],
      meniscusLatencyOverrides: [
        {
          id: "lat-gs6",
          headProfileId: "generic-shared-wall-mid",
          coefficients: {
            retractionSlope_cz: 0.72,
            baseRecoveryTime_us: 34,
            intervalUncertaintyScale: 1.0
          },
          parameterProvenance: { retractionSlope_cz: MEASURED_PROV },
          provenance: MEASURED_PROV
        }
      ],
      frequencyResponsePriors: [
        {
          id: "freq-gs6",
          headProfileId: "generic-shared-wall-mid",
          f_h_khz: 142,
          q_factor: 5.2,
          subdropCount: 1,
          fitBounds: { f_h_khz: [110, 180], q_factor: [2.5, 9.0] },
          provenance: MEASURED_PROV
        }
      ],
      fluidicsOverrides: [
        {
          id: "fl-gs6",
          headProfileId: "generic-shared-wall-mid",
          window_mbar: [-18, -10],
          label: "Measured GS6-scale test window",
          provenance: MEASURED_PROV
        }
      ],
      calibrationDatasets: [
        {
          id: "freq-sweep-demo",
          name: "Synthetic Freq Sweep",
          kind: "frequency-response",
          headProfileId: "generic-shared-wall-mid",
          csv: "freq_khz,velocity_m_s\n10,6.0\n20,6.2\n",
          provenance: MEASURED_PROV
        }
      ]
    };

    const packB: InkWavePluginPack = {
      schemaVersion: "2.0",
      id: "pack-b",
      name: "Lab Secondary Override",
      headProfileOverrides: [
        {
          targetProfileId: "generic-shared-wall-mid",
          defaultPhysics: { bogyTalke: { t_a_us: 2.65 } },
          provenance: {
            "defaultPhysics.bogyTalke.t_a_us": {
              level: "measured",
              source: "Secondary run #99",
              date: "2026-12-30"
            }
          }
        }
      ]
    };

    expect(validatePluginPack(packA).ok).toBe(true);
    expect(validatePluginPack(packB).ok).toBe(true);

    reg.registerPluginPack(packA);
    reg.registerPluginPack(packB);

    // Stacked overrides: Pack B overrides t_a_us while preserving Pack A's r_ref & offChannelWarnRatio
    const stacked = reg.getHeadProfile("generic-shared-wall-mid");
    expect(stacked.defaultPhysics.bogyTalke?.t_a_us).toBe(2.65);
    expect(stacked.defaultPhysics.bogyTalke?.r_ref).toBe(0.76);
    expect(stacked.offChannelWarnRatio).toBe(0.78);
    expect(stacked.nozzleDiameter_um).toBe(26.5);
    expect(stacked.provenance?.["defaultPhysics.bogyTalke.t_a_us"]?.source).toBe("Secondary run #99");
    expect(stacked.provenance?.offChannelWarnRatio?.level).toBe("measured");

    // All 5 getters resolve profile-scoped & fallback overrides properly
    expect(reg.getCrosstalkOverride("generic-shared-wall-mid")?.id).toBe("xt-gs6");
    expect(reg.getCrosstalkOverride("generic-mems-thinfilm")?.id).toBe("xt-global");
    expect(reg.getMeniscusLatencyOverride("generic-shared-wall-mid")?.coefficients.retractionSlope_cz).toBe(0.72);
    expect(reg.getFrequencyResponsePrior("generic-shared-wall-mid")?.f_h_khz).toBe(142);
    expect(reg.getFluidicsOverride("generic-shared-wall-mid")?.window_mbar).toEqual([-18, -10]);
    expect(reg.getCalibrationDatasets("frequency-response").map((d) => d.id)).toEqual(["freq-sweep-demo"]);

    // Unregistering Pack B MUST preserve Pack A's overrides (no clobber!)
    expect(reg.unregisterPluginPack("pack-b")).toBe(true);
    const afterB = reg.getHeadProfile("generic-shared-wall-mid");
    expect(afterB.defaultPhysics.bogyTalke?.t_a_us).toBe(2.35);
    expect(afterB.defaultPhysics.bogyTalke?.r_ref).toBe(0.76);
    expect(afterB.offChannelWarnRatio).toBe(0.78);

    // Unregistering Pack A restores exact built-in baseline
    expect(reg.unregisterPluginPack("pack-a")).toBe(true);
    const baseline = reg.getHeadProfile("generic-shared-wall-mid");
    expect(baseline.defaultPhysics.bogyTalke?.t_a_us).toBe(origTa);
    expect(baseline.offChannelWarnRatio).toBe(0.85);
    expect(reg.getCrosstalkOverride("generic-shared-wall-mid")).toBeUndefined();
    expect(reg.getMeniscusLatencyOverride("generic-shared-wall-mid")).toBeUndefined();
    expect(reg.getFrequencyResponsePrior("generic-shared-wall-mid")).toBeUndefined();
    expect(reg.getFluidicsOverride("generic-shared-wall-mid")).toBeUndefined();
    expect(reg.getCalibrationDatasets("frequency-response")).toEqual([]);
  });

  it("rejects malformed plugin packs, invalid bounds/provenance, and prototype-pollution keys", () => {
    const basic = validatePluginPack({ id: "", name: 123, presets: "invalid" });
    expect(basic.ok).toBe(false);
    expect(basic.errors.length).toBeGreaterThanOrEqual(2);

    const badFields = validatePluginPack({
      id: "bad-pack",
      name: "Bad Pack",
      headProfiles: [
        {
          id: "bad-head",
          offChannelWarnRatio: 1.5,
          vMin_v: 20,
          vMax_v: 10,
          provenance: {
            vMax_v: { level: "invented_level", source: "", date: "not-a-date" }
          }
        }
      ],
      calibrationDatasets: [{ id: "bad-ds", csv: "a,b\n1,2", kind: "unknown-kind" }],
      frequencyResponsePriors: [
        {
          id: "bad-prior",
          f_h_khz: -10,
          q_factor: 0.2,
          fitBounds: { f_h_khz: [200, 100] },
          provenance: MEASURED_PROV
        }
      ],
      fluidicsOverrides: [
        {
          id: "bad-fl",
          window_mbar: [-5, -20],
          provenance: MEASURED_PROV
        }
      ],
      crosstalkOverrides: [
        {
          id: "bad-xt",
          weights: [{ deltaNozzle: 3, deltaCycle: -1, weightVel: Number.NaN, weightVol: 0 }],
          provenance: MEASURED_PROV
        }
      ]
    });
    expect(badFields.ok).toBe(false);
    expect(badFields.errors.some((e) => e.includes("offChannelWarnRatio"))).toBe(true);
    expect(badFields.errors.some((e) => e.includes("vMin_v"))).toBe(true);
    expect(badFields.errors.some((e) => e.includes("provenance.vMax_v.level"))).toBe(true);
    expect(badFields.errors.some((e) => e.includes("kind"))).toBe(true);
    expect(badFields.errors.some((e) => e.includes("inverted"))).toBe(true);
    expect(badFields.errors.some((e) => e.includes("weightVel"))).toBe(true);

    // Prototype pollution via JSON.parse
    const polluted = JSON.parse(
      '{"id":"p","name":"P","headProfileOverrides":[{"targetProfileId":"generic-mems-thinfilm","__proto__":{"polluted":true}}]}'
    );
    const pollCheck = validatePluginPack(polluted);
    expect(pollCheck.ok).toBe(false);
    expect(pollCheck.errors.some((e) => e.includes("__proto__"))).toBe(true);
  });
});
