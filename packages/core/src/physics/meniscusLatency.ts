import type {
  ApplicabilityDomain,
  HeadProfile,
  MeniscusLatencyCoefficients,
  MeniscusLatencyInput,
  MeniscusLatencyModelConfig,
  MeniscusLatencyOverridePlugin,
  MeniscusLatencyResult,
  MeniscusRiskTier,
  ParameterProvenance
} from "../types.js";

/**
 * Meniscus recovery & first-drop latency advisor for piezo DoD printheads.
 *
 * Literature basis:
 *   1. C. S. Ravasio, S. D. Hoath, P. Boltryk, and M. Dorrestijn,
 *      "Meniscus Motion Inside A DoD Inkjet Print-Head Nozzle",
 *      Proc. IS&T NIP32 / Printing for Fabrication 2016 (2016).
 *      -> Maximum meniscus retraction depth z0 scales approximately linearly with
 *         drive voltage amplitude above jetting threshold; meniscus recovery/refill
 *         time t_r grows exponentially with drive amplitude (driven by contact-line
 *         de-pinning and slow damped capillary refill); pseudo-refill speed v_r = z0 / t_r.
 *   2. S. D. Hoath, P. Boltryk, C. S. Ravasio, I. Menicou, and M. Dorrestijn,
 *      "Meniscus Motion in Piezo-Drop on Demand Inkjet Printing",
 *      Proc. IS&T NIP34 / Printing for Fabrication 2018 (2018).
 *      -> Residual meniscus oscillation follows an exponentially damped harmonic envelope
 *         governed by cavity Helmholtz frequency f_H and quality factor Q:
 *         tau_osc = Q / (pi * f_H). Firing before residual oscillation & capillary refill
 *         settle induces first-drop volume, velocity, and arrival-time deviations.
 *
 * IMPORTANT: While the qualitative functional laws are literature-grounded, all built-in
 * numeric scaling constants are synthetic `assumption` placeholders (uncertain = true)
 * until calibrated against high-speed meniscus imaging and injected via InkWavePluginPack.
 */

const DEFAULT_DATE = "2026-12-29";
const REF_VISCOSITY_CP = 10.0;
const REF_SURFACE_TENSION_MN_M = 32.0;
const REF_NOZZLE_DIAMETER_UM = 25.0;

function coeffAssumption(
  source: string,
  applicability: string,
  notes?: string
): ParameterProvenance {
  return {
    level: "assumption",
    source,
    date: DEFAULT_DATE,
    applicability,
    ...(notes ? { notes } : {}),
    uncertain: true
  };
}

export const DEFAULT_MENISCUS_LATENCY_COEFFICIENTS: MeniscusLatencyCoefficients = {
  retractionSlope_cz: 0.85,
  baseRecoveryTime_us: 40.0,
  recoveryExpRate_beta: 1.6,
  depinningThreshold_u: 1.15,
  oscillationAmpRatio: 0.45,
  volSensitivity_kV: 0.14,
  velSensitivity_kv: 0.2,
  intervalUncertaintyScale: 1.5,
  evaporativeOnset_ms: 1000.0,
  volBaselineJitterPct: 0.8,
  velBaselineJitterPct: 1.0
};

export const DEFAULT_MENISCUS_LATENCY_PARAM_PROVENANCE: Record<
  keyof MeniscusLatencyCoefficients,
  ParameterProvenance
