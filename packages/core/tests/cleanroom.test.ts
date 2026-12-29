import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_PRESETS,
  DEFAULT_HEAD_PROFILES,
  DEFAULT_MENISCUS_HEURISTIC,
  createDefaultCrosstalkModel,
  createDefaultMeniscusLatencyModel,
  parseInkWaveJson5,
  type HeadProfileParamKey,
  type ProvenanceLevel
} from "../src/index.js";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

const SCAN_ROOTS = [
  "packages",
  "apps",
  "docs",
  ".github",
  "README.md",
  "README.en.md",
  "CHANGELOG.md",
  "AGENTS.md"
];

const IGNORED_DIRS = new Set(["node_modules", "dist", "build", ".git", ".vite", "coverage"]);
const TEXT_EXTS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".json5",
  ".md",
  ".yml",
  ".yaml",
  ".css",
  ".html",
  ".svg",
  ".txt",
  ".csv"
]);

function collectTextFiles(entryPath: string, out: string[]): void {
  let st;
  try {
    st = statSync(entryPath);
  } catch {
    return;
  }
  if (st.isFile()) {
    const ext = extname(entryPath).toLowerCase();
    if (TEXT_EXTS.has(ext)) out.push(entryPath);
    return;
  }
  if (!st.isDirectory()) return;
  for (const name of readdirSync(entryPath)) {
    if (IGNORED_DIRS.has(name)) continue;
    collectTextFiles(join(entryPath, name), out);
  }
}

/**
 * Assemble forbidden private/vendor patterns programmatically so this test file
 * itself contains zero raw vendor codes, opcodes, or private machine paths.
 */
function buildForbiddenRules(): Array<{ label: string; regex: RegExp }> {
  const j = (...parts: string[]) => parts.join("");
  const word = (parts: string[]) => new RegExp(`\\b${j(...parts)}\\b`, "i");
  const lit = (parts: string[]) => new RegExp(j(...parts), "i");

  return [
    // Proprietary hex / control frames
    { label: "hex-frame-1", regex: word(["00", "FF", "81"]) },
    { label: "hex-frame-2", regex: lit(["\\bEA", "\\s+", "80\\b"]) },
    { label: "hex-frame-3", regex: lit(["\\bEC", "\\s+", "00\\b"]) },
    // Reverse-engineered private API symbol
    { label: "private-api", regex: word(["Pi", "Set", "Param", "Ex"]) },
    // Private vendor waveform IDs
    { label: "wfid-1", regex: word(["G", "Y", "42"]) },
    { label: "wfid-2", regex: word(["E", "R", "22"]) },
    { label: "wfid-3", regex: word(["H", "N", "73"]) },
    { label: "wfid-4", regex: word(["G", "M", "23"]) },
    { label: "wfid-5", regex: word(["F", "N", "53"]) },
    { label: "wfid-6", regex: word(["F", "S", "58"]) },
    { label: "wfid-7", regex: word(["G", "Y", "95"]) },
    { label: "wfid-8", regex: word(["G", "Y", "96"]) },
    { label: "wfid-9", regex: word(["Z", "Z", "43"]) },
    { label: "wfid-10", regex: word(["D", "U", "80"]) },
    { label: "wfid-11", regex: word(["D", "H", "93"]) },
    // Vendor SKU codes & physical serials
    { label: "sku-1", regex: lit(["-", "100", "33", "-"]) },
    { label: "sku-2", regex: lit(["-", "100", "36", "-"]) },
    { label: "sku-3", regex: lit(["X", "aar", "\\s+", "100", "3"]) },
    { label: "serial-1", regex: lit(["SN", "\\s*", "474", "5116"]) },
    // Private rig hostnames & local workstation paths
    { label: "rig-host", regex: lit(["DESK", "TOP", "-", "AE2K", "3NN"]) },
    { label: "rig-path", regex: lit(["D:", "\\\\\\\\", "wave", "form"]) },
    { label: "rig-path-single", regex: lit(["D:", "\\\\", "wave", "form"]) },
    { label: "linux-home", regex: lit(["/", "home", "/", "cht", "/"]) },
    { label: "mac-home", regex: lit(["/", "Users", "/", "cht", "/"]) }
  ];
}

