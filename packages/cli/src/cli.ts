#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  SYNTHETIC_FREQ_SWEEP_CSV,
  alignScopeTrace,
  calibrateFrequencyResponse,
  calibratePhysicsModel,
  compileWaveform,
  createRegistry,
  evaluateCrosstalkSuperposition,
  evaluateMeniscusLatency,
  exportAwgCsv,
  exportGenericCsv,
  exportLevelSetBoundarySpec,
  exportSpiceChamberNetlist,
  exportSpicePwl,
  generatePythonScript,
  parseCalibrationCsv,
  parseFrequencySweepCsv,
  parseInkWaveJson5,
  parseOscilloscopeCsv,
  renderWaveformSvg,
  resolveCrosstalkModelFromOverride,
  resolveMeniscusLatencyModel,
  runDrc,
  runParameterSweep1D,
  runParameterSweep2D,
  runPhysicsSimulation,
  simulateNozzleJettingOneWay,
  type CrosstalkNeighborActivity,
  type FrequencyCalibrationOptions,
  type HeadProfile,
  type InkWaveDocument,
  type InkWavePluginPack,
  type InkWaveRegistry,
  type PhysicsConfig,
  type PhysicsEngineId,
  type SvgSkinId,
  type SweepTargetSpec
} from "@inkwave/core";

type NeighborFiringMode = "none" | "single-phase" | "both-phase";

const VALUE_FLAGS = new Set([
  "--plugin-pack",
  "--skin",
  "--lang",
  "--profile",
  "--grayscale",
  "--compare",
  "--scope",
  "--dpi",
  "--width",
  "--neighbor-firing",
  "--idle-ms",
  "--amp-v",
  "--timing-min",
  "--timing-max",
  "--timing-steps",
  "--volt-min",
  "--volt-max",
  "--volt-steps",
  "--vol-min",
  "--vol-max",
  "--vel-min",
  "--vel-max",
  "--format",
  "--mode",
  "--data",
  "--csv",
  "--n-pulses",
  "--fit-mode",
  "--engine",
  "--waveforms",
  "--export-spice-circuit",
  "-o"
]);

function extractRepeatableFlag(args: string[], flag: string): { values: string[]; rest: string[] } {
  const values: string[] = [];
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag) {
      if (i + 1 >= args.length || args[i + 1].startsWith("-")) {
        throw new Error(`Flag '${flag}' requires a value`);
      }
      values.push(args[i + 1]);
      i++;
    } else {
      rest.push(args[i]);
    }
  }
  return { values, rest };
}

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

function getFirstPositional(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (VALUE_FLAGS.has(tok)) {
      i++;
      continue;
    }
    if (tok.startsWith("-")) continue;
    return tok;
  }
  return undefined;
}

function loadDoc(filePath: string): InkWaveDocument {
  const raw = readFileSync(resolve(filePath), "utf8");
  const parsed = parseInkWaveJson5(raw);
  if (!parsed.ok || !parsed.doc) {
    throw new Error(`Parse error in ${filePath}:\n${parsed.errors.join("\n")}`);
  }
  return parsed.doc;
}

function loadPluginPacks(registry: InkWaveRegistry, packPaths: string[]): void {
  for (const packPath of packPaths) {
    const raw = readFileSync(resolve(packPath), "utf8");
    const parsed: unknown = JSON.parse(raw);
    registry.registerPluginPack(parsed as InkWavePluginPack);
  }
}

function parseNeighborFiringMode(raw: string | undefined): NeighborFiringMode | undefined {
  if (raw === undefined) return undefined;
  if (raw === "none" || raw === "single-phase" || raw === "both-phase") return raw;
  throw new Error(
    `Flag '--neighbor-firing' expects none|single-phase|both-phase, got '${raw}'`
  );
}

function buildCrosstalkNeighbors(
  mode: NeighborFiringMode,
  phaseCount: number
): CrosstalkNeighborActivity[] {
  const p = Math.max(1, Math.round(phaseCount));
  if (mode === "none") return [];
  if (mode === "single-phase") {
    return [{ deltaNozzle: p, deltaCycle: 0, activity: 1 }];
  }
  return [
    { deltaNozzle: -p, deltaCycle: 0, activity: 1 },
    { deltaNozzle: p, deltaCycle: 0, activity: 1 }
  ];
}

