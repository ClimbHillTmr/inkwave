import type {
  ApplicabilityDomain,
  CrosstalkDominantSource,
  CrosstalkEvalInput,
  CrosstalkEvalResult,
  CrosstalkModelConfig,
  CrosstalkNeighborActivity,
  CrosstalkNeighborKind,
  CrosstalkOverridePlugin,
  CrosstalkWeightEntry,
  ParameterProvenance
} from "../types.js";

/**
 * Phase-neighbor linear superposition crosstalk model for piezo DoD printheads.
 *
 * Literature basis:
 *   W. Voit, N. Jackson, K. Preckel, S. Iqbal, I. Reinhold, and W. Zapka,
 *   "Evaluation of Crosstalk Effects in Inkjet Printing with Xaar 1001",
 *   Proc. IS&T NIP27 / Digital Fabrication 2011, pp. 97–100 (2011).
 *
 * Key physical hierarchy (Voit et al., 2011):
 *   1. In multi-phase shared-wall architectures (phaseCount P >= 2, e.g., 3-phase),
 *      the dominant crosstalk source is the nearest same-phase neighbor (Δn = ±P),
 *      NOT the physically adjacent nozzle (Δn = ±1, which fires in a different phase).
 *   2. Simultaneous firing of nearest same-phase neighbors predominantly reduces drop
 *      velocity and alters dose, causing substrate dot landing error Δs.
 *   3. Linear superposition of spatiotemporal weight factors predicts complex pattern
 *      landing errors within <4% of physical measurement when weights are calibrated to
 *      the target printhead, ink, and firing frequency.
 *
 * Built-in default weights are strictly uncalibrated synthetic `assumption` placeholders.
 * Inject measured head-specific weight matrices via InkWavePluginPack.crosstalkOverrides.
 */

const DEFAULT_DATE = "2026-12-29";

export const DEFAULT_CROSSTALK_PROVENANCE: ParameterProvenance = {
  level: "assumption",
  source:
    "Synthetic phase-neighbor linear-superposition placeholders structured after Voit et al., IS&T NIP27 (2011), pp. 97–100",
  date: DEFAULT_DATE,
  applicability:
    "Linear acoustic/fluidic crosstalk regime (|Δv/v0| <= 25%, v_eff > 0.5*v0); qualitative until measured weights are injected via InkWavePluginPack",
  notes:
    "Nearest same-phase weights (Δn = ±P) dominate physically adjacent weights (Δn = ±1) for P > 1 per Voit (2011). Replace with measured weights for quantitative landing-error prediction (<4% accuracy).",
  uncertain: true
};

export const DEFAULT_CROSSTALK_APPLICABILITY: ApplicabilityDomain = {
  description:
    "Linear superposition crosstalk regime (Voit et al., NIP27 2011): valid for moderate perturbations below air-ingestion or cavitation limits",
  bounds: {
    absDeltaVelocityRatio: [0, 0.25],
    absDeltaVolumeRatio: [0, 0.25],
    effectiveVelocityRatio: [0.5, 1.5]
  },
  outOfDomainBehavior: "warn"
};

export function createDefaultCrosstalkModel(phaseCount = 3): CrosstalkModelConfig {
  const P = Math.max(1, Math.round(phaseCount));
  const weights: CrosstalkWeightEntry[] = [
    // Nearest same-phase neighbors (Δn = ±P, simultaneous Δk = 0): dominant source per Voit (2011)
    { deltaNozzle: -P, deltaCycle: 0, weightVel: -0.045, weightVol: -0.03, kind: "same-phase" },
    { deltaNozzle: P, deltaCycle: 0, weightVel: -0.045, weightVol: -0.03, kind: "same-phase" },
    // Second same-phase neighbors (Δn = ±2P, Δk = 0)
    { deltaNozzle: -2 * P, deltaCycle: 0, weightVel: -0.012, weightVol: -0.008, kind: "same-phase" },
    { deltaNozzle: 2 * P, deltaCycle: 0, weightVel: -0.012, weightVol: -0.008, kind: "same-phase" },
    // Previous-cycle self & nearest same-phase temporal history (Δk = 1)
    { deltaNozzle: 0, deltaCycle: 1, weightVel: -0.01, weightVol: -0.006, kind: "temporal" },
    { deltaNozzle: -P, deltaCycle: 1, weightVel: -0.006, weightVol: -0.004, kind: "temporal" },
    { deltaNozzle: P, deltaCycle: 1, weightVel: -0.006, weightVol: -0.004, kind: "temporal" }
  ];

  // For multi-phase heads (P > 1), physically adjacent nozzles (Δn = ±1) fire in a different phase
  // and contribute ~5–6x less crosstalk than nearest same-phase neighbors.
  if (P > 1) {
    weights.push(
      { deltaNozzle: -1, deltaCycle: 0, weightVel: -0.008, weightVol: -0.005, kind: "physical-adjacent" },
      { deltaNozzle: 1, deltaCycle: 0, weightVel: -0.008, weightVol: -0.005, kind: "physical-adjacent" }
    );
  }

  return {
    id: `default-voit2011-p${P}`,
    phaseCount: P,
    weights,
    doseWarnPct: 5.0,
    doseErrorPct: 10.0,
    velocityWarnPct: 8.0,
    provenance: { ...DEFAULT_CROSSTALK_PROVENANCE },
    applicability: {
      ...DEFAULT_CROSSTALK_APPLICABILITY,
      bounds: { ...DEFAULT_CROSSTALK_APPLICABILITY.bounds }
    }
  };
}

