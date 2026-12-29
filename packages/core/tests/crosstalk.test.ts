import { describe, expect, it } from "vitest";
import {
  createDefaultCrosstalkModel,
  createRegistry,
  evaluateCrosstalkSuperposition,
  evaluateWorstCaseSamePhaseCrosstalk,
  resolveCrosstalkModelFromOverride,
  type CrosstalkNeighborActivity,
  type InkWavePluginPack
} from "../src/index.js";

describe("phase-neighbor linear superposition crosstalk model (Voit 2011)", () => {
  it("satisfies exact linear superposition additivity across neighbor patterns", () => {
    const model = createDefaultCrosstalkModel(3);
    const patA: CrosstalkNeighborActivity[] = [{ deltaNozzle: -3, deltaCycle: 0, activity: 1 }];
    const patB: CrosstalkNeighborActivity[] = [
      { deltaNozzle: 3, deltaCycle: 0, activity: 0.7 },
      { deltaNozzle: 1, deltaCycle: 0, activity: 1.0 },
      { deltaNozzle: 0, deltaCycle: 1, activity: 0.5 }
    ];

    const resA = evaluateCrosstalkSuperposition({
      baselineVelocity_m_s: 6.0,
      baselineVolume_pl: 6.0,
      neighbors: patA,
      model
    });
    const resB = evaluateCrosstalkSuperposition({
      baselineVelocity_m_s: 6.0,
      baselineVolume_pl: 6.0,
      neighbors: patB,
      model
    });
    const resAB = evaluateCrosstalkSuperposition({
      baselineVelocity_m_s: 6.0,
      baselineVolume_pl: 6.0,
      neighbors: [...patA, ...patB],
      model
    });

    expect(resAB.deltaVelocityRatio).toBeCloseTo(
      resA.deltaVelocityRatio + resB.deltaVelocityRatio,
      12
    );
    expect(resAB.deltaVolumeRatio).toBeCloseTo(
      resA.deltaVolumeRatio + resB.deltaVolumeRatio,
      12
    );
    expect(resAB.provenance.level).toBe("assumption");
  });

  it("enforces Voit (2011) hierarchy: nearest same-phase neighbors dominate physically adjacent nozzles", () => {
    const model = createDefaultCrosstalkModel(3);
    const samePhaseRes = evaluateCrosstalkSuperposition({
      baselineVelocity_m_s: 6.0,
      baselineVolume_pl: 6.0,
      neighbors: [
        { deltaNozzle: -3, activity: 1 },
        { deltaNozzle: 3, activity: 1 }
      ],
      model
    });
    const physAdjRes = evaluateCrosstalkSuperposition({
      baselineVelocity_m_s: 6.0,
      baselineVolume_pl: 6.0,
      neighbors: [
        { deltaNozzle: -1, activity: 1 },
        { deltaNozzle: 1, activity: 1 }
      ],
      model
    });

    expect(Math.abs(samePhaseRes.deltaVelocityRatio)).toBeGreaterThan(
      Math.abs(physAdjRes.deltaVelocityRatio) * 3
    );
    expect(samePhaseRes.dominantSource).toBe("same-phase");
    expect(physAdjRes.dominantSource).toBe("physical-adjacent");
  });

  it("computes exact substrate dot landing error Δs [µm] = u_scan * H * (1/v_eff - 1/v0)", () => {
    const customModel = createDefaultCrosstalkModel(3);
    customModel.weights = [
      { deltaNozzle: -3, deltaCycle: 0, weightVel: -0.05, weightVol: -0.03, kind: "same-phase" },
      { deltaNozzle: 3, deltaCycle: 0, weightVel: -0.05, weightVol: -0.03, kind: "same-phase" }
    ];
    // Both nearest same-phase neighbors firing -> Δv/v0 = -0.10 -> v_eff = 5.4 m/s from 6.0 m/s
    // Δs = 1000 mm/s * 1.0 mm * (1/5.4 - 1/6.0) = 18.5185185... µm
    const res = evaluateWorstCaseSamePhaseCrosstalk({
      baselineVelocity_m_s: 6.0,
      baselineVolume_pl: 6.0,
      phaseCount: 3,
      standoff_mm: 1.0,
      scanSpeed_mm_s: 1000.0,
      model: customModel
    });

    expect(res.effectiveVelocity_m_s).toBeCloseTo(5.4, 9);
    expect(res.landingError_um).toBeCloseTo(1000 * (1 / 5.4 - 1 / 6.0), 6);
    expect(res.withinApplicabilityDomain).toBe(true);
  });

  it("flags out-of-domain perturbations when |Δv/v0| > 25%", () => {
    const extreme = createDefaultCrosstalkModel(3);
    extreme.weights = [
      { deltaNozzle: -3, deltaCycle: 0, weightVel: -0.18, weightVol: -0.12, kind: "same-phase" },
      { deltaNozzle: 3, deltaCycle: 0, weightVel: -0.18, weightVol: -0.12, kind: "same-phase" }
    ];
    const res = evaluateWorstCaseSamePhaseCrosstalk({
      baselineVelocity_m_s: 6.0,
      baselineVolume_pl: 6.0,
      model: extreme
    });
    expect(res.withinApplicabilityDomain).toBe(false);
    expect(res.warnings.some((w) => w.includes("linear superposition domain"))).toBe(true);
  });

  it("supports measured crosstalk override injection via plugin pack and clean rollback", () => {
    const reg = createRegistry();
    const pack: InkWavePluginPack = {
      schemaVersion: "2.0",
      id: "lab-ct-pack",
      name: "Lab Measured Crosstalk Pack",
      crosstalkOverrides: [
        {
          id: "ct-measured-gs6",
          headProfileId: "generic-shared-wall-mid",
          phaseCount: 3,
          weights: [
            { deltaNozzle: -3, deltaCycle: 0, weightVel: -0.02, weightVol: -0.015, kind: "same-phase" },
            { deltaNozzle: 3, deltaCycle: 0, weightVel: -0.02, weightVol: -0.015, kind: "same-phase" }
          ],
          provenance: {
            level: "measured",
            source: "Synthetic unit-test measured stroboscopic crosstalk matrix",
            date: "2026-12-29"
          }
        }
      ]
    };

    reg.registerPluginPack(pack);
    const override = reg.getCrosstalkOverride("generic-shared-wall-mid");
    expect(override).toBeDefined();

    const model = resolveCrosstalkModelFromOverride(override, 3);
    expect(model.provenance.level).toBe("measured");
    const res = evaluateWorstCaseSamePhaseCrosstalk({
      baselineVelocity_m_s: 6.0,
      baselineVolume_pl: 6.0,
      model
    });
    expect(res.deltaVelocityRatio).toBeCloseTo(-0.04, 9);
    expect(res.deltaVolumeRatio).toBeCloseTo(-0.03, 9);
    expect(res.warnings).toEqual([]);

    reg.unregisterPluginPack("lab-ct-pack");
    expect(reg.getCrosstalkOverride("generic-shared-wall-mid")).toBeUndefined();
  });
});