function buildSweepTarget(args: string[], profile: HeadProfile): SweepTargetSpec | undefined {
  const volMin = getNumberFlag(args, "--vol-min");
  const volMax = getNumberFlag(args, "--vol-max");
  const velMin = getNumberFlag(args, "--vel-min");
  const velMax = getNumberFlag(args, "--vel-max");

  if (
    volMin === undefined &&
    volMax === undefined &&
    velMin === undefined &&
    velMax === undefined
  ) {
    return undefined;
  }

  if ((volMin !== undefined) !== (volMax !== undefined)) {
    throw new Error("Flags '--vol-min' and '--vol-max' must be provided together");
  }
  if ((velMin !== undefined) !== (velMax !== undefined)) {
    throw new Error("Flags '--vel-min' and '--vel-max' must be provided together");
  }
  if (volMin !== undefined && volMax !== undefined && volMin > volMax) {
    throw new Error(`Invalid volume window: --vol-min (${volMin}) > --vol-max (${volMax})`);
  }
  if (velMin !== undefined && velMax !== undefined && velMin > velMax) {
    throw new Error(`Invalid velocity window: --vel-min (${velMin}) > --vel-max (${velMax})`);
  }

  const nominalVol = profile.nominalDropClass_pl ?? 6.0;
  const targetVol_pl =
    volMin !== undefined && volMax !== undefined ? (volMin + volMax) / 2 : nominalVol;
  const volTol_pl =
    volMin !== undefined && volMax !== undefined ? (volMax - volMin) / 2 : undefined;
  const targetVel_m_s =
    velMin !== undefined && velMax !== undefined ? (velMin + velMax) / 2 : 6.5;
  const velTol_m_s =
    velMin !== undefined && velMax !== undefined ? (velMax - velMin) / 2 : 1.5;

  return {
    targetVol_pl,
    ...(volTol_pl !== undefined ? { volTol_pl } : { volTolPct: 10 }),
    targetVel_m_s,
    velTol_m_s
  };
}

function writeOrPrint(content: string, outPath: string | undefined, label: string): void {
  if (outPath) {
    writeFileSync(resolve(outPath), content, "utf8");
    console.log(`${label} -> ${outPath}`);
  } else {
    process.stdout.write(content);
  }
}

const VALID_ENGINES = new Set<PhysicsEngineId>([
  "bogy-talke-1d",
  "lem-helmholtz",
  "nce-viscothermal-1d",
  "spice-ladder"
]);

function parseEngineFlag(raw: string | undefined): PhysicsEngineId | undefined {
  if (raw === undefined) return undefined;
  if (!VALID_ENGINES.has(raw as PhysicsEngineId)) {
    throw new Error(
      `Flag '--engine' expects bogy-talke-1d|lem-helmholtz|nce-viscothermal-1d|spice-ladder, got '${raw}'`
    );
  }
  return raw as PhysicsEngineId;
}