export function resolveCrosstalkModelFromOverride(
  override: CrosstalkOverridePlugin | undefined,
  fallbackPhaseCount = 3
): CrosstalkModelConfig {
  const base = createDefaultCrosstalkModel(override?.phaseCount ?? fallbackPhaseCount);
  if (!override) return base;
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
    phaseCount: Math.max(1, Math.round(override.phaseCount ?? base.phaseCount)),
    weights: override.weights.map((w) => ({ ...w })),
    doseWarnPct: override.doseWarnPct ?? base.doseWarnPct,
    doseErrorPct: override.doseErrorPct ?? base.doseErrorPct,
    velocityWarnPct: override.velocityWarnPct ?? base.velocityWarnPct,
    provenance: { ...override.provenance },
    applicability
  };
}

function classifyWeightKind(
  entry: CrosstalkWeightEntry,
  phaseCount: number
): CrosstalkNeighborKind {
  if (entry.kind) return entry.kind;
  if (entry.deltaCycle > 0) return "temporal";
  if (entry.deltaNozzle !== 0 && entry.deltaNozzle % phaseCount === 0) return "same-phase";
  if (phaseCount > 1 && Math.abs(entry.deltaNozzle) === 1) return "physical-adjacent";
  return "other";
}

export function evaluateCrosstalkSuperposition(input: CrosstalkEvalInput): CrosstalkEvalResult {
  const phaseCount = Math.max(1, Math.round(input.model?.phaseCount ?? input.phaseCount ?? 3));
  const model = input.model ?? createDefaultCrosstalkModel(phaseCount);
  const v0 = Math.max(0, input.baselineVelocity_m_s);
  const vol0 = Math.max(0, input.baselineVolume_pl);
  const standoffMm = input.standoff_mm ?? 1.0;
  const scanSpeedMmS = input.scanSpeed_mm_s ?? 500.0;

  // Index weights by (deltaNozzle, deltaCycle)
  const weightMap = new Map<string, CrosstalkWeightEntry>();
  for (const w of model.weights) {
    const key = `${Math.round(w.deltaNozzle)}:${Math.round(w.deltaCycle)}`;
    weightMap.set(key, w);
  }

  let deltaVelRatio = 0;
  let deltaVolRatio = 0;
  let samePhaseVel = 0;
  let samePhaseVol = 0;
  let physicalAdjacentVel = 0;
  let temporalVel = 0;

  for (const nb of input.neighbors) {
    if (!Number.isFinite(nb.activity) || nb.activity <= 0) continue;
    const act = Math.min(1, Math.max(0, nb.activity));
    const dn = Math.round(nb.deltaNozzle);
    const dk = Math.max(0, Math.round(nb.deltaCycle ?? 0));
    const entry = weightMap.get(`${dn}:${dk}`);
    if (!entry) continue;

    const dv = entry.weightVel * act;
    const dvol = entry.weightVol * act;
    deltaVelRatio += dv;
    deltaVolRatio += dvol;

    const kind = classifyWeightKind(entry, model.phaseCount);
    if (kind === "same-phase") {
      samePhaseVel += dv;
      samePhaseVol += dvol;
    } else if (kind === "physical-adjacent") {
      physicalAdjacentVel += dv;
    } else if (kind === "temporal") {
      temporalVel += dv;
    }
  }

  const effectiveVelocity = v0 > 0 ? Math.max(0, v0 * (1 + deltaVelRatio)) : 0;
  const effectiveVolume = vol0 > 0 ? Math.max(0, vol0 * (1 + deltaVolRatio)) : 0;

  // Landing placement error along scan axis:
  //   Δs [µm] = u_scan [mm/s] * H [mm] * (1 / v_eff [m/s] - 1 / v0 [m/s])
  let landingErrorUm = 0;
  if (v0 > 1e-9 && effectiveVelocity > 1e-9) {
    landingErrorUm = scanSpeedMmS * standoffMm * (1 / effectiveVelocity - 1 / v0);
  }

  const absSame = Math.abs(samePhaseVel);
  const absAdj = Math.abs(physicalAdjacentVel);
  const absTemp = Math.abs(temporalVel);
  let dominantSource: CrosstalkDominantSource = "none";
  if (absSame > 1e-12 || absAdj > 1e-12 || absTemp > 1e-12) {
    if (absSame >= absAdj && absSame >= absTemp) dominantSource = "same-phase";
    else if (absAdj >= absTemp) dominantSource = "physical-adjacent";
    else dominantSource = "temporal";
  }

  const warnings: string[] = [];
  const maxAbsVelRatio = model.applicability.bounds.absDeltaVelocityRatio?.[1] ?? 0.25;
  const minEffRatio = model.applicability.bounds.effectiveVelocityRatio?.[0] ?? 0.5;
  let withinDomain = true;

  if (Math.abs(deltaVelRatio) > maxAbsVelRatio + 1e-12) {
    withinDomain = false;
    warnings.push(
      `Crosstalk velocity shift (${(deltaVelRatio * 100).toFixed(1)}%) exceeds linear superposition domain (|Δv/v0| <= ${(maxAbsVelRatio * 100).toFixed(0)}%; Voit 2011).`
    );
  }
  if (v0 > 0 && effectiveVelocity / v0 < minEffRatio) {
    withinDomain = false;
    warnings.push(
      `Effective velocity dropped below ${(minEffRatio * 100).toFixed(0)}% of baseline; non-linear jet failure or air ingestion may occur.`
    );
  }
  if (model.provenance.level === "assumption") {
    warnings.push(
      "Using uncalibrated synthetic assumption crosstalk weights; inject measured head-specific weights via InkWavePluginPack for quantitative (<4%) landing-error prediction."
    );
  }

  return {
    deltaVelocityRatio: deltaVelRatio,
    deltaVolumeRatio: deltaVolRatio,
    effectiveVelocity_m_s: effectiveVelocity,
    effectiveVolume_pl: effectiveVolume,
    deltaVelocity_m_s: effectiveVelocity - v0,
    deltaVolume_pl: effectiveVolume - vol0,
    landingError_um: landingErrorUm,
    dominantSource,
    samePhaseContributionVel: samePhaseVel,
    physicalAdjacentContributionVel: physicalAdjacentVel,
    samePhaseContributionVol: samePhaseVol,
    withinApplicabilityDomain: withinDomain,
    warnings,
    provenance: { ...model.provenance }
  };
}