> = {
  retractionSlope_cz: coeffAssumption(
    "Synthetic dimensionless retraction slope z0/(D_n*u) placeholder (linear trend per Ravasio et al., NIP32 2016)",
    "u in [0.1, 2.0]; typical DoD retraction ~0.5–1.5 D_n",
    "Head- and ink-dependent; calibrate via stroboscopic meniscus imaging"
  ),
  baseRecoveryTime_us: coeffAssumption(
    "Synthetic base capillary recovery time t_r0 placeholder (exponential law per Ravasio et al., NIP32 2016)",
    "Nominal 10 cP, 32 mN/m, 25 µm reference fluidics",
    "Scaled by (eta/10)*(32/sigma)*(D_n/25) when fluidics parameters are supplied"
  ),
  recoveryExpRate_beta: coeffAssumption(
    "Synthetic exponential refill-time growth rate beta_r placeholder (Ravasio et al., NIP32 2016)",
    "u in [0.1, 2.0] above jetting threshold",
    "Captures slower damped refill after contact-line de-pinning at high drive"
  ),
  depinningThreshold_u: coeffAssumption(
    "Synthetic contact-line de-pinning drive threshold u_depin placeholder (Ravasio 2016; Hoath 2018)",
    "Normalized excess drive amplitude u > 1.0",
    "Depends on nozzle-plate wetting angle and orifice edge sharpness"
  ),
  oscillationAmpRatio: coeffAssumption(
    "Synthetic residual oscillation amplitude ratio alpha_osc placeholder (Hoath et al., NIP34 2018)",
    "Underdamped Helmholtz regime (Q in [1.5, 25])",
    "Bounds phase-uncertain damped cosine oscillation envelope"
  ),
  volSensitivity_kV: coeffAssumption(
    "Synthetic first-drop volume sensitivity to normalized meniscus retraction placeholder",
    "Small-to-moderate retraction perturbations",
    "Uncalibrated placeholder; override via plugin pack"
  ),
  velSensitivity_kv: coeffAssumption(
    "Synthetic first-drop velocity sensitivity to normalized meniscus retraction placeholder",
    "Small-to-moderate retraction perturbations",
    "Uncalibrated placeholder; override via plugin pack"
  ),
  intervalUncertaintyScale: coeffAssumption(
    "Model uncertainty inflation factor (1.5x for uncalibrated assumptions; 1.0x for measured plugin packs)",
    "Prediction-interval half-width scaling"
  ),
  evaporativeOnset_ms: coeffAssumption(
    "Synthetic long-idle evaporative decap onset threshold (1000 ms; outside Ravasio 2016 / Hoath 2018 capillary-acoustic domain)",
    "Open-nozzle idle times > 1 s where solvent evaporation dominates",
    "Strongly ink-volatility and humidity dependent; triggers out-of-domain guard"
  ),
  volBaselineJitterPct: coeffAssumption(
    "Synthetic irreducible first-drop volume jitter floor (±0.8%)",
    "Baseline measurement/process noise floor"
  ),
  velBaselineJitterPct: coeffAssumption(
    "Synthetic irreducible first-drop velocity jitter floor (±1.0%)",
    "Baseline measurement/process noise floor"
  )
};

export const DEFAULT_MENISCUS_LATENCY_APPLICABILITY: ApplicabilityDomain = {
  description:
    "Capillary refill & acoustic residual oscillation regime (Ravasio 2016; Hoath 2018): valid for normalized drive u in [0.1, 2.0], idle time 1 µs – 50 ms (below evaporative decap), and Q in [1.5, 25]",
  bounds: {
    normalizedAmplitude: [0.1, 2.0],
    idleTime_us: [1, 50_000],
    q_factor: [1.5, 25.0]
  },
  outOfDomainBehavior: "warn"
};

export function createDefaultMeniscusLatencyModel(): MeniscusLatencyModelConfig {
  const paramProv = {} as Record<keyof MeniscusLatencyCoefficients, ParameterProvenance>;
  for (const key of Object.keys(DEFAULT_MENISCUS_LATENCY_PARAM_PROVENANCE) as Array<
    keyof MeniscusLatencyCoefficients
  >) {
    paramProv[key] = { ...DEFAULT_MENISCUS_LATENCY_PARAM_PROVENANCE[key] };
  }
  return {
    id: "default-ravasio2016-hoath2018",
    coefficients: { ...DEFAULT_MENISCUS_LATENCY_COEFFICIENTS },
    parameterProvenance: paramProv,
    provenance: {
      level: "assumption",
      source:
        "Synthetic meniscus recovery & oscillation placeholders following Ravasio et al. (NIP32, 2016) & Hoath et al. (NIP34, 2018)",
      date: DEFAULT_DATE,
      applicability: DEFAULT_MENISCUS_LATENCY_APPLICABILITY.description,
      notes: "Inject head-specific calibrated coefficients via InkWavePluginPack.meniscusLatencyOverrides",
      uncertain: true
    },
    applicability: {
      ...DEFAULT_MENISCUS_LATENCY_APPLICABILITY,
      bounds: { ...DEFAULT_MENISCUS_LATENCY_APPLICABILITY.bounds }
    }
  };
}

