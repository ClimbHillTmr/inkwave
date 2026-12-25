import { describe, expect, it } from "vitest";
import { computeFluidicsWindow } from "../src/index.js";

describe("dimensionless fluidics & jetting-window advisor", () => {
  it("computes exact Oh, Z, We, Re, Laplace P_cap, and T_a for a classic printable ink", () => {
    const res = computeFluidicsWindow({
      viscosity_cp: 10,
      surfaceTension_mn_m: 32,
      density_kg_m3: 1050,
      nozzleDiameter_um: 25,
      cavityLength_mm: 2.64,
      acousticSpeed_m_s: 1200,
      jetVelocity_m_s: 6.0
    });

    // Oh = 0.01 / sqrt(1050 * 0.032 * 25e-6) = 0.34503... -> Z ≈ 2.898
    expect(res.ohnesorge_oh).toBeCloseTo(0.345033, 4);
    expect(res.z_number).toBeCloseTo(2.8983, 3);
    expect(res.regime).toBe("printable-window");
    expect(res.warnings).toEqual([]);

    // Laplace P_cap = 4 * 0.032 / 25e-6 Pa = 5120 Pa = 51.2 mbar
    expect(res.laplace_p_cap_mbar).toBeCloseTo(51.2, 2);
    expect(res.acoustic_period_ta_us).toBeCloseTo(2.2, 4);

    // Exact dimensionless identity: Oh = sqrt(We) / Re
    expect(res.weber_we).toBeDefined();
    expect(res.reynolds_re).toBeDefined();
    const ohFromWeRe = Math.sqrt(res.weber_we!) / res.reynolds_re!;
    expect(ohFromWeRe).toBeCloseTo(res.ohnesorge_oh, 4);

    // Negative holding meniscus backpressure inside Laplace limit
    expect(res.recommended_meniscus_mbar[0]).toBeLessThan(res.recommended_meniscus_mbar[1]);
    expect(res.recommended_meniscus_mbar[1]).toBeLessThan(0);
    expect(Math.abs(res.recommended_meniscus_mbar[0])).toBeLessThan(res.laplace_p_cap_mbar);
  });

  it("flags satellite-prone low-viscosity high-Z fluids (Z > 14)", () => {
    const res = computeFluidicsWindow({
      viscosity_cp: 2.0,
      surfaceTension_mn_m: 30,
      density_kg_m3: 1000,
      nozzleDiameter_um: 35
    });
    expect(res.z_number).toBeGreaterThan(14);
    expect(res.regime).toBe("satellite-prone");
    expect(res.warnings.some((w) => w.includes("Z > 14"))).toBe(true);
  });

  it("flags viscous-damped fluids (Z < 1) and low Laplace capillary pressure", () => {
    const res = computeFluidicsWindow({
      viscosity_cp: 45,
      surfaceTension_mn_m: 22,
      density_kg_m3: 1000,
      nozzleDiameter_um: 45,
      jetVelocity_m_s: 1.0
    });
    expect(res.z_number).toBeLessThan(1);
    expect(res.regime).toBe("viscous-damped");
    expect(res.laplace_p_cap_mbar).toBeLessThan(25);
    expect(res.warnings.some((w) => w.includes("Z < 1"))).toBe(true);
    expect(res.warnings.some((w) => w.includes("Low Laplace"))).toBe(true);
    expect(res.warnings.some((w) => w.includes("We ="))).toBe(true);
  });

  it("rejects non-positive physical inputs", () => {
    expect(() =>
      computeFluidicsWindow({
        viscosity_cp: 0,
        surfaceTension_mn_m: 30,
        density_kg_m3: 1000,
        nozzleDiameter_um: 25
      })
    ).toThrow(RangeError);
  });
});
