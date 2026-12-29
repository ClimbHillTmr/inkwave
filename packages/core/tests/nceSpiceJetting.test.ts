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
    expect(cir).toContain("Rin_L");
    expect(cir).toContain("Rin_R");
    expect(cir).toContain(".tran");
    expect(cir).toContain(".end");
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