export function resolveMeniscusLatencyModel(
  override: MeniscusLatencyOverridePlugin | undefined
): MeniscusLatencyModelConfig {
  const base = createDefaultMeniscusLatencyModel();
  if (!override) return base;

  const mergedCoeffs: MeniscusLatencyCoefficients = {
    ...base.coefficients,
    ...override.coefficients
  };
  // If override is measured and did not explicitly specify intervalUncertaintyScale, tighten to 1.0
  if (
    override.provenance.level === "measured" &&
    override.coefficients.intervalUncertaintyScale === undefined
  ) {
    mergedCoeffs.intervalUncertaintyScale = 1.0;
  }

  const mergedParamProv = { ...base.parameterProvenance };
  for (const key of Object.keys(override.coefficients) as Array<
    keyof MeniscusLatencyCoefficients
  >) {
    if (override.coefficients[key] !== undefined) {
      mergedParamProv[key] =
        override.parameterProvenance?.[key] ?? { ...override.provenance };
    }
  }
  if (override.parameterProvenance) {
    for (const key of Object.keys(override.parameterProvenance) as Array<
      keyof MeniscusLatencyCoefficients
    >) {
      const p = override.parameterProvenance[key];
      if (p) mergedParamProv[key] = { ...p };
    }
  }

  const applicability: ApplicabilityDomain =
    override.applicability && typeof override.applicability !== "string"
      ? override.applicability
      : {
          ...base.applicability,
          description:
            typeof override.applicability === "string"
              ? override.applicability
              : base.applicability.description
        };

  return {
    id: override.id,
    coefficients: mergedCoeffs,
    parameterProvenance: mergedParamProv,
    provenance: { ...override.provenance },
    applicability
  };
}

function resolveAcousticContext(
  input: MeniscusLatencyInput,
  profile?: HeadProfile
): { f_h_khz: number; q_factor: number } {
  let fH = input.f_h_khz;
  let q = input.q_factor;

  if ((fH === undefined || q === undefined) && profile) {
    const phys = profile.defaultPhysics;
    if (phys.engine === "lem-helmholtz" && phys.lem) {
      fH = fH ?? phys.lem.f_res_khz;
      q = q ?? 1 / (2 * Math.max(0.02, phys.lem.zeta));
    } else if (phys.bogyTalke) {
      // 1D cavity half-period T_a -> f_H = 1 / (2 * T_a) = 500 / T_a_us [kHz]
      // Full-cycle reflection decay r_ref^2 = exp(-pi / Q) -> Q = pi / (-2 * ln(r_ref))
      fH = fH ?? 500 / Math.max(0.1, phys.bogyTalke.t_a_us);
      const r = Math.min(0.98, Math.max(0.05, phys.bogyTalke.r_ref));
      q = q ?? Math.PI / (-2 * Math.log(r));
    } else if (phys.lem) {
      fH = fH ?? phys.lem.f_res_khz;
      q = q ?? 1 / (2 * Math.max(0.02, phys.lem.zeta));
    }
  }

  return {
    f_h_khz: Math.max(5, fH ?? 150),
    q_factor: Math.max(0.6, q ?? 5.0)
  };
}

