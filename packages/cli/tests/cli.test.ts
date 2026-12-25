import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BUILTIN_PRESETS,
  SYNTHETIC_CALIBRATION_CSV,
  SYNTHETIC_SCOPE_CSV
} from "@inkwave/core";

const CLI_BIN = resolve(import.meta.dirname, "../dist/cli.js");

function runCli(args: string[]): { stdout: string; status: number } {
  try {
    const stdout = execFileSync(process.execPath, [CLI_BIN, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    return { stdout, status: 0 };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; status?: number };
    return { stdout: (e.stdout ?? "") + (e.stderr ?? ""), status: e.status ?? 1 };
  }
}

describe("@inkwave/cli v0.3.0 commands", () => {
  let workDir: string;
  let uniPath: string;
  let gsPath: string;
  let agitPath: string;
  let scopePath: string;
  let calCsvPath: string;

  beforeAll(() => {
    workDir = mkdtempSync(join(tmpdir(), "inkwave-cli-test-"));
    uniPath = join(workDir, "unipolar.json5");
    gsPath = join(workDir, "grayscale.json5");
    agitPath = join(workDir, "agitation.json5");
    scopePath = join(workDir, "scope.csv");
    calCsvPath = join(workDir, "cal.csv");

    writeFileSync(uniPath, BUILTIN_PRESETS[0].json5, "utf8");
    writeFileSync(gsPath, BUILTIN_PRESETS[2].json5, "utf8");
    writeFileSync(
      agitPath,
      BUILTIN_PRESETS.find((p) => p.id === "shared-wall-meniscus-agitation")!.json5,
      "utf8"
    );
    writeFileSync(scopePath, SYNTHETIC_SCOPE_CSV, "utf8");
    writeFileSync(calCsvPath, SYNTHETIC_CALIBRATION_CSV, "utf8");
  });

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it("prints help cleanly", () => {
    const res = runCli(["--help"]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("inkwave info");
    expect(res.stdout).toContain("inkwave sweep");
    expect(res.stdout).toContain("inkwave calibrate");
  });

  it("runs `info` with DPI scan-speed, subdrop count, and offChannel summary", () => {
    const res = runCli(["info", agitPath, "--dpi", "2520"]);
    expect(res.status).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.mode).toBe("shared-wall");
    expect(parsed.targetDpi).toBe(2520);
    expect(parsed.maxScanSpeed_mm_s).toBeGreaterThan(0);
    expect(parsed.offChannel).not.toBeNull();
    expect(parsed.offChannel.jetting_margin_v_eq).toBeGreaterThan(0);
    expect(parsed.drc.errorCount).toBe(0);

    const gsInfo = runCli(["info", gsPath, "--grayscale", "GL3"]);
    expect(gsInfo.status).toBe(0);
    const gsParsed = JSON.parse(gsInfo.stdout);
    expect(gsParsed.selectedGrayscale).toBe("GL3");
    expect(gsParsed.subdrop_count).toBeGreaterThanOrEqual(3);
  });

  it("renders SVG with --compare, --grayscale, --scope, and --show-grayscale-overlay", () => {
    const outSvg = join(workDir, "out.svg");
    const res = runCli([
      "render",
      gsPath,
      "-o",
      outSvg,
      "--grayscale",
      "GL2",
      "--compare",
      uniPath,
      "--scope",
      scopePath,
      "--show-grayscale-overlay",
      "--skin",
      "nature-light"
    ]);
    expect(res.status).toBe(0);
    const svg = readFileSync(outSvg, "utf8");
    expect(svg.startsWith("<svg ")).toBe(true);
    expect(svg).toContain("Baseline A");
    expect(svg).toContain("Scope");
    expect(svg).toContain("Other GL");
  });

  it("enforces --fail-on-warn in `lint`", () => {
    // Preset 0 has a residual ringing warning (warnCount >= 1, errorCount == 0)
    const normalLint = runCli(["lint", uniPath, "--dpi", "360"]);
    expect(normalLint.status).toBe(0);
    const report = JSON.parse(normalLint.stdout);
    expect(report.errorCount).toBe(0);
    expect(report.metrics.targetDpi).toBe(360);

    if (report.warnCount > 0) {
      const strictLint = runCli(["lint", uniPath, "--fail-on-warn"]);
      expect(strictLint.status).toBe(1);
    }
  });

  it("runs `sweep` in both JSON and CSV formats", () => {
    const jsonRes = runCli([
      "sweep",
      uniPath,
      "--timing-min",
      "1.4",
      "--timing-max",
      "3.0",
      "--timing-steps",
      "5",
      "--volt-min",
      "0.8",
      "--volt-max",
      "1.2",
      "--volt-steps",
      "3",
      "--format",
      "json"
    ]);
    expect(jsonRes.status).toBe(0);
    const parsed = JSON.parse(jsonRes.stdout);
    expect(parsed.sweep1D.length).toBe(5);
    expect(parsed.sweep2D.dropVolGrid.length).toBe(3);

    const csvPath = join(workDir, "sweep.csv");
    const csvRes = runCli([
      "sweep",
      uniPath,
      "--timing-steps",
      "4",
      "--volt-steps",
      "3",
      "--format",
      "csv",
      "-o",
      csvPath
    ]);
    expect(csvRes.status).toBe(0);
    const csvLines = readFileSync(csvPath, "utf8").trim().split("\n");
    expect(csvLines[0]).toBe("timing,voltage_scale,drop_vol_pl,residual_rms_v_eq");
    expect(csvLines.length).toBe(1 + 4 * 3);
  });

  it("runs 4-param `calibrate` against CSV data", () => {
    const outCal = join(workDir, "cal_out.json");
    const res = runCli([
      "calibrate",
      uniPath,
      "--data",
      calCsvPath,
      "--engine",
      "bogy-talke-1d",
      "-o",
      outCal
    ]);
    expect(res.status).toBe(0);
    const cal = JSON.parse(readFileSync(outCal, "utf8"));
    expect(cal.bestParams.tau_n_us).toBeGreaterThan(0);
    expect(cal.modelRmse_pl).toBeLessThan(cal.linearBaselineRmse_pl);
  });

  it("exports csv, pwl, awg, and py formats", () => {
    for (const fmt of ["csv", "pwl", "awg", "py"] as const) {
      const res = runCli(["export", uniPath, "--format", fmt]);
      expect(res.status).toBe(0);
      expect(res.stdout.length).toBeGreaterThan(50);
    }
  });
});
