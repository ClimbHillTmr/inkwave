#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  alignScopeTrace,
  calibratePhysicsModel,
  compileWaveform,
  exportAwgCsv,
  exportGenericCsv,
  exportSpicePwl,
  generatePythonScript,
  getHeadProfileById,
  parseCalibrationCsv,
  parseInkWaveJson5,
  parseOscilloscopeCsv,
  renderWaveformSvg,
  runDrc,
  runParameterSweep1D,
  runParameterSweep2D,
  runPhysicsSimulation,
  type InkWaveDocument,
  type PhysicsEngineId,
  type SvgSkinId
} from "@inkwave/core";

function getFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function getNumberFlag(args: string[], flag: string): number | undefined {
  const raw = getFlag(args, flag);
  if (raw === undefined) return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new Error(`Flag '${flag}' expects a finite number, got '${raw}'`);
  }
  return num;
}

function loadDoc(filePath: string): InkWaveDocument {
  const raw = readFileSync(resolve(filePath), "utf8");
  const parsed = parseInkWaveJson5(raw);
  if (!parsed.ok || !parsed.doc) {
    throw new Error(`Parse error in ${filePath}:\n${parsed.errors.join("\n")}`);
  }
  return parsed.doc;
}

function writeOrPrint(content: string, outPath: string | undefined, label: string): void {
  if (outPath) {
    writeFileSync(resolve(outPath), content, "utf8");
    console.log(`${label} -> ${outPath}`);
  } else {
    process.stdout.write(content);
  }
}

function printHelp(): void {
  console.log(
    `InkWave CLI v0.3.0 (Offline Simulation, Analysis & Vector Rendering)

Commands:
  inkwave render <in.json5> -o <out.svg> [options]
    --skin nature-light|dark-slides|mono-print
    --lang en|zh
    --profile <id>
    --grayscale <level>
    --compare <ghost.json5>
    --scope <scope.csv>
    --dpi <N>
    --width <px>
    --show-grayscale-overlay
    --no-triggers
    --no-acoustic

  inkwave lint <in.json5> [--profile <id>] [--grayscale <level>] [--dpi <N>] [--fail-on-warn]

  inkwave info <in.json5> [--profile <id>] [--grayscale <level>] [--dpi <N>]

  inkwave sweep <in.json5> [options]
    --timing-min <num> --timing-max <num> [--timing-steps <N>]
    --volt-min <num>   --volt-max <num>   [--volt-steps <N>]
    --format json|csv [-o <out>]

  inkwave calibrate <in.json5> --data <cal.csv> [options]
    --engine bogy-talke-1d|lem-helmholtz
    --waveforms <id1=file1.json5,id2=file2.json5>
    --no-fit-tau-n [-o <out.json>]

  inkwave export <in.json5> --format csv|pwl|awg|py [--grayscale <level>] [-o <out>]`
  );
}

