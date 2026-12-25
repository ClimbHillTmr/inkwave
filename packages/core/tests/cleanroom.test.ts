import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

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

  it("keeps packages/core/src strictly zero-DOM (no window/document references)", () => {
    const coreSrcFiles: string[] = [];
    collectTextFiles(resolve(REPO_ROOT, "packages/core/src"), coreSrcFiles);
    expect(coreSrcFiles.length).toBeGreaterThan(5);

    const domViolations: string[] = [];
    for (const file of coreSrcFiles) {
      const text = readFileSync(file, "utf8");
      const rel = relative(REPO_ROOT, file);
      if (/\b(?:window|document)\s*\./.test(text)) {
        domViolations.push(rel);
      }
    }
    expect(domViolations).toEqual([]);
  });
});
