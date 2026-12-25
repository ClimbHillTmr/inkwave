import { describe, expect, it } from "vitest";
import { BUILTIN_PRESETS, DEFAULT_HEAD_PROFILES, createRegistry } from "@inkwave/core";
import {
  extractPluginPackUrlFromSearch,
  isAllowedPluginPackUrl,
  loadStartupPluginPacks,
  parseAndValidatePluginPackText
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

  it("loads valid packs from global, env endpoint, and query string and registers them into InkWaveRegistry", async () => {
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

  it("rejects malformed JSON or schema violations clearly", () => {
    const badJson = parseAndValidatePluginPackText("{not json");
    expect(badJson.ok).toBe(false);
    expect(badJson.errors[0]).toContain("Invalid plugin pack JSON");

    const badSchema = parseAndValidatePluginPackText(JSON.stringify({ id: "" }));
    expect(badSchema.ok).toBe(false);
    expect(badSchema.errors.length).toBeGreaterThan(0);
  });
});
