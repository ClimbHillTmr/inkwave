#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  compileWaveform,
  exportAwgCsv,
  exportGenericCsv,
  exportSpicePwl,
  generatePythonScript,
  getHeadProfileById,
  parseInkWaveJson5,
  renderWaveformSvg,
  runDrc,
  runPhysicsSimulation,
  type SvgSkinId
} from "@inkwave/core";

function getFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd || cmd === "--help" || cmd === "-h") {
    console.log(
      `InkWave CLI (Offline Simulation & Vector Rendering)\n\nCommands:\n  inkwave render <in.json5> -o <out.svg> [--skin nature-light|dark-slides|mono-print] [--lang en|zh]\n  inkwave lint <in.json5> [--profile <id>]\n  inkwave export <in.json5> --format csv|pwl|awg|py -o <out>`
    );
    process.exit(0);
  }

  const inputFile = args[1];
  if (!inputFile) {
    console.error("Error: missing input JSON5 file");
    process.exit(2);
  }

  const raw = readFileSync(resolve(inputFile), "utf8");
  const parsed = parseInkWaveJson5(raw);
  if (!parsed.ok || !parsed.doc) {
    console.error("Parse error:\n" + parsed.errors.join("\n"));
    process.exit(1);
  }

  const doc = parsed.doc;
  const compiled = compileWaveform(doc);
  const profile = getHeadProfileById(getFlag(args, "--profile") ?? doc.headProfileId);
  const sim = runPhysicsSimulation(compiled, doc.physics ?? profile.defaultPhysics);

  if (cmd === "render") {
    const outPath = getFlag(args, "-o") ?? "waveform.svg";
    const skin = (getFlag(args, "--skin") ?? "nature-light") as SvgSkinId;
    const lang = (getFlag(args, "--lang") ?? "en") as "en" | "zh";
    const report = runDrc(compiled, profile, sim);
    const errSegs = report.issues
      .filter((i) => i.severity === "error" && i.segmentIndex !== undefined)
      .map((i) => i.segmentIndex!);
    const svg = renderWaveformSvg(compiled, sim, { skin, lang, drcErrorSegments: errSegs });
    writeFileSync(resolve(outPath), svg, "utf8");
    console.log(`Rendered SVG -> ${outPath}`);
    return;
  }

  if (cmd === "lint") {
    const report = runDrc(compiled, profile, sim);
    console.log(JSON.stringify(report, null, 2));
    if (report.errorCount > 0) {
      process.exit(1);
    }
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
    if (outPath) {
      writeFileSync(resolve(outPath), content, "utf8");
      console.log(`Exported ${fmt} -> ${outPath}`);
    } else {
      process.stdout.write(content);
    }
    return;
  }

  console.error(`Unknown command '${cmd}'`);
  process.exit(2);
}

main();