function printHelp(): void {
  console.log(
    `InkWave CLI v0.5.0 (Offline Simulation, Analysis & Vector Rendering)

Global Options:
  --plugin-pack <path.json>          Load & validate InkWavePluginPack JSON (repeatable)

Commands:
  inkwave render <in.json5> -o <out.svg> [options]
    --skin nature-light|dark-slides|mono-print
    --lang en|zh  --profile <id>  --grayscale <level>
    --engine bogy-talke-1d|lem-helmholtz|nce-viscothermal-1d|spice-ladder
    --compare <ghost.json5>  --scope <scope.csv>
    --dpi <N>  --width <px>  --show-grayscale-overlay
    --no-triggers  --no-acoustic

  inkwave lint <in.json5> [--profile <id>] [--grayscale <level>] [--dpi <N>]
    [--engine bogy-talke-1d|lem-helmholtz|nce-viscothermal-1d|spice-ladder]
    [--fail-on-warn] [--allow-assumption-provenance]
    [--neighbor-firing none|single-phase|both-phase]

  inkwave info <in.json5> [--profile <id>] [--grayscale <level>] [--dpi <N>]
    [--engine bogy-talke-1d|lem-helmholtz|nce-viscothermal-1d|spice-ladder]
    [--jetting] [--export-spice-circuit <out.cir>]
    [--neighbor-firing none|single-phase|both-phase] [--idle-ms <N>]

  inkwave latency [<in.json5>] --idle-ms <N> [--amp-v <V>] [--profile <id>] [-o <out.json>]

  inkwave sweep <in.json5> [options]
    --engine bogy-talke-1d|lem-helmholtz|nce-viscothermal-1d|spice-ladder
    --timing-min <num> --timing-max <num> [--timing-steps <N>]
    --volt-min <num>   --volt-max <num>   [--volt-steps <N>]
    --vol-min <pL>     --vol-max <pL>
    --vel-min <m/s>    --vel-max <m/s>
    --format json|csv [-o <out>]

  inkwave calibrate [<in.json5>] [--mode time|freq] [--csv <path> | --data <path>] [options]
    --engine bogy-talke-1d|lem-helmholtz  --profile <id>
    --waveforms <id1=file1.json5,id2=file2.json5>  --no-fit-tau-n
    --n-pulses <N>  --fit-mode strict|coupled [-o <out.json>]

  inkwave export <in.json5> --format csv|pwl|spice-circuit|level-set|awg|py [--grayscale <level>] [-o <out>]`
  );
}