export function evaluateMeniscusLatency(
  input: MeniscusLatencyInput,
  profile?: HeadProfile
): MeniscusLatencyResult {
  if (!Number.isFinite(input.idleTime_us) || input.idleTime_us < 0) {
    throw new RangeError("idleTime_us must be a non-negative finite number");
  }

  const model = input.model ?? createDefaultMeniscusLatencyModel();
  const c = model.coefficients;
  const warnings: string[] = [];

  // Resolve normalized excess drive amplitude u
  let u: number;
  if (input.normalizedAmplitude !== undefined) {
    if (!Number.isFinite(input.normalizedAmplitude) || input.normalizedAmplitude < 0) {
      throw new RangeError("normalizedAmplitude must be a non-negative finite number");
    }
    u = input.normalizedAmplitude;
  } else if (input.driveVoltage_v !== undefined) {
    const vDrive = Math.abs(input.driveVoltage_v);
    const vNom =
      input.nominalVoltage_v ??
      (profile ? Math.max(10, profile.vMax_v * 0.75) : 24.0);
    const vTh =
      input.thresholdVoltage_v ??
      (profile?.defaultPhysics.bogyTalke?.p_cap_v ??
        profile?.defaultPhysics.lem?.p_cap_v ??
        vNom * 0.5);
    const denom = Math.max(1e-3, vNom - vTh);
    u = Math.max(0, (vDrive - vTh) / denom);
  } else {
    u = 1.0;
  }

  const nozzleD = Math.max(
    1.0,
    input.nozzleDiameter_um ?? profile?.nozzleDiameter_um ?? REF_NOZZLE_DIAMETER_UM
  );

  // Optional capillary Washburne-like fluidics scaling (tau_cap ~ eta * D / sigma)
  let kappaFluid = 1.0;
  if (
    input.viscosity_cp !== undefined ||
    input.surfaceTension_mn_m !== undefined ||
    input.nozzleDiameter_um !== undefined ||
    profile?.nozzleDiameter_um !== undefined
  ) {
    const eta = Math.max(0.5, input.viscosity_cp ?? REF_VISCOSITY_CP);
    const sigma = Math.max(5.0, input.surfaceTension_mn_m ?? REF_SURFACE_TENSION_MN_M);
    kappaFluid =
      (eta / REF_VISCOSITY_CP) *
      (REF_SURFACE_TENSION_MN_M / sigma) *
      (nozzleD / REF_NOZZLE_DIAMETER_UM);
  }

  // 1) Ravasio (2016): linear retraction z0(u), exponential recovery t_r(u), pseudo-refill v_r = z0/t_r
  const retractionDepth_um = c.retractionSlope_cz * nozzleD * u;
  const recoveryTime_us = c.baseRecoveryTime_us * kappaFluid * Math.exp(c.recoveryExpRate_beta * u);
  const pseudoRefillSpeed_m_s =
    recoveryTime_us > 1e-9 ? retractionDepth_um / recoveryTime_us : 0;
  const depinningTriggered = u > c.depinningThreshold_u;

  // 2) Hoath (2018): damped residual oscillation decay tau_osc = Q / (pi * f_H)
  const { f_h_khz, q_factor } = resolveAcousticContext(input, profile);
  const tauOsc_us = (1000 * q_factor) / (Math.PI * f_h_khz);
  const oscillationEnvelope = Math.exp(-input.idleTime_us / tauOsc_us);

  // Capillary refill residual: t_r defined as 95% recovery (exp(-3) ≈ 0.0498)
  const refillResidual =
    recoveryTime_us > 1e-9 ? Math.exp((-3 * input.idleTime_us) / recoveryTime_us) : 0;

  // Normalized meniscus perturbation state
  const normRetraction = retractionDepth_um / nozzleD;
  const meanBias = -normRetraction * refillResidual;
  const oscHalfBand = c.oscillationAmpRatio * normRetraction * oscillationEnvelope;

  const uncScale = Math.max(0.5, c.intervalUncertaintyScale);
  const volFloor = c.volBaselineJitterPct ?? 0.8;
  const velFloor = c.velBaselineJitterPct ?? 1.0;

  const volumeBiasPct = c.volSensitivity_kV * meanBias * 100;
  const volHalfPct = uncScale * Math.abs(c.volSensitivity_kV) * oscHalfBand * 100 + volFloor;
  const volumeDeviationIntervalPct: [number, number] = [
    volumeBiasPct - volHalfPct,
    volumeBiasPct + volHalfPct
  ];

  const velocityBiasPct = c.velSensitivity_kv * meanBias * 100;
  const velHalfPct = uncScale * Math.abs(c.velSensitivity_kv) * oscHalfBand * 100 + velFloor;
  const velocityDeviationIntervalPct: [number, number] = [
    velocityBiasPct - velHalfPct,
    velocityBiasPct + velHalfPct
  ];

  // Arrival-time shift at standoff H [mm] and baseline velocity v0 [m/s] (in µs)
  const v0 = Math.max(0.5, input.baselineVelocity_m_s ?? 6.0);
  const standoffMm = Math.max(0.05, input.standoff_mm ?? 1.0);
  const tofShiftUs = (dvPct: number): number => {
    const ratio = Math.max(0.2, 1 + dvPct / 100);
    // (H [mm] / v [m/s]) = ms -> * 1000 = us
    return (standoffMm / (v0 * ratio) - standoffMm / v0) * 1000;
  };
  const arrivalTimeBias_us = tofShiftUs(velocityBiasPct);
  const arrLow = tofShiftUs(velocityDeviationIntervalPct[1]); // faster drop -> earlier arrival
  const arrHigh = tofShiftUs(velocityDeviationIntervalPct[0]); // slower drop -> later arrival
  const arrivalTimeInterval_us: [number, number] = [
    Math.min(arrLow, arrHigh),
    Math.max(arrLow, arrHigh)
  ];

  // Applicability domain checks
  let withinDomain = true;
  const ampBounds = model.applicability.bounds.normalizedAmplitude ?? [0.1, 2.0];
  const idleBounds = model.applicability.bounds.idleTime_us ?? [1, 50_000];
  const qBounds = model.applicability.bounds.q_factor ?? [1.5, 25.0];
  const evapOnsetUs = Math.max(1000, c.evaporativeOnset_ms * 1000);

  const isEvaporativeRegime = input.idleTime_us > evapOnsetUs;
  if (isEvaporativeRegime) {
    withinDomain = false;
    warnings.push(
      `Idle time (${(input.idleTime_us / 1000).toFixed(1)} ms) exceeds evaporative decap onset (${c.evaporativeOnset_ms} ms): outside Ravasio (2016) / Hoath (2018) capillary-acoustic recovery domain; solvent evaporation dominates first-drop latency${input.tickleActive ? " (non-jetting meniscus tickle helps extend decap margin, but requires ink-specific calibration)" : ""}.`
    );
  } else if (input.idleTime_us < idleBounds[0] || input.idleTime_us > idleBounds[1]) {
    withinDomain = false;
    warnings.push(
      `Idle time (${input.idleTime_us.toFixed(1)} µs) is outside calibrated capillary-acoustic domain [${idleBounds[0]}, ${idleBounds[1]}] µs.`
    );
  }

  if (u < ampBounds[0] || u > ampBounds[1]) {
    withinDomain = false;
    warnings.push(
      `Normalized drive amplitude u=${u.toFixed(2)} is outside applicability domain [${ampBounds[0]}, ${ampBounds[1]}].`
    );
  }
  if (q_factor < qBounds[0] || q_factor > qBounds[1]) {
    withinDomain = false;
    warnings.push(
      `Acoustic Q=${q_factor.toFixed(2)} is outside applicability domain [${qBounds[0]}, ${qBounds[1]}].`
    );
  }
  if (depinningTriggered) {
    warnings.push(
      `Drive amplitude u=${u.toFixed(2)} exceeds de-pinning threshold (${c.depinningThreshold_u}); slow damped capillary refill expected (Ravasio 2016; Hoath 2018).`
    );
  }

  // Risk classification
  const maxAbsVolPct = Math.max(
    Math.abs(volumeDeviationIntervalPct[0]),
    Math.abs(volumeDeviationIntervalPct[1])
  );
  const maxAbsVelPct = Math.max(
    Math.abs(velocityDeviationIntervalPct[0]),
    Math.abs(velocityDeviationIntervalPct[1])
  );

  let riskTier: MeniscusRiskTier;
  if (isEvaporativeRegime || (!withinDomain && u > ampBounds[1])) {
    riskTier = "out-of-domain";
  } else if (
    maxAbsVolPct >= 8.0 ||
    maxAbsVelPct >= 12.0 ||
    (depinningTriggered && input.idleTime_us < 0.5 * recoveryTime_us)
  ) {
    riskTier = "high";
  } else if (maxAbsVolPct >= 3.0 || maxAbsVelPct >= 5.0 || input.idleTime_us < recoveryTime_us) {
    riskTier = "moderate";
  } else {
    riskTier = "low";
  }

  return {
    normalizedAmplitude: u,
    idleTime_us: input.idleTime_us,
    retractionDepth_um,
    recoveryTime_us,
    pseudoRefillSpeed_m_s,
    tauOsc_us,
    oscillationEnvelope,
    refillResidual,
    depinningTriggered,
    volumeBiasPct,
    volumeDeviationIntervalPct,
    velocityBiasPct,
    velocityDeviationIntervalPct,
    arrivalTimeBias_us,
    arrivalTimeInterval_us,
    riskTier,
    withinApplicabilityDomain: withinDomain,
    warnings,
    provenance: { ...model.provenance },
    parameterProvenance: { ...model.parameterProvenance }
  };
}