describe("clean-room & zero-DOM repository guardrails", () => {
  it("contains zero proprietary vendor tokens, REA symbols, or private paths across the repo", () => {
    const files: string[] = [];
    for (const root of SCAN_ROOTS) {
      collectTextFiles(resolve(REPO_ROOT, root), files);
    }
    expect(files.length).toBeGreaterThan(10);

    const rules = buildForbiddenRules();
    const violations: string[] = [];
    const selfPath = resolve(import.meta.dirname, "cleanroom.test.ts");

    for (const file of files) {
      if (resolve(file) === selfPath) continue;
      const text = readFileSync(file, "utf8");
      const rel = relative(REPO_ROOT, file);
      for (const rule of rules) {
        if (rule.regex.test(text)) {
          violations.push(`${rel} matched forbidden rule [${rule.label}]`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("keeps packages/core/src strictly zero-DOM and isomorphic (no DOM, React, or node: imports)", () => {
    const coreSrcFiles: string[] = [];
    collectTextFiles(resolve(REPO_ROOT, "packages/core/src"), coreSrcFiles);
    expect(coreSrcFiles.length).toBeGreaterThan(5);

    const forbiddenCorePatterns: Array<{ label: string; regex: RegExp }> = [
      { label: "window/document", regex: /\b(?:window|document)\s*\./ },
      {
        label: "browser-globals",
        regex:
          /\b(?:localStorage|sessionStorage|navigator|HTMLElement|SVGElement|DOMParser|requestAnimationFrame)\b/
      },
      { label: "react-import", regex: /from\s+["']react(?:\/|["'])/ },
      { label: "node-builtin-import", regex: /from\s+["']node:/ }
    ];

    const domViolations: string[] = [];
    for (const file of coreSrcFiles) {
      const text = readFileSync(file, "utf8");
      const rel = relative(REPO_ROOT, file);
      for (const pat of forbiddenCorePatterns) {
        if (pat.regex.test(text)) {
          domViolations.push(`${rel} matched [${pat.label}]`);
        }
      }
    }
    expect(domViolations).toEqual([]);
  });

  it("enforces 100% honest provenance on built-in profiles and default models (zero official_spec/measured claims)", () => {
    const validLevels = new Set<ProvenanceLevel>([
      "official_spec",
      "literature",
      "measured",
      "textbook",
      "assumption"
    ]);
    const forbiddenBuiltinLevels = new Set<ProvenanceLevel>(["official_spec", "measured"]);
    const isoDateRe = /^\d{4}-\d{2}(?:-\d{2})?$/;

    for (const profile of DEFAULT_HEAD_PROFILES) {
      expect(profile.provenance).toBeDefined();
      const provMap = profile.provenance!;

      const requiredKeys: HeadProfileParamKey[] = [
        "vMin_v",
        "vMax_v",
        "maxSlew_v_per_us",
        "minSegment_us",
        "capacitance_nf",
        "phaseCount",
        "defaultPhysics.bogyTalke.t_a_us",
        "defaultPhysics.bogyTalke.r_ref",
        "defaultPhysics.bogyTalke.p_cap_v",
        "defaultPhysics.bogyTalke.tau_n_us",
        "defaultPhysics.bogyTalke.tau_r_us",
        "defaultPhysics.bogyTalke.volume_scale_pl_per_v_us",
        "defaultPhysics.lem.f_res_khz",
        "defaultPhysics.lem.zeta",
        "defaultPhysics.lem.gain",
        "defaultPhysics.lem.p_cap_v",
        "defaultPhysics.lem.tau_n_us",
        "defaultPhysics.lem.volume_scale_pl_per_v_us"
      ];
      if (profile.maxTotalEdges !== undefined) requiredKeys.push("maxTotalEdges");
      if (profile.minMarginSamples !== undefined) requiredKeys.push("minMarginSamples");
      if (profile.forbidConcurrentActInact !== undefined) {
        requiredKeys.push("forbidConcurrentActInact");
      }
      if (profile.nominalDropClass_pl !== undefined) requiredKeys.push("nominalDropClass_pl");
      if (profile.nozzleDiameter_um !== undefined) requiredKeys.push("nozzleDiameter_um");
      if (profile.defaultTargetDpi !== undefined) requiredKeys.push("defaultTargetDpi");
      if (profile.offChannelWarnRatio !== undefined) requiredKeys.push("offChannelWarnRatio");

      for (const key of requiredKeys) {
        const entry = provMap[key];
        expect(entry, `${profile.id} missing provenance for ${key}`).toBeDefined();
        expect(validLevels.has(entry!.level)).toBe(true);
        expect(
          forbiddenBuiltinLevels.has(entry!.level),
          `${profile.id}.${key} must not claim ${entry!.level} in public clean-room repo`
        ).toBe(false);
        expect(entry!.source.trim().length).toBeGreaterThan(0);
        expect(isoDateRe.test(entry!.date)).toBe(true);
      }

      // Guard against undisclosed <2 pL shared-wall profiles re-entering public defaults
      if (profile.architecture === "shared-wall" && (profile.nominalDropClass_pl ?? 99) < 2) {
        expect(provMap.nominalDropClass_pl?.level).toBe("literature");
      }

      // Guard against misattributing XJ1001's public Hoath (2015) f_H ≈ 188 kHz to generic profiles
      expect(profile.defaultPhysics.lem?.f_res_khz).not.toBe(188);
    }

    // Default crosstalk, meniscus latency, and fluidics heuristic models must never claim measured/official_spec
    expect(forbiddenBuiltinLevels.has(createDefaultCrosstalkModel(3).provenance.level)).toBe(false);
    expect(forbiddenBuiltinLevels.has(createDefaultMeniscusLatencyModel().provenance.level)).toBe(
      false
    );
    expect(forbiddenBuiltinLevels.has(DEFAULT_MENISCUS_HEURISTIC.provenance.level)).toBe(false);
  });

  it("blocks committed local *plugin_pack*.json files and verifies preset-to-profile integrity", () => {
    const allFiles: string[] = [];
    for (const root of SCAN_ROOTS) {
      collectTextFiles(resolve(REPO_ROOT, root), allFiles);
    }
    const leakedPacks = allFiles
      .map((f) => relative(REPO_ROOT, f))
      .filter((rel) => /plugin[_-]?pack.*\.json$/i.test(basename(rel)));
    expect(leakedPacks).toEqual([]);

    const profileIds = new Set(DEFAULT_HEAD_PROFILES.map((p) => p.id));
    for (const preset of BUILTIN_PRESETS) {
      const parsed = parseInkWaveJson5(preset.json5);
      expect(parsed.ok, `Preset ${preset.id} failed JSON5 parse`).toBe(true);
      if (parsed.doc?.headProfileId) {
        expect(
          profileIds.has(parsed.doc.headProfileId),
          `Preset ${preset.id} references unknown headProfileId '${parsed.doc.headProfileId}'`
        ).toBe(true);
      }
    }
  });
});