function main(): void {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd || cmd === "--help" || cmd === "-h") {
    printHelp();
    process.exit(0);
  }

  const inputFile = args[1];
  if (!inputFile || inputFile.startsWith("-")) {
    console.error("Error: missing input JSON5 file");
    process.exit(2);
  }

  const doc = loadDoc(inputFile);
  const grayscaleLevel = getFlag(args, "--grayscale");
  const targetDpi = getNumberFlag(args, "--dpi");
  const compiled = compileWaveform(doc, { grayscaleLevel });
  const profile = getHeadProfileById(getFlag(args, "--profile") ?? doc.headProfileId);
  const effectivePhysics = doc.physics ?? profile.defaultPhysics;
  const sim = runPhysicsSimulation(compiled, effectivePhysics);

  if (cmd === "render") {
    const outPath = getFlag(args, "-o") ?? "waveform.svg";
    const skin = (getFlag(args, "--skin") ?? "nature-light") as SvgSkinId;
    const lang = (getFlag(args, "--lang") ?? "en") as "en" | "zh";
    const width = getNumberFlag(args, "--width");
    const showTriggers = !hasFlag(args, "--no-triggers");
    const showAcoustic = !hasFlag(args, "--no-acoustic");
    const showGrayscaleOverlay = hasFlag(args, "--show-grayscale-overlay");

    const compareFile = getFlag(args, "--compare");
    const ghostOverlay = compareFile ? compileWaveform(loadDoc(compareFile)) : null;

    const scopeFile = getFlag(args, "--scope");
    let scopeOverlay = null;
    if (scopeFile) {
      const scopeRaw = readFileSync(resolve(scopeFile), "utf8");
      const trace = parseOscilloscopeCsv(scopeRaw, scopeFile);
      const alignment = alignScopeTrace(compiled, trace);
      scopeOverlay = { trace, alignment };
    }

    const report = runDrc(compiled, profile, sim, { targetDpi });
    const errSegs = report.issues
      .filter((i) => i.severity === "error" && i.segmentIndex !== undefined)
      .map((i) => i.segmentIndex!);

    const svg = renderWaveformSvg(compiled, sim, {
      skin,
      lang,
      width,
      showTriggers,
      showAcoustic,
      showGrayscaleOverlay,
      ghostOverlay,
      scopeOverlay,
      drcErrorSegments: errSegs
    });
    writeFileSync(resolve(outPath), svg, "utf8");
    console.log(`Rendered SVG -> ${outPath}`);
    return;
  }

  if (cmd === "lint") {
    const failOnWarn = hasFlag(args, "--fail-on-warn");
    const report = runDrc(compiled, profile, sim, { targetDpi });
    console.log(JSON.stringify(report, null, 2));
    if (report.errorCount > 0 || (failOnWarn && report.warnCount > 0)) {
      process.exit(1);
    }
    return;
  }

  if (cmd === "info") {
    const report = runDrc(compiled, profile, sim, { targetDpi });
    const summary = {
      name: compiled.name,
      mode: compiled.mode,
      profileId: profile.id,
      selectedGrayscale: compiled.selectedGrayscale ?? null,
      alignment: compiled.sharedWall?.alignment ?? null,
      duration_us: Number(compiled.duration_us.toFixed(4)),
      slotCount: report.metrics.slotCount,
      fMax_khz: Number(report.metrics.fMax_khz.toFixed(3)),
      singleSlotFMax_khz: Number(report.metrics.singleSlotFMax_khz.toFixed(3)),
      targetDpi: report.metrics.targetDpi,
      maxScanSpeed_mm_s: Number(report.metrics.maxScanSpeed_mm_s.toFixed(2)),
      physicsEngine: sim.engine,
      drop_vol_pl: Number(sim.drop_vol_pl.toFixed(4)),
      subdrop_count: sim.subdrop_count,
      subdrop_volumes_pl: sim.subdrop_volumes_pl.map((v) => Number(v.toFixed(4))),
      p_peak_v_eq: Number(sim.p_peak_v_eq.toFixed(3)),
      residual_rms_v_eq: Number(sim.residual_rms_v_eq.toFixed(3)),
      offChannel: sim.offChannel
        ? {
            p_peak_v_eq: Number(sim.offChannel.p_peak_v_eq.toFixed(3)),
            residual_rms_v_eq: Number(sim.offChannel.residual_rms_v_eq.toFixed(3)),
            jetting_margin_v_eq: Number(sim.offChannel.jetting_margin_v_eq.toFixed(3)),
            drop_vol_pl: Number(sim.offChannel.drop_vol_pl.toFixed(4))
          }
        : null,
      drc: {
        errorCount: report.errorCount,
        warnCount: report.warnCount,
        issues: report.issues
      }
    };
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  if (cmd === "sweep") {
    const isShared = doc.mode === "shared-wall";
    const timingMin = getNumberFlag(args, "--timing-min") ?? (isShared ? 150 : 0.6);
    const timingMax = getNumberFlag(args, "--timing-max") ?? (isShared ? 280 : 4.4);
    const timingSteps = Math.max(2, Math.round(getNumberFlag(args, "--timing-steps") ?? 12));
    const voltMin = getNumberFlag(args, "--volt-min") ?? 0.7;
    const voltMax = getNumberFlag(args, "--volt-max") ?? 1.3;
    const voltSteps = Math.max(2, Math.round(getNumberFlag(args, "--volt-steps") ?? 8));
    const format = (getFlag(args, "--format") ?? "json").toLowerCase();
    const outPath = getFlag(args, "-o");

    const sweep1D = runParameterSweep1D(
      doc,
      effectivePhysics,
      "timing",
      timingMin,
      timingMax,
      timingSteps
    );
    const sweep2D = runParameterSweep2D(
      doc,
      effectivePhysics,
      timingMin,
      timingMax,
      timingSteps,
      voltMin,
      voltMax,
      voltSteps
    );

    if (format === "csv") {
      const lines = ["timing,voltage_scale,drop_vol_pl,residual_rms_v_eq"];
      for (let iy = 0; iy < sweep2D.yValues.length; iy++) {
        for (let ix = 0; ix < sweep2D.xValues.length; ix++) {
          lines.push(
            `${sweep2D.xValues[ix].toFixed(4)},${sweep2D.yValues[iy].toFixed(4)},${sweep2D.dropVolGrid[iy][ix].toFixed(4)},${sweep2D.residualRmsGrid[iy][ix].toFixed(4)}`
          );
        }
      }
      writeOrPrint(lines.join("\n") + "\n", outPath, "Exported sweep CSV");
      return;
    }

    if (format === "json") {
      writeOrPrint(
        JSON.stringify({ name: doc.name, mode: doc.mode, sweep1D, sweep2D }, null, 2) + "\n",
        outPath,
        "Exported sweep JSON"
      );
      return;
    }

    console.error(`Unknown sweep format '${format}'. Use json|csv.`);
    process.exit(2);
  }

  if (cmd === "calibrate") {
    const dataPath = getFlag(args, "--data");
    if (!dataPath) {
      console.error("Error: calibrate requires --data <calibration.csv>");
      process.exit(2);
    }
    const engine = (getFlag(args, "--engine") ?? effectivePhysics.engine) as PhysicsEngineId;
    const fitTauN = !hasFlag(args, "--no-fit-tau-n");
    const outPath = getFlag(args, "-o");

    const waveformsById: Record<string, InkWaveDocument> = {};
    const wfSpec = getFlag(args, "--waveforms");
    if (wfSpec) {
      for (const pair of wfSpec.split(",")) {
        const eqIdx = pair.indexOf("=");
        if (eqIdx <= 0) {
          throw new Error(`Invalid --waveforms entry '${pair}'. Expected id=path.json5`);
        }
        const id = pair.slice(0, eqIdx).trim();
        const fp = pair.slice(eqIdx + 1).trim();
        waveformsById[id] = loadDoc(fp);
      }
    }

    const csvText = readFileSync(resolve(dataPath), "utf8");
    const points = parseCalibrationCsv(csvText);
    const result = calibratePhysicsModel(doc, points, engine, {
      fitTauN,
      waveformsById: Object.keys(waveformsById).length > 0 ? waveformsById : undefined
    });
    writeOrPrint(JSON.stringify(result, null, 2) + "\n", outPath, "Exported calibration JSON");
    return;
  }

  if (cmd === "export") {
    const fmt = getFlag(args, "--format") ?? "csv";
    const outPath = getFlag(args, "-o");
    let content = "";
    if (fmt === "csv") content = exportGenericCsv(compiled);
    else if (fmt === "pwl") content = exportSpicePwl(compiled);
    else if (fmt === "awg") content = exportAwgCsv(compiled);
    else if (fmt === "py") content = generatePythonScript(doc, compiled);
    else {
      console.error(`Unknown format '${fmt}'. Use csv|pwl|awg|py.`);
      process.exit(2);
    }
    writeOrPrint(content, outPath, `Exported ${fmt}`);
    return;
  }

  console.error(`Unknown command '${cmd}'`);
  process.exit(2);
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