function main(): void {
  const { values: pluginPackPaths, rest: args } = extractRepeatableFlag(
    process.argv.slice(2),
    "--plugin-pack"
  );
  const cmd = args[0];
  if (!cmd || cmd === "--help" || cmd === "-h" || hasFlag(args, "--help") || hasFlag(args, "-h")) {
    printHelp();
    process.exit(0);
  }

  const registry = createRegistry();
  if (pluginPackPaths.length > 0) {
    loadPluginPacks(registry, pluginPackPaths);
  }

  const subArgs = args.slice(1);
  const inputFile = getFirstPositional(subArgs);
  const profileFlag = getFlag(subArgs, "--profile");
  const grayscaleLevel = getFlag(subArgs, "--grayscale");
  const targetDpi = getNumberFlag(subArgs, "--dpi");

  // Subcommand: latency (input JSON5 optional when --amp-v is supplied)
  if (cmd === "latency") {
    const idleMs = getNumberFlag(subArgs, "--idle-ms");
    if (idleMs === undefined || idleMs < 0) {
      console.error("Error: latency requires --idle-ms <N> with N >= 0");
      process.exit(2);
    }
    const ampV = getNumberFlag(subArgs, "--amp-v");
    if (!inputFile && ampV === undefined) {
      console.error("Error: latency requires <in.json5> or --amp-v <V>");
      process.exit(2);
    }

    const doc = inputFile ? loadDoc(inputFile) : undefined;
    const compiled = doc ? compileWaveform(doc, { grayscaleLevel }) : undefined;
    const profile = registry.getHeadProfile(profileFlag ?? doc?.headProfileId);
    const effectivePhysics = doc?.physics ?? profile.defaultPhysics;
    const sim = compiled ? runPhysicsSimulation(compiled, effectivePhysics) : undefined;

    const derivedAmpV =
      ampV ??
      (compiled
        ? Math.max(
            Math.abs(compiled.vMax - compiled.baseline_v),
            Math.abs(compiled.vMin - compiled.baseline_v)
          )
        : undefined);

    const latencyOverride = registry.getMeniscusLatencyOverride(profile.id);
    const latencyModel = resolveMeniscusLatencyModel(latencyOverride);
    const result = evaluateMeniscusLatency(
      {
        idleTime_us: idleMs * 1000,
        driveVoltage_v: derivedAmpV,
        nozzleDiameter_um: profile.nozzleDiameter_um,
        baselineVelocity_m_s: sim?.drop_vel_m_s,
        model: latencyModel
      },
      profile
    );

    const payload = {
      profileId: profile.id,
      modelId: latencyModel.id,
      idleTime_ms: idleMs,
      idleTime_us: result.idleTime_us,
      driveVoltage_v: derivedAmpV !== undefined ? Number(derivedAmpV.toFixed(3)) : null,
      normalizedAmplitude: Number(result.normalizedAmplitude.toFixed(4)),
      retractionDepth_um: Number(result.retractionDepth_um.toFixed(3)),
      recoveryTime_us: Number(result.recoveryTime_us.toFixed(3)),
      pseudoRefillSpeed_m_s: Number(result.pseudoRefillSpeed_m_s.toFixed(4)),
      tauOsc_us: Number(result.tauOsc_us.toFixed(3)),
      oscillationEnvelope: Number(result.oscillationEnvelope.toFixed(5)),
      refillResidual: Number(result.refillResidual.toFixed(5)),
      depinningTriggered: result.depinningTriggered,
      predictionIntervals: {
        deltaVolPct: result.volumeDeviationIntervalPct.map((v) => Number(v.toFixed(3))) as [
          number,
          number
        ],
        deltaVelPct: result.velocityDeviationIntervalPct.map((v) => Number(v.toFixed(3))) as [
          number,
          number
        ],
        deltaT_arr_us: result.arrivalTimeInterval_us.map((v) => Number(v.toFixed(3))) as [
          number,
          number
        ]
      },
      volumeBiasPct: Number(result.volumeBiasPct.toFixed(3)),
      velocityBiasPct: Number(result.velocityBiasPct.toFixed(3)),
      arrivalTimeBias_us: Number(result.arrivalTimeBias_us.toFixed(3)),
      riskTier: result.riskTier,
      withinApplicabilityDomain: result.withinApplicabilityDomain,
      warnings: result.warnings,
      provenance: result.provenance,
      parameterProvenance: result.parameterProvenance
    };
    writeOrPrint(JSON.stringify(payload, null, 2) + "\n", getFlag(subArgs, "-o"), "Exported latency JSON");
    return;
  }

  // Subcommand: calibrate --mode freq (input JSON5 optional)
  const calibrateMode = (getFlag(subArgs, "--mode") ?? "time").toLowerCase();
  if (cmd === "calibrate" && calibrateMode !== "time" && calibrateMode !== "freq") {
    console.error(`Unknown calibrate mode '${calibrateMode}'. Use time|freq.`);
    process.exit(2);
  }
  if (cmd === "calibrate" && calibrateMode === "freq") {
    const doc = inputFile ? loadDoc(inputFile) : undefined;
    const profile = registry.getHeadProfile(profileFlag ?? doc?.headProfileId);
    const dataPath = getFlag(subArgs, "--csv") ?? getFlag(subArgs, "--data");
    const csvText = dataPath
      ? readFileSync(resolve(dataPath), "utf8")
      : SYNTHETIC_FREQ_SWEEP_CSV;
    const points = parseFrequencySweepCsv(csvText);

    const nPulsesFlag = getNumberFlag(subArgs, "--n-pulses");
    const fitModeRaw = (getFlag(subArgs, "--fit-mode") ?? "strict").toLowerCase();
    if (fitModeRaw !== "strict" && fitModeRaw !== "coupled") {
      console.error(`Unknown --fit-mode '${fitModeRaw}'. Use strict|coupled.`);
      process.exit(2);
    }

    const prior = registry.getFrequencyResponsePrior(profile.id);
    const freqOpts: FrequencyCalibrationOptions = {
      mode: fitModeRaw,
      ...(nPulsesFlag !== undefined
        ? { nPulses: Math.max(1, Math.round(nPulsesFlag)) }
        : prior?.subdropCount !== undefined
          ? { nPulses: Math.max(1, Math.round(prior.subdropCount)) }
          : {}),
      ...(prior?.fitBounds?.f_h_khz ? { fHBounds_khz: prior.fitBounds.f_h_khz } : {}),
      ...(prior?.fitBounds?.q_factor ? { qBounds: prior.fitBounds.q_factor } : {})
    };
    const result = calibrateFrequencyResponse(points, freqOpts);
    const output = {
      mode: "freq",
      profileId: profile.id,
      dataSource: dataPath ?? "SYNTHETIC_FREQ_SWEEP_CSV",
      appliedPrior: prior
        ? {
            id: prior.id,
            f_h_khz: prior.f_h_khz,
            q_factor: prior.q_factor,
            subdropCount: prior.subdropCount ?? null,
            fitBounds: prior.fitBounds ?? null,
            provenance: prior.provenance
          }
        : null,
      ...result
    };
    writeOrPrint(
      JSON.stringify(output, null, 2) + "\n",
      getFlag(subArgs, "-o"),
      "Exported frequency calibration JSON"
    );
    return;
  }

  // All remaining commands require <in.json5>
  if (!inputFile) {
    console.error("Error: missing input JSON5 file");
    process.exit(2);
  }

  const doc = loadDoc(inputFile);
  const compiled = compileWaveform(doc, { grayscaleLevel });
  const profile = registry.getHeadProfile(profileFlag ?? doc.headProfileId);
  const engineOverride = parseEngineFlag(getFlag(subArgs, "--engine"));
  const basePhysics: PhysicsConfig = doc.physics ?? profile.defaultPhysics;
  const effectivePhysics: PhysicsConfig = engineOverride
    ? { ...basePhysics, engine: engineOverride }
    : basePhysics;
  const sim = runPhysicsSimulation(compiled, effectivePhysics);

  const spiceCircuitOut = getFlag(subArgs, "--export-spice-circuit");
  if (spiceCircuitOut) {
    const cir = exportSpiceChamberNetlist(compiled, effectivePhysics.spiceLadder);
    writeFileSync(resolve(spiceCircuitOut), cir, "utf8");
  }

  if (cmd === "render") {
    const outPath = getFlag(subArgs, "-o") ?? "waveform.svg";
    const skin = (getFlag(subArgs, "--skin") ?? "nature-light") as SvgSkinId;
    const lang = (getFlag(subArgs, "--lang") ?? "en") as "en" | "zh";
    const width = getNumberFlag(subArgs, "--width");
    const showTriggers = !hasFlag(subArgs, "--no-triggers");
    const showAcoustic = !hasFlag(subArgs, "--no-acoustic");
    const showGrayscaleOverlay = hasFlag(subArgs, "--show-grayscale-overlay");

    const compareFile = getFlag(subArgs, "--compare");
    const ghostOverlay = compareFile ? compileWaveform(loadDoc(compareFile)) : null;

    const scopeFile = getFlag(subArgs, "--scope");
    let scopeOverlay = null;
    if (scopeFile) {
      const scopeRaw = readFileSync(resolve(scopeFile), "utf8");
      const trace = parseOscilloscopeCsv(scopeRaw, scopeFile);
      const alignment = alignScopeTrace(compiled, trace);
      scopeOverlay = { trace, alignment };
    }

    const report = runDrc(compiled, profile, sim, { targetDpi, customRules: registry.drcRules });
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
    const failOnWarn = hasFlag(subArgs, "--fail-on-warn");
    const allowAssumptionProvenance = hasFlag(subArgs, "--allow-assumption-provenance");
    const neighborMode = parseNeighborFiringMode(getFlag(subArgs, "--neighbor-firing"));
    const crosstalkOverride = registry.getCrosstalkOverride(profile.id);
    const crosstalkConfig = resolveCrosstalkModelFromOverride(
      crosstalkOverride,
      profile.phaseCount
    );
    const crosstalkNeighbors = neighborMode
      ? buildCrosstalkNeighbors(neighborMode, profile.phaseCount)
      : undefined;

    const report = runDrc(compiled, profile, sim, {
      targetDpi,
      customRules: registry.drcRules,
      allowAssumptionProvenance,
      crosstalkConfig,
      crosstalkNeighbors,
      ...(neighborMode === "none" ? { checkWorstCaseSamePhaseCrosstalk: false } : {})
    });
    console.log(JSON.stringify(report, null, 2));
    if (report.errorCount > 0 || (failOnWarn && report.warnCount > 0)) {
      process.exit(1);
    }
    return;
  }

  if (cmd === "info") {
    const neighborModeArg = parseNeighborFiringMode(getFlag(subArgs, "--neighbor-firing"));
    const idleMs = getNumberFlag(subArgs, "--idle-ms");
    if (idleMs !== undefined && idleMs < 0) {
      throw new Error("Flag '--idle-ms' must be >= 0");
    }

    const crosstalkOverride = registry.getCrosstalkOverride(profile.id);
    const crosstalkConfig = resolveCrosstalkModelFromOverride(
      crosstalkOverride,
      profile.phaseCount
    );
    const includeCrosstalk = profile.phaseCount >= 2 || neighborModeArg !== undefined;
    const effectiveNeighborMode: NeighborFiringMode = neighborModeArg ?? "both-phase";
    const crosstalkNeighbors = includeCrosstalk
      ? buildCrosstalkNeighbors(effectiveNeighborMode, profile.phaseCount)
      : undefined;

    const report = runDrc(compiled, profile, sim, {
      targetDpi,
      customRules: registry.drcRules,
      crosstalkConfig,
      crosstalkNeighbors,
      ...(neighborModeArg === "none" ? { checkWorstCaseSamePhaseCrosstalk: false } : {})
    });

    const crosstalk = includeCrosstalk
      ? (() => {
          const evalRes = evaluateCrosstalkSuperposition({
            baselineVelocity_m_s: sim.drop_vel_m_s,
            baselineVolume_pl: sim.drop_vol_pl,
            neighbors: crosstalkNeighbors ?? [],
            model: crosstalkConfig,
            phaseCount: profile.phaseCount
          });
          return {
            modelId: crosstalkConfig.id,
            neighborFiring: effectiveNeighborMode,
            dominantSource: evalRes.dominantSource,
            deltaVelocityPct: Number((evalRes.deltaVelocityRatio * 100).toFixed(3)),
            deltaVolumePct: Number((evalRes.deltaVolumeRatio * 100).toFixed(3)),
            landingError_um: Number(evalRes.landingError_um.toFixed(3)),
            withinApplicabilityDomain: evalRes.withinApplicabilityDomain,
            warnings: evalRes.warnings,
            provenance: evalRes.provenance
          };
        })()
      : null;

    const firstDropLatency =
      idleMs !== undefined
        ? (() => {
            const latencyModel = resolveMeniscusLatencyModel(
              registry.getMeniscusLatencyOverride(profile.id)
            );
            const driveV = Math.max(
              Math.abs(compiled.vMax - compiled.baseline_v),
              Math.abs(compiled.vMin - compiled.baseline_v)
            );
            const lat = evaluateMeniscusLatency(
              {
                idleTime_us: idleMs * 1000,
                driveVoltage_v: driveV,
                nozzleDiameter_um: profile.nozzleDiameter_um,
                baselineVelocity_m_s: sim.drop_vel_m_s,
                model: latencyModel
              },
              profile
            );
            return {
              modelId: latencyModel.id,
              idleTime_ms: idleMs,
              recoveryTime_us: Number(lat.recoveryTime_us.toFixed(3)),
              riskTier: lat.riskTier,
              withinApplicabilityDomain: lat.withinApplicabilityDomain,
              deltaVolPct: lat.volumeDeviationIntervalPct.map((v) => Number(v.toFixed(3))),
              deltaVelPct: lat.velocityDeviationIntervalPct.map((v) => Number(v.toFixed(3))),
              deltaT_arr_us: lat.arrivalTimeInterval_us.map((v) => Number(v.toFixed(3))),
              warnings: lat.warnings,
              provenance: lat.provenance
            };
          })()
        : undefined;

    const includeJetting = hasFlag(subArgs, "--jetting");
    const nozzleJetting = includeJetting
      ? simulateNozzleJettingOneWay(compiled, sim, {
          ...(profile.nozzleDiameter_um !== undefined
            ? { nozzleDiameter_um: profile.nozzleDiameter_um }
            : {})
        })
      : undefined;

    const summary: Record<string, unknown> = {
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
      drop_vel_m_s: Number(sim.drop_vel_m_s.toFixed(4)),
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
      provenanceSummary: report.metrics.provenanceSummary ?? null,
      ...(crosstalk ? { crosstalk } : {}),
      ...(firstDropLatency ? { firstDropLatency } : {}),
      ...(nozzleJetting ? { nozzleJetting } : {}),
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
    const timingMin = getNumberFlag(subArgs, "--timing-min") ?? (isShared ? 150 : 0.6);
    const timingMax = getNumberFlag(subArgs, "--timing-max") ?? (isShared ? 280 : 4.4);
    const timingSteps = Math.max(2, Math.round(getNumberFlag(subArgs, "--timing-steps") ?? 12));
    const voltMin = getNumberFlag(subArgs, "--volt-min") ?? 0.7;
    const voltMax = getNumberFlag(subArgs, "--volt-max") ?? 1.3;
    const voltSteps = Math.max(2, Math.round(getNumberFlag(subArgs, "--volt-steps") ?? 8));
    const format = (getFlag(subArgs, "--format") ?? "json").toLowerCase();
    const outPath = getFlag(subArgs, "-o");
    const target = buildSweepTarget(subArgs, profile);
    const sweepOpts = {
      ...(target ? { target } : {}),
      ...(profile.nozzleDiameter_um !== undefined
        ? { nozzleDiameter_um: profile.nozzleDiameter_um }
        : {})
    };

    const sweep1D = runParameterSweep1D(
      doc,
      effectivePhysics,
      "timing",
      timingMin,
      timingMax,
      timingSteps,
      sweepOpts
    );
    const sweep2D = runParameterSweep2D(
      doc,
      effectivePhysics,
      timingMin,
      timingMax,
      timingSteps,
      voltMin,
      voltMax,
      voltSteps,
      sweepOpts
    );

    if (format === "csv") {
      const lines = [
        "timing,voltage_scale,drop_vol_pl,residual_rms_v_eq,drop_vel_m_s,window_status"
      ];
      for (let iy = 0; iy < sweep2D.yValues.length; iy++) {
        for (let ix = 0; ix < sweep2D.xValues.length; ix++) {
          const status = sweep2D.classificationGrid?.[iy]?.[ix] ?? "unclassified";
          lines.push(
            `${sweep2D.xValues[ix].toFixed(4)},${sweep2D.yValues[iy].toFixed(4)},${sweep2D.dropVolGrid[iy][ix].toFixed(4)},${sweep2D.residualRmsGrid[iy][ix].toFixed(4)},${sweep2D.dropVelGrid[iy][ix].toFixed(4)},${status}`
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
    const dataPath = getFlag(subArgs, "--data") ?? getFlag(subArgs, "--csv");
    if (!dataPath) {
      console.error("Error: calibrate requires --data <calibration.csv> (or --csv <path>)");
      process.exit(2);
    }
    const rawCalEngine = getFlag(subArgs, "--engine") ?? effectivePhysics.engine;
    const engine: "bogy-talke-1d" | "lem-helmholtz" =
      rawCalEngine === "lem-helmholtz" ? "lem-helmholtz" : "bogy-talke-1d";
    const fitTauN = !hasFlag(subArgs, "--no-fit-tau-n");
    const outPath = getFlag(subArgs, "-o");

    const waveformsById: Record<string, InkWaveDocument> = {};
    const wfSpec = getFlag(subArgs, "--waveforms");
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
    const fmt = getFlag(subArgs, "--format") ?? "csv";
    const outPath = getFlag(subArgs, "-o");
    let content = "";
    if (fmt === "csv") content = exportGenericCsv(compiled);
    else if (fmt === "pwl") content = exportSpicePwl(compiled);
    else if (fmt === "spice-circuit")
      content = exportSpiceChamberNetlist(compiled, effectivePhysics.spiceLadder);
    else if (fmt === "level-set")
      content =
        JSON.stringify(
          exportLevelSetBoundarySpec(compiled, sim, {
            ...(profile.nozzleDiameter_um !== undefined
              ? { nozzleDiameter_um: profile.nozzleDiameter_um }
              : {})
          }),
          null,
          2
        ) + "\n";
    else if (fmt === "awg") content = exportAwgCsv(compiled);
    else if (fmt === "py") content = generatePythonScript(doc, compiled);
    else {
      console.error(`Unknown format '${fmt}'. Use csv|pwl|spice-circuit|level-set|awg|py.`);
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
