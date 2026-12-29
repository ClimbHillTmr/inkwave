import { describe, expect, it } from "vitest";
import {
  SYNTHETIC_FREQ_SWEEP_CSV,
  calibrateFrequencyResponse,
  evaluateHoathBurstR,
  evaluateHoathSteadyStateR,
  parseFrequencySweepCsv,
  type FrequencySweepPoint
} from "../src/index.js";

describe("Hoath (2015) analytical frequency-response model & f_H / Q calibration", () => {
  it("satisfies exact algebraic identities for R(1, f), finite geometric sum R(N, f), steady-state R(f), and DC limit", () => {
    const fH = 140;
    const Q = 5.0;

    for (const damped of [true, false]) {
      const dampFactor = damped ? Math.sqrt(1 - 1 / (4 * Q * Q)) : 1.0;

      for (const freq of [12, 28, 46.7, 70]) {
        // Identity 1: R(1, f) === 1 identically
        expect(evaluateHoathBurstR(freq, 1, fH, Q, damped)).toBeCloseTo(1.0, 12);

        // Identity 2: R(N, f) === sum_{k=0}^{N-1} exp(-k*b) * cos(k*a)
        const a = (2 * Math.PI * fH * dampFactor) / freq;
        const b = (Math.PI * fH) / (Q * freq);
        for (const N of [2, 5, 12, 30]) {
          let directSum = 0;
          for (let k = 0; k < N; k++) {
            directSum += Math.exp(-k * b) * Math.cos(k * a);
          }
          expect(evaluateHoathBurstR(freq, N, fH, Q, damped)).toBeCloseTo(directSum, 12);
        }

        // Identity 3: lim_{N -> Infinity} R(N, f) === R(f)
        const rSteady = evaluateHoathSteadyStateR(freq, fH, Q, damped);
        expect(evaluateHoathBurstR(freq, 500, fH, Q, damped)).toBeCloseTo(rSteady, 10);
        expect(evaluateHoathBurstR(freq, Number.POSITIVE_INFINITY, fH, Q, damped)).toBeCloseTo(
          rSteady,
          12
        );
      }

      // Identity 4: DC / low-frequency limit f -> 0+ gives R(f) -> 1
      expect(evaluateHoathSteadyStateR(0.5, fH, Q, damped)).toBeCloseTo(1.0, 12);
    }
  });

  it("stays numerically stable at high Q=20 right on sub-harmonic resonance without cancellation", () => {
    const fH = 140;
    const Q = 20;
    const fd = fH * Math.sqrt(1 - 1 / (4 * Q * Q));
    const fRes2 = fd / 2; // a === 4*pi (cos(a) === 1, sin(a/2) === 0)
    const b = (Math.PI * fH) / (Q * fRes2);
    const expectedPeak = 1 / (1 - Math.exp(-b));

    const rPeak = evaluateHoathSteadyStateR(fRes2, fH, Q, true);
    expect(Number.isFinite(rPeak)).toBe(true);
    expect(rPeak).toBeCloseTo(expectedPeak, 10);
  });

  it("recovers synthetic GS6-scale (f_H = 140 kHz, Q = 5.0, OPW ≈ 3.571 µs) from SYNTHETIC_FREQ_SWEEP_CSV", () => {
    const pts = parseFrequencySweepCsv(SYNTHETIC_FREQ_SWEEP_CSV);
    expect(pts.length).toBe(24);
    expect(pts[0].observable).toBe("velocity_m_s");

    const cal = calibrateFrequencyResponse(pts, { mode: "strict", dampedFrequency: true });
    expect(Math.abs(cal.params.f_h_khz - 140)).toBeLessThan(1.0);
    expect(Math.abs(cal.params.q_factor - 5.0)).toBeLessThan(0.2);
    expect(cal.params.opw_us).toBeCloseTo(500 / cal.params.f_h_khz, 3);
    expect(cal.params.bandwidth_khz).toBeCloseTo(cal.params.f_h_khz / cal.params.q_factor, 2);
    expect(cal.params.zeta_equiv).toBeCloseTo(1 / (2 * cal.params.q_factor), 4);
    expect(cal.params.y0).toBeCloseTo(6.0, 1);
    expect(cal.rSquared).toBeGreaterThan(0.99);
    expect(cal.improvementFactor).toBeGreaterThan(10);
    expect(cal.provenance.level).toBe("literature");
  });

  it("fits coupled-amplitude variant (alpha != 1) cleanly on synthetic sweep data", () => {
    const trueFH = 125;
    const trueQ = 4.5;
    const trueY0 = 7.0;
    const trueAlpha = 0.6;
    const freqs = [6, 10, 14, 18, 22, 25, 28, 31, 35, 38, 42, 46, 50, 56, 62];
    const pts: FrequencySweepPoint[] = freqs.map((f) => ({
      freq_khz: f,
      response: trueY0 * (1 + trueAlpha * (evaluateHoathSteadyStateR(f, trueFH, trueQ, true) - 1))
    }));

    const cal = calibrateFrequencyResponse(pts, { mode: "coupled", dampedFrequency: true });
    expect(Math.abs(cal.params.f_h_khz - trueFH)).toBeLessThan(1.0);
    expect(Math.abs(cal.params.q_factor - trueQ)).toBeLessThan(0.25);
    expect(cal.params.alpha).toBeCloseTo(trueAlpha, 1);
    expect(cal.rmse).toBeLessThan(0.02);
  });

  it("emits an identifiability warning when max sweep frequency is below f_H / 4", () => {
    const trueFH = 200;
    const trueQ = 5.0;
    const pts: FrequencySweepPoint[] = [5, 10, 15, 20, 25, 30].map((f) => ({
      freq_khz: f,
      response: 6.0 * evaluateHoathSteadyStateR(f, trueFH, trueQ, true)
    }));

    const cal = calibrateFrequencyResponse(pts, { fHBounds_khz: [160, 240], qBounds: [3, 8] });
    expect(cal.warnings.some((w) => w.includes("Identifiability warning"))).toBe(true);
  });

  it("rejects non-positive frequencies and overdamped Q <= 0.5", () => {
    expect(() => evaluateHoathSteadyStateR(0, 140, 5)).toThrow(RangeError);
    expect(() => evaluateHoathSteadyStateR(20, 140, 0.5, true)).toThrow(RangeError);
    expect(() => evaluateHoathBurstR(20, 0, 140, 5)).toThrow(RangeError);
  });
});
