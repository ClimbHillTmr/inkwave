import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_PRESETS,
  DEFAULT_NCE_PARAMS,
  DEFAULT_SPICE_LADDER_PARAMS,
  compileWaveform,
  exportLevelSetBoundarySpec,
  exportSpiceChamberNetlist,
  parseInkWaveJson5,
  runPhysicsSimulation,
  simulateMultiShotBurst,
  simulateNceViscothermal1D,
  simulateNozzleJettingOneWay,
  simulateSpiceLadder,
  validatePluginPack
} from "../src/index.js";

function getPresetCompiled(id: string) {
  const preset = BUILTIN_PRESETS.find((p) => p.id === id) ?? BUILTIN_PRESETS[0];
  const parsed = parseInkWaveJson5(preset.json5);
  expect(parsed.ok).toBe(true);
  return { doc: parsed.doc!, compiled: compileWaveform(parsed.doc!) };
}

function resolveNgspiceBinary(): string | null {
  for (const candidate of ["ngspice", "/opt/homebrew/bin/ngspice", "/usr/local/bin/ngspice"]) {
    try {
      execFileSync(candidate, ["-v"], { stdio: "ignore" });
      return candidate;
    } catch {
      // try next candidate
    }
  }
  return null;
}

describe("v0.5.0 multiphysics ROM & one-way nozzle jetting solvers", () => {
  it("runs 5-segment Beltman/Wijshoff viscothermal NCE with stronger damping at 15 cP vs 6 cP", () => {
    const { compiled } = getPresetCompiled("unipolar-resonance");
    const sim6 = simulateNceViscothermal1D(compiled, { ...DEFAULT_NCE_PARAMS, viscosity_cp: 6.0 });
    const sim15 = simulateNceViscothermal1D(compiled, { ...DEFAULT_NCE_PARAMS, viscosity_cp: 15.0 });

    expect(sim6.engine).toBe("nce-viscothermal-1d");
    expect(sim15.engine).toBe("nce-viscothermal-1d");
    expect(sim6.p_v_eq.every((x) => Number.isFinite(x))).toBe(true);
    expect(sim15.p_v_eq.every((x) => Number.isFinite(x))).toBe(true);
    expect(sim6.drop_vol_pl).toBeGreaterThan(0);
    expect(sim15.p_peak_v_eq).toBeLessThan(sim6.p_peak_v_eq);
    expect(sim15.residual_rms_v_eq).toBeLessThan(sim6.residual_rms_v_eq);
    expect(sim15.drop_vol_pl).toBeLessThan(sim6.drop_vol_pl);

    // Also works through unified runPhysicsSimulation dispatcher
    const dispatched = runPhysicsSimulation(compiled, {
      engine: "nce-viscothermal-1d",
      nceViscothermal: { ...DEFAULT_NCE_PARAMS, viscosity_cp: 9.0 }
    });
    expect(dispatched.engine).toBe("nce-viscothermal-1d");
    expect(dispatched.p_peak_v_eq).toBeGreaterThan(0);
  });

  it("handles shared-wall off-channel simulation in NCE and SPICE ladder", () => {
    const { compiled } = getPresetCompiled("shared-wall-differential");
    const nce = simulateNceViscothermal1D(compiled);
    const spice = simulateSpiceLadder(compiled);

    expect(nce.offChannel).toBeDefined();
    expect(Number.isFinite(nce.offChannel!.p_peak_v_eq)).toBe(true);
    expect(spice.offChannel).toBeDefined();
    expect(Number.isFinite(spice.offChannel!.p_peak_v_eq)).toBe(true);
  });

  it("isolates sub-threshold meniscus charge on Cm1 and differentiates 33 kHz vs 200 kHz burst modulation", () => {
    const { compiled } = getPresetCompiled("unipolar-resonance");
    const active = simulateSpiceLadder(compiled, DEFAULT_SPICE_LADDER_PARAMS);
    const subThresh = simulateSpiceLadder(compiled, {
      ...DEFAULT_SPICE_LADDER_PARAMS,
      piezo_gain_pa_per_v: 80
    });

    expect(active.engine).toBe("spice-ladder");
    expect(active.p_v_eq.every((x) => Number.isFinite(x))).toBe(true);
    expect(active.drop_vol_pl).toBeGreaterThan(0);
    expect(subThresh.p_peak_v_eq).toBeLessThan(subThresh.p_cap_v);
    expect(subThresh.drop_vol_pl).toBe(0);

    const burst33 = simulateMultiShotBurst(compiled, DEFAULT_SPICE_LADDER_PARAMS, {
      shots: 6,
      freq_khz: 33
    });
    const burst200 = simulateMultiShotBurst(compiled, DEFAULT_SPICE_LADDER_PARAMS, {
      shots: 6,
      freq_khz: 200
    });

    expect(burst33.shotResults).toHaveLength(6);
    expect(burst200.shotResults).toHaveLength(6);
    expect(burst200.modulationSpanPct).toBeGreaterThan(burst33.modulationSpanPct);
    expect(burst33.modulationSpanPct).toBeLessThan(15);
  });

  it("exports runnable Ngspice/LTspice Chamber/2 + Cm1 + D1 .cir circuit netlists", () => {
    const { compiled } = getPresetCompiled("unipolar-resonance");
    const cir = exportSpiceChamberNetlist(compiled, DEFAULT_SPICE_LADDER_PARAMS);

    expect(cir).toContain("PWL(");
    expect(cir).toContain("Cm1 nmen 0");
    expect(cir).toContain("D1 nmen ncap diode1");
    expect(cir).toContain(".model diode1 D(");
    expect(cir).toContain("RS=");
    expect(cir).toContain(".options gmin=1e-22");
    expect(cir).toContain(".meas tran p_mid_peak MAX v(nmid)");
    expect(cir).toContain(".meas tran p_men_peak MAX v(nmen)");
    expect(cir).toContain(".meas tran vol_m3 INTEG i(Vcap)");
    expect(cir).toContain("Rin_L");
    expect(cir).toContain("Rin_R");
    expect(cir).toContain(".tran");
    expect(cir).toContain(".end");

    // Step segments sharing the same t_us must emit strictly monotonic PWL timestamps
    const stepCompiled = compileWaveform({
      name: "step-monotonic",
      mode: "pwl",
      pwl: {
        baseline_v: 0,
        segments: [
          { kind: "step", dur_us: 0, to_v: 20, phase: "draw" },
          { kind: "hold", dur_us: 1.5, to_v: 20, phase: "hold" },
          { kind: "step", dur_us: 0, to_v: 0, phase: "release" }
        ]
      }
    });
    const stepCir = exportSpiceChamberNetlist(stepCompiled, DEFAULT_SPICE_LADDER_PARAMS);
    const pwlBody = stepCir.match(/PWL\(([^)]+)\)/)?.[1] ?? "";
    const tokens = pwlBody.trim().split(/\s+/);
    const times: number[] = [];
    for (let i = 0; i < tokens.length; i += 2) {
      times.push(Number(tokens[i].replace(/u$/i, "")));
    }
    expect(times.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < times.length; i++) {
      expect(times[i]).toBeGreaterThan(times[i - 1]);
    }
  });

  it("cross-validates exported .cir netlist against native ngspice when installed", () => {
    const ngspiceBin = resolveNgspiceBinary();
    if (!ngspiceBin) return; // Skip gracefully when ngspice is unavailable

    const tmpDir = mkdtempSync(join(tmpdir(), "inkwave-ngspice-"));
    try {
      const parseMeas = (stdout: string, key: string): number => {
        const m = stdout.match(new RegExp(`${key}\\s*=\\s*([+-]?[0-9.eE+-]+)`));
        expect(m, `Missing .meas ${key} in ngspice output:\n${stdout}`).not.toBeNull();
        return Number(m![1]);
      };

      // 1) Sub-threshold pulse (2 V amplitude): Cm1 isolates charge -> |vol_pL| < 1e-3
      const subCompiled = compileWaveform({
        name: "sub-threshold-2v",
        mode: "pwl",
        pwl: {
          baseline_v: 0,
          segments: [
            { kind: "ramp", dur_us: 1.0, to_v: 2.0, phase: "draw" },
            { kind: "hold", dur_us: 3.0, to_v: 2.0, phase: "hold" },
            { kind: "ramp", dur_us: 1.0, to_v: 0.0, phase: "release" }
          ]
        }
      });
      const subSim = simulateSpiceLadder(subCompiled, DEFAULT_SPICE_LADDER_PARAMS);
      const subStopUs = subCompiled.duration_us + 4.0;
      const subCir = exportSpiceChamberNetlist(subCompiled, DEFAULT_SPICE_LADDER_PARAMS, {
        tranStop_us: subStopUs
      });
      const subPath = join(tmpDir, "sub_threshold.cir");
      writeFileSync(subPath, subCir, "utf8");
      const subOut = execFileSync(ngspiceBin, ["-b", subPath], { encoding: "utf8" });
      const subVolPl = parseMeas(subOut, "vol_m3") * 1e15;
      const subPMenPa = parseMeas(subOut, "p_men_peak");
      expect(subSim.drop_vol_pl).toBe(0);
      expect(Math.abs(subVolPl)).toBeLessThan(1e-3);
      expect(subPMenPa).toBeLessThan(DEFAULT_SPICE_LADDER_PARAMS.p_cap_pa);

      // 2) Above-threshold unipolar-resonance pulse: compare native ngspice vs RK4 solver
      const { compiled } = getPresetCompiled("unipolar-resonance");
      const tsSim = simulateSpiceLadder(compiled, DEFAULT_SPICE_LADDER_PARAMS);
      const stopUs = compiled.duration_us + 4.0;
      const activeCir = exportSpiceChamberNetlist(compiled, DEFAULT_SPICE_LADDER_PARAMS, {
        tranStop_us: stopUs
      }).replace(
        ".end",
        `.meas tran vol_rel_m3 INTEG i(Vcap) from=${tsSim.t_rel_us.toFixed(3)}u to=${stopUs.toFixed(2)}u\n.end`
      );
      const activePath = join(tmpDir, "active_resonance.cir");
      writeFileSync(activePath, activeCir, "utf8");
      const activeOut = execFileSync(ngspiceBin, ["-b", activePath], { encoding: "utf8" });

      const pMidPeakPa = parseMeas(activeOut, "p_mid_peak");
      const pMenPeakPa = parseMeas(activeOut, "p_men_peak");
      const volFullPl = parseMeas(activeOut, "vol_m3") * 1e15;
      const volRelPl = parseMeas(activeOut, "vol_rel_m3") * 1e15;

      const tsPMenPa = tsSim.p_peak_v_eq * DEFAULT_SPICE_LADDER_PARAMS.pressure_per_v_eq!;
      const relErrPMen = Math.abs(pMenPeakPa - tsPMenPa) / tsPMenPa;
      const relErrVolFull = Math.abs(volFullPl - tsSim.drop_vol_pl) / tsSim.drop_vol_pl;
      const relErrVolRel = Math.abs(volRelPl - tsSim.drop_vol_pl) / tsSim.drop_vol_pl;

      expect(pMidPeakPa).toBeGreaterThan(pMenPeakPa);
      expect(volFullPl).toBeGreaterThan(0);
      expect(volRelPl).toBeGreaterThan(0);
      expect(relErrPMen).toBeLessThan(0.05);
      expect(relErrVolFull).toBeLessThan(0.1);
      expect(relErrVolRel).toBeLessThan(0.05);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("runs one-way coupled nozzle breakup cleanly for no-ejection, active pulse, and cross-cut shortening", () => {
    const { doc, compiled } = getPresetCompiled("unipolar-resonance");
    const btSim = runPhysicsSimulation(compiled, { engine: "bogy-talke-1d" });
    const subSim = simulateSpiceLadder(compiled, { piezo_gain_pa_per_v: 80 });

    const jetNo = simulateNozzleJettingOneWay(compiled, subSim);
    expect(jetNo.pinchOffStatus).toBe("no_ejection");
    expect(jetNo.pinchOffTime_us).toBeNull();
    expect(jetNo.mainDropVolume_pl).toBe(0);
    expect(jetNo.couplingMode).toBe("one-way");

    const jetFull = simulateNozzleJettingOneWay(compiled, btSim);
    expect(jetFull.couplingMode).toBe("one-way");
    expect(jetFull.mainDropVolume_pl).toBeGreaterThan(0);
    expect(jetFull.rayleighCriticalRatio).toBeGreaterThan(4.0);
    expect(jetFull.neckRadiusHistory_um.every((x) => Number.isFinite(x))).toBe(true);
    expect(jetFull.tipPositionHistory_um.every((x) => Number.isFinite(x))).toBe(true);
    expect(jetFull.oh).toBeGreaterThan(0);
    expect(jetFull.zNumber).toBeCloseTo(1 / jetFull.oh, 1);

    const crossDoc = structuredClone(doc);
    crossDoc.pwl!.segments.push(
      { kind: "ramp", dur_us: 0.4, to_v: 8, phase: "crosscut" },
      { kind: "ramp", dur_us: 0.4, to_v: 0, phase: "cancel" }
    );
    const crossCompiled = compileWaveform(crossDoc);
    const crossSim = runPhysicsSimulation(crossCompiled, { engine: "bogy-talke-1d" });
    const jetCross = simulateNozzleJettingOneWay(crossCompiled, crossSim);
    expect(jetCross.satelliteRiskScore).toBeLessThanOrEqual(jetFull.satelliteRiskScore);

    const bc = exportLevelSetBoundarySpec(compiled, btSim, { nozzleDiameter_um: 25 });
    expect(bc.schemaVersion).toBe("1.0");
    expect(bc.couplingMode).toBe("one-way");
    expect(bc.levelSet.recommendedMeshMax_um).toBeLessThanOrEqual(25 / 24 + 1e-3);
    expect(bc.pwl_time_s.length).toBeGreaterThan(5);
    expect(bc.pwl_pressure_pa.length).toBe(bc.pwl_time_s.length);
    expect(bc.pwl_velocity_m_s.length).toBe(bc.pwl_time_s.length);
  });

  it("accepts all 4 engine IDs in plugin pack validation", () => {
    for (const eng of [
      "bogy-talke-1d",
      "lem-helmholtz",
      "nce-viscothermal-1d",
      "spice-ladder"
    ]) {
      const check = validatePluginPack({
        schemaVersion: "2.0",
        id: `test-${eng}`,
        name: `Test ${eng}`,
        headProfileOverrides: [
          {
            targetProfileId: "generic-unipolar-25um",
            defaultPhysics: { engine: eng }
          }
        ]
      });
      expect(check.ok, check.errors.join("; ")).toBe(true);
    }
  });
});