export interface WorstCaseSamePhaseCrosstalkInput {
  baselineVelocity_m_s: number;
  baselineVolume_pl: number;
  phaseCount?: number;
  activityScale?: number;
  includeSecondPhaseNeighbor?: boolean;
  standoff_mm?: number;
  scanSpeed_mm_s?: number;
  model?: CrosstalkModelConfig;
}

/**
 * Evaluates simultaneous firing of nearest same-phase neighbors (Δn = ±P, Δk = 0),
 * with optional second same-phase neighbors (Δn = ±2P) for full-swath worst-case screening.
 */
export function evaluateWorstCaseSamePhaseCrosstalk(
  input: WorstCaseSamePhaseCrosstalkInput
): CrosstalkEvalResult {
  const phaseCount = Math.max(1, Math.round(input.model?.phaseCount ?? input.phaseCount ?? 3));
  const model = input.model ?? createDefaultCrosstalkModel(phaseCount);
  const act = Math.min(1, Math.max(0, input.activityScale ?? 1.0));
  const neighbors: CrosstalkNeighborActivity[] = [
    { deltaNozzle: -phaseCount, deltaCycle: 0, activity: act },
    { deltaNozzle: phaseCount, deltaCycle: 0, activity: act }
  ];
  if (input.includeSecondPhaseNeighbor) {
    neighbors.push(
      { deltaNozzle: -2 * phaseCount, deltaCycle: 0, activity: act },
      { deltaNozzle: 2 * phaseCount, deltaCycle: 0, activity: act }
    );
  }
  return evaluateCrosstalkSuperposition({
    baselineVelocity_m_s: input.baselineVelocity_m_s,
    baselineVolume_pl: input.baselineVolume_pl,
    neighbors,
    standoff_mm: input.standoff_mm,
    scanSpeed_mm_s: input.scanSpeed_mm_s,
    model,
    phaseCount
  });
}
