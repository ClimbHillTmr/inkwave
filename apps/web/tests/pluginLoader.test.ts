import { describe, expect, it } from "vitest";
import { BUILTIN_PRESETS, DEFAULT_HEAD_PROFILES, createRegistry } from "@inkwave/core";
import {
  extractPluginPackUrlFromSearch,
  isAllowedPluginPackUrl,
  loadStartupPluginPacks,
  parseAndValidatePluginPackText,
  summarizePluginPackCapabilities
} from "../src/pluginLoader.js";

describe("web plugin pack loader security and validation", () => {
  it("allows only safe relative paths and localhost/127.0.0.1 URLs", () => {
    expect(isAllowedPluginPackUrl("/__inkwave_plugin_pack.json")).toBe(true);
    expect(isAllowedPluginPackUrl("/local/pack.json")).toBe(true);
    expect(isAllowedPluginPackUrl("http://127.0.0.1:5179/pack.json")).toBe(true);
    expect(isAllowedPluginPackUrl("http://localhost:8080/pack.json")).toBe(true);

    expect(isAllowedPluginPackUrl("//evil.example/pack.json")).toBe(false);
    expect(isAllowedPluginPackUrl("/../secret.json")).toBe(false);
    expect(isAllowedPluginPackUrl("https://evil.example/pack.json")).toBe(false);
    expect(isAllowedPluginPackUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedPluginPackUrl("file:///etc/passwd")).toBe(false);

    expect(extractPluginPackUrlFromSearch("?pluginPack=/__inkwave_plugin_pack.json")).toBe(
      "/__inkwave_plugin_pack.json"
    );
    expect(extractPluginPackUrlFromSearch("?pluginPack=https://evil.example/a.json")).toBeNull();
  });

  it("loads valid v0.3 packs from global, env endpoint, and query string and registers them into InkWaveRegistry", async () => {
    const samplePack = {
      id: "unit-test-pack",
      name: "Unit Test Extension Pack",
      version: "0.1.0",
      notice: "Local test pack only",
      headProfiles: [
        { ...DEFAULT_HEAD_PROFILES[0], id: "unit-test-head", name: "Unit Test Head" }
      ],
      presets: [
        {
          id: "unit-test-preset",
          title: "Unit Test Pulse",
          titleZh: "单元测试脉冲",
          summary: "Synthetic test",
          summaryZh: "合成测试",
          json5: BUILTIN_PRESETS[0].json5
        }
      ],
      calibrationDatasets: [
        {
          id: "unit-test-ds",
          name: "Unit Test CSV",
          csv: "voltage_v,dwell_us,drop_vol_pl\n18,2.0,2.1\n22,2.0,3.4\n"
        }
      ]
    };

    const mockFetch = (async () =>
      new Response(JSON.stringify(samplePack), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })) as unknown as typeof fetch;

    const loaded = await loadStartupPluginPacks({
      globalPacks: [],
      envEndpoint: "/__inkwave_plugin_pack.json",
      search: "?pluginPack=https://blocked.example/bad.json",
      fetchFn: mockFetch
    });

    expect(loaded.packs.length).toBe(1);
    expect(loaded.packs[0].id).toBe("unit-test-pack");
    expect(loaded.errors.some((e) => e.includes("Blocked disallowed"))).toBe(true);

    const reg = createRegistry();
    reg.registerPluginPack(loaded.packs[0]);
    expect(reg.getHeadProfile("unit-test-head").name).toBe("Unit Test Head");
    expect(reg.presets.has("unit-test-preset")).toBe(true);
    expect(reg.calibrationDatasets.has("unit-test-ds")).toBe(true);
  });

  it("validates, summarizes, registers, and cleanly rolls back full v2 plugin packs", () => {
    const measuredProv = {
      level: "measured",
      source: "Local synthetic verification bench",
      date: "2026-12-29"
    };
    const v2Pack = {
      schemaVersion: "2.0",
      id: "unit-v2-pack",
      name: "Unit v2 Synthetic Overrides",
      version: "2.0.0",
      headProfileOverrides: [
        {
          targetProfileId: "generic-shear-sharedwall",
          constraints: { offChannelWarnRatio: 0.78 },
          defaultPhysics: { bogyTalke: { t_a_us: 2.35 } },
          provenance: {
            offChannelWarnRatio: measuredProv,
            "defaultPhysics.bogyTalke.t_a_us": measuredProv
          }
        }
      ],
      crosstalkOverrides: [
        {
          id: "ct-sw",
          headProfileId: "generic-shear-sharedwall",
          phaseCount: 3,
          weights: [
            { deltaNozzle: -3, deltaCycle: 0, weightVel: -0.02, weightVol: -0.015, kind: "same-phase" },
            { deltaNozzle: 3, deltaCycle: 0, weightVel: -0.02, weightVol: -0.015, kind: "same-phase" }
          ],
          provenance: measuredProv
        }
      ],
      meniscusLatencyOverrides: [
        {
          id: "lat-sw",
          headProfileId: "generic-shear-sharedwall",
          coefficients: {
            baseRecoveryTime_us: 32,
            recoveryExpRate_beta: 1.25
          },
          provenance: measuredProv
        }
      ],
      frequencyResponsePriors: [
        {
          id: "fr-sw",
          headProfileId: "generic-shear-sharedwall",
          f_h_khz: 145,
          q_factor: 5.2,
          fitBounds: { f_h_khz: [90, 220], q_factor: [2.0, 10.0] },
          provenance: measuredProv
        }
      ],
      fluidicsOverrides: [
        {
          id: "fl-sw",
          headProfileId: "generic-shear-sharedwall",
          label: "Bench-validated meniscus window",
          window_mbar: [-18, -10],
          provenance: measuredProv
        }
      ],
      calibrationDatasets: [
        {
          id: "freq-ds-1",
          name: "Synthetic Freq Sweep",
          kind: "frequency-response",
          headProfileId: "generic-shear-sharedwall",
          csv: "freq_khz,drop_vel_m_s\n10,6.0\n20,6.1\n40,5.5\n",
          provenance: measuredProv
        }
      ]
    };

    const parsed = parseAndValidatePluginPackText(JSON.stringify(v2Pack));
    expect(parsed.ok).toBe(true);
    expect(parsed.pack).toBeDefined();

    const caps = summarizePluginPackCapabilities(parsed.pack!);
    expect(caps).toContain("1 profile override");
    expect(caps).toContain("crosstalk");
    expect(caps).toContain("latency");
    expect(caps).toContain("f_H/Q priors");
    expect(caps).toContain("fluidics window");
    expect(caps).toContain("1 freq-cal");
    // Must not leak raw numeric coefficients
    expect(caps.join(" ")).not.toContain("-18");
    expect(caps.join(" ")).not.toContain("2.35");

    const reg = createRegistry();
    const beforeRatio = reg.getHeadProfile("generic-shear-sharedwall").offChannelWarnRatio;
    reg.registerPluginPack(parsed.pack!);

    expect(reg.getHeadProfile("generic-shear-sharedwall").offChannelWarnRatio).toBe(0.78);
    expect(reg.getHeadProfile("generic-shear-sharedwall").defaultPhysics.bogyTalke?.t_a_us).toBe(2.35);
    expect(reg.getCrosstalkOverride("generic-shear-sharedwall")?.id).toBe("ct-sw");
    expect(reg.getMeniscusLatencyOverride("generic-shear-sharedwall")?.id).toBe("lat-sw");
    expect(reg.getFrequencyResponsePrior("generic-shear-sharedwall")?.f_h_khz).toBe(145);
    expect(reg.getFluidicsOverride("generic-shear-sharedwall")?.window_mbar).toEqual([-18, -10]);
    expect(reg.getCalibrationDatasets("frequency-response").some((d) => d.id === "freq-ds-1")).toBe(true);

    // Clean rollback on unregister
    expect(reg.unregisterPluginPack("unit-v2-pack")).toBe(true);
    expect(reg.getHeadProfile("generic-shear-sharedwall").offChannelWarnRatio).toBe(beforeRatio);
    expect(reg.getCrosstalkOverride("generic-shear-sharedwall")).toBeUndefined();
    expect(reg.getMeniscusLatencyOverride("generic-shear-sharedwall")).toBeUndefined();
    expect(reg.getFrequencyResponsePrior("generic-shear-sharedwall")).toBeUndefined();
    expect(reg.getFluidicsOverride("generic-shear-sharedwall")).toBeUndefined();
    expect(reg.getCalibrationDatasets("frequency-response").some((d) => d.id === "freq-ds-1")).toBe(false);
  });

  it("rejects malformed JSON, invalid provenance/kind, inverted bounds, NaN, and prototype pollution", () => {
    const badJson = parseAndValidatePluginPackText("{not json");
    expect(badJson.ok).toBe(false);
    expect(badJson.errors[0]).toContain("Invalid plugin pack JSON");

    const badSchema = parseAndValidatePluginPackText(JSON.stringify({ id: "" }));
    expect(badSchema.ok).toBe(false);
    expect(badSchema.errors.length).toBeGreaterThan(0);

    // Inverted fluidics window [-5, -20]
    const invertedFluidics = parseAndValidatePluginPackText(
      JSON.stringify({
        id: "bad-fl",
        name: "Bad Fluidics",
        fluidicsOverrides: [
          {
            id: "f1",
            window_mbar: [-5, -20],
            provenance: { level: "measured", source: "test", date: "2026-12-29" }
          }
        ]
      })
    );
    expect(invertedFluidics.ok).toBe(false);
    expect(invertedFluidics.errors.some((e) => e.includes("inverted"))).toBe(true);

    // Invalid provenance level + invalid dataset kind
    const badEnums = parseAndValidatePluginPackText(
      JSON.stringify({
        id: "bad-enum",
        name: "Bad Enums",
        calibrationDatasets: [
          {
            id: "ds1",
            kind: "invalid-kind",
            csv: "a,b\n1,2\n",
            provenance: { level: "secret", source: "test", date: "2026-12-29" }
          }
        ]
      })
    );
    expect(badEnums.ok).toBe(false);
    expect(badEnums.errors.some((e) => e.includes("kind"))).toBe(true);
    expect(badEnums.errors.some((e) => e.includes("level"))).toBe(true);

    // Non-numeric / null (NaN serialized) crosstalk coefficient
    const badNumeric = parseAndValidatePluginPackText(
      JSON.stringify({
        id: "bad-num",
        name: "Bad Numeric",
        crosstalkOverrides: [
          {
            id: "ct1",
            weights: [{ deltaNozzle: 3, deltaCycle: 0, weightVel: null, weightVol: -0.02 }],
            provenance: { level: "measured", source: "test", date: "2026-12-29" }
          }
        ]
      })
    );
    expect(badNumeric.ok).toBe(false);
    expect(badNumeric.errors.some((e) => e.includes("finite number"))).toBe(true);

    // Prototype pollution key
    const protoPollution = parseAndValidatePluginPackText(
      '{"id":"bad-proto","name":"Proto","headProfileOverrides":[{"targetProfileId":"generic-mems-thinfilm","provenance":{"__proto__":{"level":"measured","source":"x","date":"2026-12-29"}}}]}'
    );
    expect(protoPollution.ok).toBe(false);
    expect(protoPollution.errors.some((e) => e.includes("Forbidden key"))).toBe(true);
  });
});
