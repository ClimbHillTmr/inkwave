import { describe, expect, it } from "vitest";
import {
  createDefaultMeniscusLatencyModel,
  createRegistry,
  evaluateMeniscusLatency,
  generateMeniscusRecoveryCurve,
  getHeadProfileById,
  resolveMeniscusLatencyModel,
  type InkWavePluginPack,
  type MeniscusLatencyCoefficients
} from "../src/index.js";

describe("meniscus recovery & first-drop latency advisor (Ravasio 2016 + Hoath 2018)", () => {
  it("models linear retraction depth z0(u), exponential recovery time t_r(u), and v_r = z0/t_r", () => {
    const low = evaluateMeniscusLatency({
      normalizedAmplitude: 0.5,
      idleTime_us: 100,
      nozzleDiameter_um: 25
    });
    const nom = evaluateMeniscusLatency({
      normalizedAmplitude: 1.0,
      idleTime_us: 100,
      nozzleDiameter_um: 25
    });
    const high = evaluateMeniscusLatency({
      normalizedAmplitude: 1.5,
      idleTime_us: 100,
      nozzleDiameter_um: 25
    });

    // Linear retraction: z0(1.0) = 2 * z0(0.5), z0(1.5) = 3 * z0(0.5)
    expect(nom.retractionDepth_um).toBeCloseTo(2 * low.retractionDepth_um, 9);
    expect(high.retractionDepth_um).toBeCloseTo(3 * low.retractionDepth_um, 9);

    // Exponential recovery: t_r(1.0)/t_r(0.5) === t_r(1.5)/t_r(1.0) > 1
    const ratio1 = nom.recoveryTime_us / low.recoveryTime_us;
    const ratio2 = high.recoveryTime_us / nom.recoveryTime_us;
    expect(ratio1).toBeGreaterThan(1.5);
    expect(ratio2).toBeCloseTo(ratio1, 9);

    // Exact Ravasio (2016) pseudo-refill speed v_r = z0 / t_r
    expect(nom.pseudoRefillSpeed_m_s).toBeCloseTo(
      nom.retractionDepth_um / nom.recoveryTime_us,
      9
    );
    expect(low.depinningTriggered).toBe(false);
    expect(high.depinningTriggered).toBe(true);
  });

  it("decays Hoath (2018) residual oscillation envelope and refill bias monotonically with idle time", () => {
    const profile = getHeadProfileById("generic-shared-wall-mid");
    const curve = generateMeniscusRecoveryCurve(
      { normalizedAmplitude: 1.0 },
      [10, 50, 150, 400, 1200],
      profile
    );

    expect(curve.length).toBe(5);
    for (let i = 1; i < curve.length; i++) {
      expect(curve[i].oscillationEnvelope).toBeLessThan(curve[i - 1].oscillationEnvelope);
      expect(curve[i].refillResidual).toBeLessThan(curve[i - 1].refillResidual);
    }
    expect(curve[curve.length - 1].riskTier).toBe("low");
  });

  it("scales capillary recovery time with ink viscosity and surface tension", () => {
    const base = evaluateMeniscusLatency({
      normalizedAmplitude: 1.0,
      idleTime_us: 200,
      viscosity_cp: 10,
      surfaceTension_mn_m: 32,
      nozzleDiameter_um: 25
    });
    const viscous = evaluateMeniscusLatency({
      normalizedAmplitude: 1.0,
      idleTime_us: 200,
      viscosity_cp: 20,
      surfaceTension_mn_m: 32,
      nozzleDiameter_um: 25
    });
    expect(viscous.recoveryTime_us).toBeCloseTo(2 * base.recoveryTime_us, 9);
  });

  it("carries assumption provenance on every default coefficient and narrows interval with measured plugin override", () => {
    const def = createDefaultMeniscusLatencyModel();
    expect(def.provenance.level).toBe("assumption");
    const keys = Object.keys(def.coefficients) as Array<keyof MeniscusLatencyCoefficients>;
    for (const k of keys) {
      expect(def.parameterProvenance[k].level).toBe("assumption");
      expect(def.parameterProvenance[k].uncertain).toBe(true);
    }

    const reg = createRegistry();
    const pack: InkWavePluginPack = {
      schemaVersion: "2.0",
      id: "lab-latency-pack",
      name: "Lab Measured Meniscus Pack",
      meniscusLatencyOverrides: [
        {
          id: "lat-measured-gs6",
          headProfileId: "generic-shared-wall-mid",
          coefficients: {
            retractionSlope_cz: 0.85,
            baseRecoveryTime_us: 40
          },
          provenance: {
            level: "measured",
            source: "Synthetic unit-test stroboscopic meniscus imaging calibration",
            date: "2026-12-29"
          }
        }
      ]
    };
    reg.registerPluginPack(pack);

    const measuredModel = resolveMeniscusLatencyModel(
      reg.getMeniscusLatencyOverride("generic-shared-wall-mid")
    );
    expect(measuredModel.provenance.level).toBe("measured");
    expect(measuredModel.coefficients.intervalUncertaintyScale).toBe(1.0);

    const defaultRes = evaluateMeniscusLatency({ normalizedAmplitude: 1.0, idleTime_us: 25 });
    const measuredRes = evaluateMeniscusLatency({
      normalizedAmplitude: 1.0,
      idleTime_us: 25,
      model: measuredModel
    });

    const defWidth =
      defaultRes.volumeDeviationIntervalPct[1] - defaultRes.volumeDeviationIntervalPct[0];
    const measWidth =
      measuredRes.volumeDeviationIntervalPct[1] - measuredRes.volumeDeviationIntervalPct[0];
    expect(measWidth).toBeLessThan(defWidth);
  });

  it("triggers out-of-domain evaporative decap guard for multi-second idle times", () => {
    const res = evaluateMeniscusLatency({
      normalizedAmplitude: 1.0,
      idleTime_us: 2_500_000 // 2.5 seconds
    });
    expect(res.withinApplicabilityDomain).toBe(false);
    expect(res.riskTier).toBe("out-of-domain");
    expect(res.warnings.some((w) => w.includes("evaporative decap"))).toBe(true);
  });
});
