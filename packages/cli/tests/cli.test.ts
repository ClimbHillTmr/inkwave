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

describe("@inkwave/cli v0.4.0 commands", () => {
  let workDir: string;
  let uniPath: string;
  let gsPath: string;
  let agitPath: string;
  let scopePath: string;
  let calCsvPath: string;
  let pluginPackPath: string;

  beforeAll(() => {
    workDir = mkdtempSync(join(tmpdir(), "inkwave-cli-test-"));
    uniPath = join(workDir, "unipolar.json5");
    gsPath = join(workDir, "grayscale.json5");
    agitPath = join(workDir, "agitation.json5");
    scopePath = join(workDir, "scope.csv");
    calCsvPath = join(workDir, "cal.csv");
    pluginPackPath = join(workDir, "temp-test-pack.json");

    writeFileSync(uniPath, BUILTIN_PRESETS[0].json5, "utf8");
    writeFileSync(gsPath, BUILTIN_PRESETS[2].json5, "utf8");
    writeFileSync(
      agitPath,
      BUILTIN_PRESETS.find((p) => p.id === "shared-wall-meniscus-agitation")!.json5,
      "utf8"
    );
    writeFileSync(scopePath, SYNTHETIC_SCOPE_CSV, "utf8");
    writeFileSync(calCsvPath, SYNTHETIC_CALIBRATION_CSV, "utf8");

    // Ephemeral v2 plugin pack strictly in OS tmpdir (never committed inside repo)
    const testPack = {
      schemaVersion: "2.0",
      id: "cli-test-pack",
      name: "CLI Test Runtime Override Pack",
      version: "2.0.0",
      headProfileOverrides: [
        {
          targetProfileId: "generic-shared-wall-mid",
          constraints: { nozzleDiameter_um: 28.5, offChannelWarnRatio: 0.78 },
          provenance: {
            offChannelWarnRatio: {
              level: "measured",
              source: "Synthetic unit-test override",
              date: "2026-12-29"
            }
          }
        }
      ],
      crosstalkOverrides: [
        {
          id: "cli-test-xtalk",
          headProfileId: "generic-shear-sharedwall",
          phaseCount: 3,
          weights: [
            { deltaNozzle: -3, deltaCycle: 0, weightVel: -0.06, weightVol: -0.04, kind: "same-phase" },
            { deltaNozzle: 3, deltaCycle: 0, weightVel: -0.06, weightVol: -0.04, kind: "same-phase" }
          ],
          provenance: {
            level: "measured",
            source: "Synthetic CLI test crosstalk override",
            date: "2026-12-29"
          }
        }
      ],
      meniscusLatencyOverrides: [
        {
          id: "cli-test-latency",
          headProfileId: "generic-shared-wall-mid",
          coefficients: { baseRecoveryTime_us: 65, evaporativeOnset_ms: 1200 },
          provenance: {
            level: "measured",
            source: "Synthetic CLI test latency override",
            date: "2026-12-29"
          }
        }
      ],
      frequencyResponsePriors: [
        {
          id: "cli-test-freq-prior",
          headProfileId: "generic-shared-wall-mid",
          f_h_khz: 140,
          q_factor: 5.0,
          subdropCount: 2,
          fitBounds: { f_h_khz: [100, 180], q_factor: [2, 10] },
          provenance: {
            level: "measured",
            source: "Synthetic CLI test frequency prior",
            date: "2026-12-29"
          }
        }
      ]
    };
    writeFileSync(pluginPackPath, JSON.stringify(testPack, null, 2), "utf8");
  });

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it("prints help cleanly with new subcommands and flags", () => {
    const res = runCli(["--help"]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("inkwave info");
    expect(res.stdout).toContain("inkwave latency");
    expect(res.stdout).toContain("inkwave sweep");
    expect(res.stdout).toContain("inkwave calibrate");
    expect(res.stdout).toContain("--plugin-pack");
    expect(res.stdout).toContain("--allow-assumption-provenance");
  });

  it("runs `info` with provenanceSummary, crosstalk, offChannel, and optional --idle-ms", () => {
    const res = runCli(["info", agitPath, "--dpi", "1200", "--idle-ms", "20"]);
    expect(res.status).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.mode).toBe("shared-wall");
    expect(parsed.profileId).toBe("generic-shear-sharedwall");
    expect(parsed.targetDpi).toBe(1200);
    expect(parsed.maxScanSpeed_mm_s).toBeGreaterThan(0);
    expect(parsed.drop_vel_m_s).toBeGreaterThan(0);
    expect(parsed.offChannel).not.toBeNull();
    expect(parsed.offChannel.jetting_margin_v_eq).toBeGreaterThan(0);
    expect(parsed.provenanceSummary).not.toBeNull();
    expect(parsed.provenanceSummary.totalChecked).toBeGreaterThan(0);
    expect(parsed.crosstalk).toBeDefined();
    expect(parsed.crosstalk.dominantSource).toBe("same-phase");
    expect(parsed.firstDropLatency).toBeDefined();
    expect(parsed.firstDropLatency.idleTime_ms).toBe(20);
    expect(parsed.drc.errorCount).toBe(0);

    // Retired profile alias silently resolves to generic-shear-sharedwall
    const aliasRes = runCli(["info", agitPath, "--profile", "generic-shared-wall-fine"]);
    expect(aliasRes.status).toBe(0);
    expect(JSON.parse(aliasRes.stdout).profileId).toBe("generic-shear-sharedwall");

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

  it("enforces --fail-on-warn, assumption provenance downgrade, and --neighbor-firing in `lint`", () => {
    const normalLint = runCli(["lint", uniPath, "--dpi", "360"]);
    expect(normalLint.status).toBe(0);
    const report = JSON.parse(normalLint.stdout);
    expect(report.errorCount).toBe(0);
    expect(report.metrics.targetDpi).toBe(360);

    const assumptionIssuesDefault = report.issues.filter(
      (i: { id: string; severity: string }) => i.id === "provenance-assumption"
    );
    expect(assumptionIssuesDefault.length).toBeGreaterThan(0);
    expect(assumptionIssuesDefault.every((i: { severity: string }) => i.severity === "warn")).toBe(
      true
    );
    expect(report.warnCount).toBeGreaterThan(0);

    const strictLint = runCli(["lint", uniPath, "--fail-on-warn"]);
    expect(strictLint.status).toBe(1);

    const allowedLint = runCli(["lint", uniPath, "--allow-assumption-provenance"]);
    expect(allowedLint.status).toBe(0);
    const allowedReport = JSON.parse(allowedLint.stdout);
    const assumptionIssuesAllowed = allowedReport.issues.filter(
      (i: { id: string; severity: string }) => i.id === "provenance-assumption"
    );
    expect(assumptionIssuesAllowed.length).toBeGreaterThan(0);
    expect(assumptionIssuesAllowed.every((i: { severity: string }) => i.severity === "info")).toBe(
      true
    );
    expect(allowedReport.warnCount).toBeLessThan(report.warnCount);

    // Neighbor firing mode toggles crosstalk deviation metric
    const xtalkNone = JSON.parse(runCli(["lint", agitPath, "--neighbor-firing", "none"]).stdout);
    const xtalkBoth = JSON.parse(
      runCli(["lint", agitPath, "--neighbor-firing", "both-phase"]).stdout
    );
    expect(xtalkNone.metrics.crosstalkDoseDeviationPct ?? 0).toBe(0);
    expect(Math.abs(xtalkBoth.metrics.crosstalkDoseDeviationPct ?? 0)).toBeGreaterThan(0);
  });

  it("loads --plugin-pack runtime overrides for lint, latency, info, and freq calibrate", () => {
    const lintRes = runCli([
      "--plugin-pack",
      pluginPackPath,
      "lint",
      agitPath,
      "--neighbor-firing",
      "both-phase"
    ]);
    expect(lintRes.status).toBe(0);
    const lintReport = JSON.parse(lintRes.stdout);
    // Overridden weights: |-0.04 * 2| = 8% (unsigned magnitude reported by runDrc)
    expect(lintReport.metrics.crosstalkDoseDeviationPct).toBeCloseTo(8, 1);

    const infoRes = runCli([
      "info",
      agitPath,
      "--plugin-pack",
      pluginPackPath,
      "--neighbor-firing",
      "both-phase"
    ]);
    expect(infoRes.status).toBe(0);
    const infoReport = JSON.parse(infoRes.stdout);
    expect(infoReport.crosstalk.modelId).toBe("cli-test-xtalk");
    expect(infoReport.crosstalk.provenance.level).toBe("measured");

    const latRes = runCli([
      "latency",
      "--plugin-pack",
      pluginPackPath,
      "--profile",
      "generic-shared-wall-mid",
      "--idle-ms",
      "10",
      "--amp-v",
      "20"
    ]);
    expect(latRes.status).toBe(0);
    const lat = JSON.parse(latRes.stdout);
    expect(lat.modelId).toBe("cli-test-latency");
    expect(lat.provenance.level).toBe("measured");
  });

  it("runs standalone and waveform-backed `latency` with out-of-domain guard", () => {
    const standalone = runCli([
      "latency",
      "--idle-ms",
      "50",
      "--amp-v",
      "24",
      "--profile",
      "generic-shared-wall-mid"
    ]);
    expect(standalone.status).toBe(0);
    const lat = JSON.parse(standalone.stdout);
    expect(lat.profileId).toBe("generic-shared-wall-mid");
    expect(lat.predictionIntervals.deltaVolPct).toHaveLength(2);
    expect(lat.predictionIntervals.deltaVelPct).toHaveLength(2);
    expect(lat.predictionIntervals.deltaT_arr_us).toHaveLength(2);
    expect(lat.recoveryTime_us).toBeGreaterThan(0);
    expect(lat.provenance.level).toBe("assumption");

    const ood = runCli(["latency", uniPath, "--idle-ms", "1500"]);
    expect(ood.status).toBe(0);
    const oodParsed = JSON.parse(ood.stdout);
    expect(oodParsed.riskTier).toBe("out-of-domain");
    expect(oodParsed.withinApplicabilityDomain).toBe(false);
    expect(oodParsed.warnings.length).toBeGreaterThan(0);
  });

  it("runs `sweep` with dual volume/velocity window in JSON and CSV formats", () => {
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
      "--vol-min",
      "0.5",
      "--vol-max",
      "20",
      "--vel-min",
      "4.0",
      "--vel-max",
      "9.0",
      "--format",
      "json"
    ]);
    expect(jsonRes.status).toBe(0);
    const parsed = JSON.parse(jsonRes.stdout);
    expect(parsed.sweep1D.length).toBe(5);
    expect(parsed.sweep2D.dropVolGrid.length).toBe(3);
    expect(parsed.sweep2D.dropVelGrid.length).toBe(3);
    expect(parsed.sweep2D.classificationGrid.length).toBe(3);
    expect(parsed.sweep2D.summary.totalCount).toBe(15);

    const csvPath = join(workDir, "sweep.csv");
    const csvRes = runCli([
      "sweep",
      uniPath,
      "--timing-steps",
      "4",
      "--volt-steps",
      "3",
      "--vol-min",
      "1.0",
      "--vol-max",
      "10.0",
      "--vel-min",
      "5.0",
      "--vel-max",
      "8.0",
      "--format",
      "csv",
      "-o",
      csvPath
    ]);
    expect(csvRes.status).toBe(0);
    const csvLines = readFileSync(csvPath, "utf8").trim().split("\n");
    expect(csvLines[0]).toBe(
      "timing,voltage_scale,drop_vol_pl,residual_rms_v_eq,drop_vel_m_s,window_status"
    );
    expect(csvLines.length).toBe(1 + 4 * 3);
    expect(csvLines[1].split(",").length).toBe(6);
  });

  it("runs time-domain 4-param `calibrate` and `--mode freq` Hoath 2015 fit", () => {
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

    const freqRes = runCli([
      "calibrate",
      "--mode",
      "freq",
      "--plugin-pack",
      pluginPackPath,
      "--profile",
      "generic-shared-wall-mid",
      "--n-pulses",
      "10"
    ]);
    expect(freqRes.status).toBe(0);
    const freq = JSON.parse(freqRes.stdout);
    expect(freq.mode).toBe("freq");
    expect(freq.dataSource).toBe("SYNTHETIC_FREQ_SWEEP_CSV");
    expect(freq.appliedPrior?.id).toBe("cli-test-freq-prior");
    expect(freq.params.f_h_khz).toBeGreaterThan(100);
    expect(freq.params.f_h_khz).toBeLessThan(180);
    expect(freq.params.opw_us).toBeCloseTo(500 / freq.params.f_h_khz, 2);
  });

  it("exports csv, pwl, spice-circuit, level-set, awg, and py formats", () => {
    for (const fmt of ["csv", "pwl", "spice-circuit", "level-set", "awg", "py"] as const) {
      const res = runCli(["export", uniPath, "--format", fmt]);
      expect(res.status).toBe(0);
      expect(res.stdout.length).toBeGreaterThan(50);
    }
  });

  it("supports v0.5.0 --engine, --jetting, and --export-spice-circuit CLI flags", () => {
    const outCir = join(workDir, "chamber.cir");
    const nceRes = runCli([
      "info",
      uniPath,
      "--engine",
      "nce-viscothermal-1d",
      "--jetting",
      "--export-spice-circuit",
      outCir
    ]);
    expect(nceRes.status).toBe(0);
    const nceInfo = JSON.parse(nceRes.stdout);
    expect(nceInfo.physicsEngine).toBe("nce-viscothermal-1d");
    expect(nceInfo.nozzleJetting.couplingMode).toBe("one-way");
    expect(nceInfo.nozzleJetting.rayleighCriticalRatio).toBeGreaterThan(4.0);
    const cirText = readFileSync(outCir, "utf8");
    expect(cirText).toContain("Cm1 nmen 0");
    expect(cirText).toContain("D1 nmen ncap diode1");

    const spRes = runCli(["info", uniPath, "--engine", "spice-ladder"]);
    expect(spRes.status).toBe(0);
    const spInfo = JSON.parse(spRes.stdout);
    expect(spInfo.physicsEngine).toBe("spice-ladder");
    expect(spInfo.drop_vol_pl).toBeGreaterThan(0);
  });
});