export interface MeniscusRecoveryCurvePoint {
  idleTime_us: number;
  volumeBiasPct: number;
  volumeLowPct: number;
  volumeHighPct: number;
  velocityBiasPct: number;
  velocityLowPct: number;
  velocityHighPct: number;
  oscillationEnvelope: number;
  refillResidual: number;
  riskTier: MeniscusRiskTier;
}

/**
 * Generates a meniscus recovery & first-drop deviation envelope across a grid of idle times
 * (useful for UI plotting and latency window design).
 */
export function generateMeniscusRecoveryCurve(
  baseInput: Omit<MeniscusLatencyInput, "idleTime_us">,
  idleTimes_us: number[],
  profile?: HeadProfile
): MeniscusRecoveryCurvePoint[] {
  return idleTimes_us.map((t) => {
    const res = evaluateMeniscusLatency({ ...baseInput, idleTime_us: t }, profile);
    return {
      idleTime_us: t,
      volumeBiasPct: res.volumeBiasPct,
      volumeLowPct: res.volumeDeviationIntervalPct[0],
      volumeHighPct: res.volumeDeviationIntervalPct[1],
      velocityBiasPct: res.velocityBiasPct,
      velocityLowPct: res.velocityDeviationIntervalPct[0],
      velocityHighPct: res.velocityDeviationIntervalPct[1],
      oscillationEnvelope: res.oscillationEnvelope,
      refillResidual: res.refillResidual,
      riskTier: res.riskTier
    };
  });
}
