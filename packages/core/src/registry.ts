import { BUILTIN_PRESETS, SYNTHETIC_CALIBRATION_CSV } from "./presets.js";
import { DEFAULT_HEAD_PROFILES, getHeadProfileById } from "./profiles.js";
import type {
  BuiltinPreset,
  CalibrationDatasetKind,
  CalibrationDatasetPlugin,
  CodecPlugin,
  CrosstalkOverridePlugin,
  DrcRulePlugin,
  FluidicsWindowOverridePlugin,
  FrequencyResponsePriorPlugin,
  HeadProfile,
  HeadProfileOverride,
  InkWavePluginPack,
  MeniscusLatencyOverridePlugin,
  ParameterProvenance,
  PhysicsPlugin,
  ProvenanceLevel
} from "./types.js";

export type { CodecPlugin, DrcRulePlugin, InkWavePluginPack, PhysicsPlugin };

const VALID_PROVENANCE_LEVELS = new Set<ProvenanceLevel>([
  "official_spec",
  "literature",
  "measured",
  "textbook",
  "assumption"
]);

const VALID_DATASET_KINDS = new Set<CalibrationDatasetKind>([
  "time-domain",
  "frequency-response"
]);

const ISO_DATE_RE = /^\d{4}-\d{2}(?:-\d{2})?$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function scanPrototypePollution(
  value: unknown,
  path: string,
  errors: string[],
  seen = new Set<unknown>()
): void {
  if (!value || typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item, idx) => scanPrototypePollution(item, `${path}[${idx}]`, errors, seen));
    return;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) {
      errors.push(`Forbidden key '${key}' at ${path}`);
      continue;
    }
    scanPrototypePollution(
      (value as Record<string, unknown>)[key],
      path ? `${path}.${key}` : key,
      errors,
      seen
    );
  }
}

function validateFiniteNumber(
  value: unknown,
  path: string,
  errors: string[],
  opts?: { gt?: number; min?: number; max?: number }
): boolean {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    errors.push(`'${path}' must be a finite number`);
    return false;
  }
  if (opts?.gt !== undefined && value <= opts.gt) {
    errors.push(`'${path}' must be > ${opts.gt}`);
    return false;
  }
  if (opts?.min !== undefined && value < opts.min) {
    errors.push(`'${path}' must be >= ${opts.min}`);
    return false;
  }
  if (opts?.max !== undefined && value > opts.max) {
    errors.push(`'${path}' must be <= ${opts.max}`);
    return false;
  }
  return true;
}

function validateBoundsPair(
  value: unknown,
  path: string,
  errors: string[],
  opts?: { gt?: number; maxUpper?: number }
): boolean {
  if (!Array.isArray(value) || value.length !== 2) {
    errors.push(`'${path}' must be a [min, max] 2-element array`);
    return false;
  }
  const ok0 = validateFiniteNumber(value[0], `${path}[0]`, errors, { gt: opts?.gt });
  const ok1 = validateFiniteNumber(value[1], `${path}[1]`, errors, {
    gt: opts?.gt,
    max: opts?.maxUpper
  });
  if (ok0 && ok1 && (value[0] as number) > (value[1] as number)) {
    errors.push(`'${path}' bounds are inverted (${value[0]} > ${value[1]})`);
    return false;
  }
  return ok0 && ok1;
}

function validateProvenance(value: unknown, path: string, errors: string[]): boolean {
  if (!isPlainObject(value)) {
    errors.push(`'${path}' must be a ParameterProvenance object`);
    return false;
  }
  let ok = true;
  if (
    typeof value.level !== "string" ||
    !VALID_PROVENANCE_LEVELS.has(value.level as ProvenanceLevel)
  ) {
    errors.push(
      `'${path}.level' must be one of official_spec | literature | measured | textbook | assumption`
    );
    ok = false;
  }
  if (typeof value.source !== "string" || value.source.trim().length === 0) {
    errors.push(`'${path}.source' must be a non-empty string`);
    ok = false;
  }
  if (typeof value.date !== "string" || !ISO_DATE_RE.test(value.date.trim())) {
    errors.push(`'${path}.date' must be a valid ISO date (YYYY-MM or YYYY-MM-DD)`);
    ok = false;
  }
  return ok;
}

function validateProvenanceRecord(value: unknown, path: string, errors: string[]): void {
  if (!isPlainObject(value)) {
    errors.push(`'${path}' must be an object mapping parameter keys to ParameterProvenance`);
    return;
  }
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    validateProvenance(v, `${path}.${k}`, errors);
  }
}

function validateApplicability(value: unknown, path: string, errors: string[]): void {
  if (value === undefined || typeof value === "string") return;
  if (!isPlainObject(value)) {
    errors.push(`'${path}' must be a string or ApplicabilityDomain object`);
    return;
  }
  if (typeof value.description !== "string" || value.description.trim().length === 0) {
    errors.push(`'${path}.description' must be a non-empty string`);
  }
  if (!isPlainObject(value.bounds)) {
    errors.push(`'${path}.bounds' must be an object of [min, max] bounds`);
  } else {
    for (const [k, pair] of Object.entries(value.bounds)) {
      validateBoundsPair(pair, `${path}.bounds.${k}`, errors);
    }
  }
  if (
    value.outOfDomainBehavior !== "warn" &&
    value.outOfDomainBehavior !== "clamp-and-warn"
  ) {
    errors.push(`'${path}.outOfDomainBehavior' must be 'warn' or 'clamp-and-warn'`);
  }
}

function validatePhysicsBlock(value: unknown, path: string, errors: string[]): void {
  if (!isPlainObject(value)) {
    errors.push(`'${path}' must be an object`);
    return;
  }
  if (
    value.engine !== undefined &&
    value.engine !== "bogy-talke-1d" &&
    value.engine !== "lem-helmholtz" &&
    value.engine !== "nce-viscothermal-1d" &&
    value.engine !== "spice-ladder"
  ) {
    errors.push(
      `'${path}.engine' must be 'bogy-talke-1d', 'lem-helmholtz', 'nce-viscothermal-1d', or 'spice-ladder'`
    );
  }
  if (value.dt_us !== undefined) {
    validateFiniteNumber(value.dt_us, `${path}.dt_us`, errors, { gt: 0 });
  }
  if (value.bogyTalke !== undefined) {
    if (!isPlainObject(value.bogyTalke)) {
      errors.push(`'${path}.bogyTalke' must be an object`);
    } else {
      const bt = value.bogyTalke;
      if (bt.t_a_us !== undefined) validateFiniteNumber(bt.t_a_us, `${path}.bogyTalke.t_a_us`, errors, { gt: 0 });
      if (bt.r_ref !== undefined) validateFiniteNumber(bt.r_ref, `${path}.bogyTalke.r_ref`, errors, { gt: 0, max: 1 });
      if (bt.p_cap_v !== undefined) validateFiniteNumber(bt.p_cap_v, `${path}.bogyTalke.p_cap_v`, errors, { min: 0 });
      if (bt.tau_n_us !== undefined) validateFiniteNumber(bt.tau_n_us, `${path}.bogyTalke.tau_n_us`, errors, { gt: 0 });
      if (bt.tau_r_us !== undefined) validateFiniteNumber(bt.tau_r_us, `${path}.bogyTalke.tau_r_us`, errors, { gt: 0 });
      if (bt.volume_scale_pl_per_v_us !== undefined) {
        validateFiniteNumber(bt.volume_scale_pl_per_v_us, `${path}.bogyTalke.volume_scale_pl_per_v_us`, errors, { gt: 0 });
      }
      if (bt.nozzle_diameter_um !== undefined) {
        validateFiniteNumber(bt.nozzle_diameter_um, `${path}.bogyTalke.nozzle_diameter_um`, errors, { gt: 0 });
      }
      if (bt.velocity_efficiency !== undefined) {
        validateFiniteNumber(bt.velocity_efficiency, `${path}.bogyTalke.velocity_efficiency`, errors, { gt: 0, max: 2 });
      }
    }
  }
  if (value.lem !== undefined) {
    if (!isPlainObject(value.lem)) {
      errors.push(`'${path}.lem' must be an object`);
    } else {
      const lem = value.lem;
      if (lem.f_res_khz !== undefined) validateFiniteNumber(lem.f_res_khz, `${path}.lem.f_res_khz`, errors, { gt: 0 });
      if (lem.zeta !== undefined) validateFiniteNumber(lem.zeta, `${path}.lem.zeta`, errors, { gt: 0 });
      if (lem.gain !== undefined) validateFiniteNumber(lem.gain, `${path}.lem.gain`, errors, { gt: 0 });
      if (lem.p_cap_v !== undefined) validateFiniteNumber(lem.p_cap_v, `${path}.lem.p_cap_v`, errors, { min: 0 });
      if (lem.tau_n_us !== undefined) validateFiniteNumber(lem.tau_n_us, `${path}.lem.tau_n_us`, errors, { gt: 0 });
      if (lem.volume_scale_pl_per_v_us !== undefined) {
        validateFiniteNumber(lem.volume_scale_pl_per_v_us, `${path}.lem.volume_scale_pl_per_v_us`, errors, { gt: 0 });
      }
      if (lem.nozzle_diameter_um !== undefined) {
        validateFiniteNumber(lem.nozzle_diameter_um, `${path}.lem.nozzle_diameter_um`, errors, { gt: 0 });
      }
      if (lem.velocity_efficiency !== undefined) {
        validateFiniteNumber(lem.velocity_efficiency, `${path}.lem.velocity_efficiency`, errors, { gt: 0, max: 2 });
      }
    }
  }
  if (value.nceViscothermal !== undefined && !isPlainObject(value.nceViscothermal)) {
    errors.push(`'${path}.nceViscothermal' must be an object`);
  }
  if (value.spiceLadder !== undefined && !isPlainObject(value.spiceLadder)) {
    errors.push(`'${path}.spiceLadder' must be an object`);
  }
}

function validateConstraintFields(obj: Record<string, unknown>, path: string, errors: string[]): void {
  const hasMin = obj.vMin_v !== undefined;
  const hasMax = obj.vMax_v !== undefined;
  const minOk = hasMin ? validateFiniteNumber(obj.vMin_v, `${path}.vMin_v`, errors) : false;
  const maxOk = hasMax ? validateFiniteNumber(obj.vMax_v, `${path}.vMax_v`, errors) : false;
  if (minOk && maxOk && (obj.vMin_v as number) > (obj.vMax_v as number)) {
    errors.push(`'${path}.vMin_v' must be <= '${path}.vMax_v'`);
  }
  if (obj.maxSlew_v_per_us !== undefined) {
    validateFiniteNumber(obj.maxSlew_v_per_us, `${path}.maxSlew_v_per_us`, errors, { gt: 0 });
  }
  if (obj.minSegment_us !== undefined) {
    validateFiniteNumber(obj.minSegment_us, `${path}.minSegment_us`, errors, { gt: 0 });
  }
  if (obj.capacitance_nf !== undefined) {
    validateFiniteNumber(obj.capacitance_nf, `${path}.capacitance_nf`, errors, { gt: 0 });
  }
  if (obj.phaseCount !== undefined) {
    validateFiniteNumber(obj.phaseCount, `${path}.phaseCount`, errors, { min: 1 });
  }
  if (obj.maxTotalEdges !== undefined) {
    validateFiniteNumber(obj.maxTotalEdges, `${path}.maxTotalEdges`, errors, { min: 1 });
  }
  if (obj.minMarginSamples !== undefined) {
    validateFiniteNumber(obj.minMarginSamples, `${path}.minMarginSamples`, errors, { min: 0 });
  }
  if (obj.nominalDropClass_pl !== undefined) {
    validateFiniteNumber(obj.nominalDropClass_pl, `${path}.nominalDropClass_pl`, errors, { gt: 0 });
  }
  if (obj.nozzleDiameter_um !== undefined) {
    validateFiniteNumber(obj.nozzleDiameter_um, `${path}.nozzleDiameter_um`, errors, { gt: 0 });
  }
  if (obj.defaultTargetDpi !== undefined) {
    validateFiniteNumber(obj.defaultTargetDpi, `${path}.defaultTargetDpi`, errors, { gt: 0 });
  }
  if (obj.offChannelWarnRatio !== undefined) {
    validateFiniteNumber(obj.offChannelWarnRatio, `${path}.offChannelWarnRatio`, errors, {
      gt: 0,
      max: 1
    });
  }
}

export interface InkWaveRegistry {
  codecs: Map<string, CodecPlugin>;
  physicsModels: Map<string, PhysicsPlugin>;
  drcRules: DrcRulePlugin[];
  headProfiles: Map<string, HeadProfile>;
  presets: Map<string, BuiltinPreset>;
  calibrationDatasets: Map<string, CalibrationDatasetPlugin>;
  crosstalkOverrides: Map<string, CrosstalkOverridePlugin>;
  meniscusLatencyOverrides: Map<string, MeniscusLatencyOverridePlugin>;
  frequencyResponsePriors: Map<string, FrequencyResponsePriorPlugin>;
  fluidicsOverrides: Map<string, FluidicsWindowOverridePlugin>;
  pluginPacks: Map<string, InkWavePluginPack>;
  registerCodec: (plugin: CodecPlugin) => void;
  registerPhysicsModel: (plugin: PhysicsPlugin) => void;
  registerDrcRule: (rule: DrcRulePlugin) => void;
  registerHeadProfile: (profile: HeadProfile) => void;
  registerPreset: (preset: BuiltinPreset) => void;
  registerCalibrationDataset: (dataset: CalibrationDatasetPlugin) => void;
  registerPluginPack: (pack: InkWavePluginPack) => void;
  unregisterPluginPack: (packId: string) => boolean;
  listPluginPacks: () => InkWavePluginPack[];
  getHeadProfile: (id?: string) => HeadProfile;
  getAllHeadProfiles: () => HeadProfile[];
  getAllPresets: () => BuiltinPreset[];
  getAllCalibrationDatasets: () => CalibrationDatasetPlugin[];
  getCalibrationDatasets: (kind?: CalibrationDatasetKind) => CalibrationDatasetPlugin[];
  getCrosstalkOverride: (profileId?: string) => CrosstalkOverridePlugin | undefined;
  getMeniscusLatencyOverride: (profileId?: string) => MeniscusLatencyOverridePlugin | undefined;
  getFrequencyResponsePrior: (profileId?: string) => FrequencyResponsePriorPlugin | undefined;
  getFluidicsOverride: (profileId?: string) => FluidicsWindowOverridePlugin | undefined;
}

export function validatePluginPack(raw: unknown): {
  ok: boolean;
  pack?: InkWavePluginPack;
  errors: string[];
} {
  const errors: string[] = [];
  if (!isPlainObject(raw)) {
    return { ok: false, errors: ["Plugin pack must be a JSON object"] };
  }

  scanPrototypePollution(raw, "pack", errors);

  if (raw.schemaVersion !== undefined && raw.schemaVersion !== "1.0" && raw.schemaVersion !== "2.0") {
    errors.push("'schemaVersion' must be '1.0' or '2.0'");
  }
  if (typeof raw.id !== "string" || raw.id.trim().length === 0) {
    errors.push("Plugin pack requires a non-empty string 'id'");
  }
  if (typeof raw.name !== "string" || raw.name.trim().length === 0) {
    errors.push("Plugin pack requires a non-empty string 'name'");
  }

  if (raw.headProfiles !== undefined) {
    if (!Array.isArray(raw.headProfiles)) {
      errors.push("'headProfiles' must be an array");
    } else {
      raw.headProfiles.forEach((p, idx) => {
        if (!isPlainObject(p) || typeof p.id !== "string" || p.id.trim().length === 0) {
          errors.push(`headProfiles[${idx}] must be an object with non-empty string 'id'`);
          return;
        }
        validateConstraintFields(p, `headProfiles[${idx}]`, errors);
        if (p.defaultPhysics !== undefined) {
          validatePhysicsBlock(p.defaultPhysics, `headProfiles[${idx}].defaultPhysics`, errors);
        }
        if (p.provenanceDefault !== undefined) {
          validateProvenance(p.provenanceDefault, `headProfiles[${idx}].provenanceDefault`, errors);
        }
        if (p.provenance !== undefined) {
          validateProvenanceRecord(p.provenance, `headProfiles[${idx}].provenance`, errors);
        }
      });
    }
  }

  if (raw.headProfileOverrides !== undefined) {
    if (!Array.isArray(raw.headProfileOverrides)) {
      errors.push("'headProfileOverrides' must be an array");
    } else {
      raw.headProfileOverrides.forEach((ov, idx) => {
        if (!isPlainObject(ov) || typeof ov.targetProfileId !== "string" || !ov.targetProfileId.trim()) {
          errors.push(`headProfileOverrides[${idx}] requires non-empty string 'targetProfileId'`);
          return;
        }
        if (ov.constraints !== undefined) {
          if (!isPlainObject(ov.constraints)) {
            errors.push(`headProfileOverrides[${idx}].constraints must be an object`);
          } else {
            validateConstraintFields(ov.constraints, `headProfileOverrides[${idx}].constraints`, errors);
          }
        }
        if (ov.defaultPhysics !== undefined) {
          validatePhysicsBlock(ov.defaultPhysics, `headProfileOverrides[${idx}].defaultPhysics`, errors);
        }
        if (ov.provenance !== undefined) {
          validateProvenanceRecord(ov.provenance, `headProfileOverrides[${idx}].provenance`, errors);
        }
      });
    }
  }

  if (raw.presets !== undefined) {
    if (!Array.isArray(raw.presets)) {
      errors.push("'presets' must be an array");
    } else {
      raw.presets.forEach((p, idx) => {
        const pr = p as Partial<BuiltinPreset>;
        if (!isPlainObject(p) || typeof pr.id !== "string" || typeof pr.json5 !== "string") {
          errors.push(`presets[${idx}] must have string 'id' and 'json5'`);
        }
      });
    }
  }

  if (raw.calibrationDatasets !== undefined) {
    if (!Array.isArray(raw.calibrationDatasets)) {
      errors.push("'calibrationDatasets' must be an array");
    } else {
      raw.calibrationDatasets.forEach((d, idx) => {
        if (!isPlainObject(d) || typeof d.id !== "string" || typeof d.csv !== "string") {
          errors.push(`calibrationDatasets[${idx}] must have string 'id' and 'csv'`);
          return;
        }
        if (d.kind !== undefined && !VALID_DATASET_KINDS.has(d.kind as CalibrationDatasetKind)) {
          errors.push(`calibrationDatasets[${idx}].kind must be 'time-domain' or 'frequency-response'`);
        }
        if (d.provenance !== undefined) {
          validateProvenance(d.provenance, `calibrationDatasets[${idx}].provenance`, errors);
        }
      });
    }
  }

  if (raw.crosstalkOverrides !== undefined) {
    if (!Array.isArray(raw.crosstalkOverrides)) {
      errors.push("'crosstalkOverrides' must be an array");
    } else {
      raw.crosstalkOverrides.forEach((item, idx) => {
        const base = `crosstalkOverrides[${idx}]`;
        if (!isPlainObject(item) || typeof item.id !== "string" || !item.id.trim()) {
          errors.push(`${base} requires non-empty string 'id'`);
          return;
        }
        if (item.phaseCount !== undefined) {
          validateFiniteNumber(item.phaseCount, `${base}.phaseCount`, errors, { min: 1 });
        }
        if (!Array.isArray(item.weights) || item.weights.length === 0) {
          errors.push(`${base}.weights must be a non-empty array`);
        } else {
          item.weights.forEach((w, wi) => {
            const wp = `${base}.weights[${wi}]`;
            if (!isPlainObject(w)) {
              errors.push(`${wp} must be an object`);
              return;
            }
            validateFiniteNumber(w.deltaNozzle, `${wp}.deltaNozzle`, errors);
            validateFiniteNumber(w.deltaCycle, `${wp}.deltaCycle`, errors, { min: 0 });
            validateFiniteNumber(w.weightVel, `${wp}.weightVel`, errors);
            validateFiniteNumber(w.weightVol, `${wp}.weightVol`, errors);
          });
        }
        if (item.doseWarnPct !== undefined) {
          validateFiniteNumber(item.doseWarnPct, `${base}.doseWarnPct`, errors, { gt: 0 });
        }
        if (item.doseErrorPct !== undefined) {
          validateFiniteNumber(item.doseErrorPct, `${base}.doseErrorPct`, errors, { gt: 0 });
        }
        if (item.velocityWarnPct !== undefined) {
          validateFiniteNumber(item.velocityWarnPct, `${base}.velocityWarnPct`, errors, { gt: 0 });
        }
        validateProvenance(item.provenance, `${base}.provenance`, errors);
        validateApplicability(item.applicability, `${base}.applicability`, errors);
      });
    }
  }

  if (raw.meniscusLatencyOverrides !== undefined) {
    if (!Array.isArray(raw.meniscusLatencyOverrides)) {
      errors.push("'meniscusLatencyOverrides' must be an array");
    } else {
      raw.meniscusLatencyOverrides.forEach((item, idx) => {
        const base = `meniscusLatencyOverrides[${idx}]`;
        if (!isPlainObject(item) || typeof item.id !== "string" || !item.id.trim()) {
          errors.push(`${base} requires non-empty string 'id'`);
          return;
        }
        if (!isPlainObject(item.coefficients) || Object.keys(item.coefficients).length === 0) {
          errors.push(`${base}.coefficients must be a non-empty object`);
        } else {
          for (const [k, v] of Object.entries(item.coefficients)) {
            if (v === undefined) continue;
            validateFiniteNumber(v, `${base}.coefficients.${k}`, errors, { min: 0 });
          }
        }
        validateProvenance(item.provenance, `${base}.provenance`, errors);
        if (item.parameterProvenance !== undefined) {
          validateProvenanceRecord(item.parameterProvenance, `${base}.parameterProvenance`, errors);
        }
        validateApplicability(item.applicability, `${base}.applicability`, errors);
      });
    }
  }

  if (raw.frequencyResponsePriors !== undefined) {
    if (!Array.isArray(raw.frequencyResponsePriors)) {
      errors.push("'frequencyResponsePriors' must be an array");
    } else {
      raw.frequencyResponsePriors.forEach((item, idx) => {
        const base = `frequencyResponsePriors[${idx}]`;
        if (!isPlainObject(item) || typeof item.id !== "string" || !item.id.trim()) {
          errors.push(`${base} requires non-empty string 'id'`);
          return;
        }
        validateFiniteNumber(item.f_h_khz, `${base}.f_h_khz`, errors, { gt: 0 });
        validateFiniteNumber(item.q_factor, `${base}.q_factor`, errors, { gt: 0.5 });
        if (item.subdropCount !== undefined) {
          validateFiniteNumber(item.subdropCount, `${base}.subdropCount`, errors, { min: 1 });
        }
        if (item.fitBounds !== undefined) {
          if (!isPlainObject(item.fitBounds)) {
            errors.push(`${base}.fitBounds must be an object`);
          } else {
            if (item.fitBounds.f_h_khz !== undefined) {
              validateBoundsPair(item.fitBounds.f_h_khz, `${base}.fitBounds.f_h_khz`, errors, {
                gt: 0
              });
            }
            if (item.fitBounds.q_factor !== undefined) {
              validateBoundsPair(item.fitBounds.q_factor, `${base}.fitBounds.q_factor`, errors, {
                gt: 0.5
              });
            }
          }
        }
        if (isPlainObject(item.provenance) && "level" in item.provenance) {
          validateProvenance(item.provenance, `${base}.provenance`, errors);
        } else {
          validateProvenanceRecord(item.provenance, `${base}.provenance`, errors);
        }
        validateApplicability(item.applicability, `${base}.applicability`, errors);
      });
    }
  }

  if (raw.fluidicsOverrides !== undefined) {
    if (!Array.isArray(raw.fluidicsOverrides)) {
      errors.push("'fluidicsOverrides' must be an array");
    } else {
      raw.fluidicsOverrides.forEach((item, idx) => {
        const base = `fluidicsOverrides[${idx}]`;
        if (!isPlainObject(item) || typeof item.id !== "string" || !item.id.trim()) {
          errors.push(`${base} requires non-empty string 'id'`);
          return;
        }
        if (item.window_mbar === undefined && item.fractionOfPCap === undefined) {
          errors.push(`${base} requires 'window_mbar' or 'fractionOfPCap'`);
        }
        if (item.window_mbar !== undefined) {
          validateBoundsPair(item.window_mbar, `${base}.window_mbar`, errors, { maxUpper: 0 });
        }
        if (item.fractionOfPCap !== undefined) {
          validateBoundsPair(item.fractionOfPCap, `${base}.fractionOfPCap`, errors, { maxUpper: 0 });
        }
        if (item.clamp_mbar !== undefined) {
          validateBoundsPair(item.clamp_mbar, `${base}.clamp_mbar`, errors, { maxUpper: 0 });
        }
        if (item.minLaplaceWarn_mbar !== undefined) {
          validateFiniteNumber(item.minLaplaceWarn_mbar, `${base}.minLaplaceWarn_mbar`, errors, {
            gt: 0
          });
        }
        validateProvenance(item.provenance, `${base}.provenance`, errors);
        validateApplicability(item.applicability, `${base}.applicability`, errors);
      });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, pack: raw as unknown as InkWavePluginPack, errors: [] };
}

function applyHeadProfileOverride(base: HeadProfile, ov: HeadProfileOverride): HeadProfile {
  const merged: HeadProfile = structuredClone(base);
  if (ov.name !== undefined) merged.name = ov.name;
  if (ov.nameZh !== undefined) merged.nameZh = ov.nameZh;
  if (ov.constraints) {
    Object.assign(merged, ov.constraints);
  }
  if (ov.defaultPhysics) {
    merged.defaultPhysics = {
      ...merged.defaultPhysics,
      ...(ov.defaultPhysics.engine !== undefined ? { engine: ov.defaultPhysics.engine } : {}),
      ...(ov.defaultPhysics.dt_us !== undefined ? { dt_us: ov.defaultPhysics.dt_us } : {}),
      ...(ov.defaultPhysics.bogyTalke
        ? {
            bogyTalke: {
              ...(merged.defaultPhysics.bogyTalke ?? {
                t_a_us: 2.2,
                r_ref: 0.72,
                p_cap_v: 15,
                tau_n_us: 0.45,
                tau_r_us: 0.12
              }),
              ...ov.defaultPhysics.bogyTalke
            }
          }
        : {}),
      ...(ov.defaultPhysics.lem
        ? {
            lem: {
              ...(merged.defaultPhysics.lem ?? {
                f_res_khz: 180,
                zeta: 0.18,
                gain: 1.6,
                p_cap_v: 15,
                tau_n_us: 0.45
              }),
              ...ov.defaultPhysics.lem
            }
          }
        : {})
    };
  }
  if (ov.provenance) {
    merged.provenance = {
      ...(merged.provenance ?? {}),
      ...structuredClone(ov.provenance)
    };
  }
  return merged;
}

function resolveProfileScopedOverride<T extends { headProfileId?: string }>(
  map: Map<string, T>,
  profileId?: string
): T | undefined {
  let exactMatch: T | undefined;
  let globalFallback: T | undefined;
  for (const entry of map.values()) {
    if (profileId && entry.headProfileId === profileId) {
      exactMatch = entry;
    } else if (!entry.headProfileId) {
      globalFallback = entry;
    }
  }
  return exactMatch ?? globalFallback;
}

const BUILTIN_CALIBRATION_DATASET: CalibrationDatasetPlugin = {
  id: "synthetic-demo-12pt",
  name: "Synthetic 12-Point Calibration Demo",
  nameZh: "内置 12 点纯合成声学标定数据",
  description: "Clean-room textbook (voltage, dwell, drop volume) calibration benchmark.",
  kind: "time-domain",
  csv: SYNTHETIC_CALIBRATION_CSV,
  defaultPresetId: "calibration-sandbox",
  provenance: {
    level: "textbook",
    source: "Synthetic 12-point (voltage, dwell, drop volume) clean-room calibration benchmark",
    date: "2026-12-29"
  }
};

export function createRegistry(): InkWaveRegistry {
  // Public live maps/arrays (mutated in-place on rebuild so held references remain valid)
  const codecs = new Map<string, CodecPlugin>();
  const physicsModels = new Map<string, PhysicsPlugin>();
  const drcRules: DrcRulePlugin[] = [];
  const headProfiles = new Map<string, HeadProfile>();
  const presets = new Map<string, BuiltinPreset>();
  const calibrationDatasets = new Map<string, CalibrationDatasetPlugin>();
  const crosstalkOverrides = new Map<string, CrosstalkOverridePlugin>();
  const meniscusLatencyOverrides = new Map<string, MeniscusLatencyOverridePlugin>();
  const frequencyResponsePriors = new Map<string, FrequencyResponsePriorPlugin>();
  const fluidicsOverrides = new Map<string, FluidicsWindowOverridePlugin>();
  const pluginPacks = new Map<string, InkWavePluginPack>();

  // Direct registrations (outside pluginPacks) preserved across pack rebuilds
  const directCodecs = new Map<string, CodecPlugin>();
  const directPhysicsModels = new Map<string, PhysicsPlugin>();
  const directDrcRules: DrcRulePlugin[] = [];
  const directHeadProfiles = new Map<string, HeadProfile>();
  const directPresets = new Map<string, BuiltinPreset>();
  const directCalibrationDatasets = new Map<string, CalibrationDatasetPlugin>();

  const rebuild = () => {
    codecs.clear();
    physicsModels.clear();
    drcRules.length = 0;
    headProfiles.clear();
    presets.clear();
    calibrationDatasets.clear();
    crosstalkOverrides.clear();
    meniscusLatencyOverrides.clear();
    frequencyResponsePriors.clear();
    fluidicsOverrides.clear();

    // 1. Immutable built-in baseline
    for (const p of DEFAULT_HEAD_PROFILES) {
      headProfiles.set(p.id, structuredClone(p));
    }
    for (const preset of BUILTIN_PRESETS) {
      presets.set(preset.id, { ...preset });
    }
    calibrationDatasets.set(BUILTIN_CALIBRATION_DATASET.id, { ...BUILTIN_CALIBRATION_DATASET });

    // 2. Direct programmatic registrations
    for (const [id, c] of directCodecs) codecs.set(id, c);
    for (const [id, m] of directPhysicsModels) physicsModels.set(id, m);
    for (const r of directDrcRules) drcRules.push(r);
    for (const [id, p] of directHeadProfiles) headProfiles.set(id, structuredClone(p));
    for (const [id, pr] of directPresets) presets.set(id, { ...pr });
    for (const [id, ds] of directCalibrationDatasets) calibrationDatasets.set(id, { ...ds });

    // 3. Replay ordered plugin packs deterministically
    for (const pack of pluginPacks.values()) {
      if (pack.headProfiles) {
        for (const p of pack.headProfiles) {
          headProfiles.set(p.id, structuredClone(p));
        }
      }
      if (pack.headProfileOverrides) {
        for (const ov of pack.headProfileOverrides) {
          const base = headProfiles.get(ov.targetProfileId);
          if (base) {
            headProfiles.set(ov.targetProfileId, applyHeadProfileOverride(base, ov));
          }
        }
      }
      if (pack.presets) {
        for (const pr of pack.presets) presets.set(pr.id, { ...pr });
      }
      if (pack.calibrationDatasets) {
        for (const ds of pack.calibrationDatasets) {
          calibrationDatasets.set(ds.id, { ...ds });
        }
      }
      if (pack.crosstalkOverrides) {
        for (const ov of pack.crosstalkOverrides) {
          crosstalkOverrides.set(ov.id, structuredClone(ov));
        }
      }
      if (pack.meniscusLatencyOverrides) {
        for (const ov of pack.meniscusLatencyOverrides) {
          meniscusLatencyOverrides.set(ov.id, structuredClone(ov));
        }
      }
      if (pack.frequencyResponsePriors) {
        for (const prior of pack.frequencyResponsePriors) {
          frequencyResponsePriors.set(prior.id, structuredClone(prior));
        }
      }
      if (pack.fluidicsOverrides) {
        for (const ov of pack.fluidicsOverrides) {
          fluidicsOverrides.set(ov.id, structuredClone(ov));
        }
      }
      if (pack.codecs) {
        for (const c of pack.codecs) codecs.set(c.id, c);
      }
      if (pack.physicsModels) {
        for (const m of pack.physicsModels) physicsModels.set(m.id, m);
      }
      if (pack.drcRules) {
        for (const rule of pack.drcRules) drcRules.push(rule);
      }
    }
  };

  rebuild();

  const registry: InkWaveRegistry = {
    codecs,
    physicsModels,
    drcRules,
    headProfiles,
    presets,
    calibrationDatasets,
    crosstalkOverrides,
    meniscusLatencyOverrides,
    frequencyResponsePriors,
    fluidicsOverrides,
    pluginPacks,
    registerCodec(plugin) {
      directCodecs.set(plugin.id, plugin);
      rebuild();
    },
    registerPhysicsModel(plugin) {
      directPhysicsModels.set(plugin.id, plugin);
      rebuild();
    },
    registerDrcRule(rule) {
      directDrcRules.push(rule);
      rebuild();
    },
    registerHeadProfile(profile) {
      directHeadProfiles.set(profile.id, structuredClone(profile));
      rebuild();
    },
    registerPreset(preset) {
      directPresets.set(preset.id, { ...preset });
      rebuild();
    },
    registerCalibrationDataset(dataset) {
      directCalibrationDatasets.set(dataset.id, { ...dataset });
      rebuild();
    },
    registerPluginPack(pack) {
      const check = validatePluginPack(pack);
      if (!check.ok) {
        throw new Error(`Invalid InkWavePluginPack: ${check.errors.join("; ")}`);
      }
      if (pluginPacks.has(pack.id)) {
        pluginPacks.delete(pack.id);
      }
      pluginPacks.set(pack.id, pack);
      rebuild();
    },
    unregisterPluginPack(packId) {
      if (!pluginPacks.has(packId)) return false;
      pluginPacks.delete(packId);
      rebuild();
      return true;
    },
    listPluginPacks() {
      return Array.from(pluginPacks.values());
    },
    getHeadProfile(id) {
      if (id && headProfiles.has(id)) {
        return headProfiles.get(id)!;
      }
      if (id === "generic-shared-wall-fine" && headProfiles.has("generic-shear-sharedwall")) {
        return headProfiles.get("generic-shear-sharedwall")!;
      }
      const fallback = getHeadProfileById(id, Array.from(headProfiles.values()));
      return headProfiles.get(fallback.id) ?? fallback;
    },
    getAllHeadProfiles() {
      return Array.from(headProfiles.values());
    },
    getAllPresets() {
      return Array.from(presets.values());
    },
    getAllCalibrationDatasets() {
      return Array.from(calibrationDatasets.values());
    },
    getCalibrationDatasets(kind) {
      const all = Array.from(calibrationDatasets.values());
      if (!kind) return all;
      return all.filter((ds) => (ds.kind ?? "time-domain") === kind);
    },
    getCrosstalkOverride(profileId) {
      return resolveProfileScopedOverride(crosstalkOverrides, profileId);
    },
    getMeniscusLatencyOverride(profileId) {
      return resolveProfileScopedOverride(meniscusLatencyOverrides, profileId);
    },
    getFrequencyResponsePrior(profileId) {
      return resolveProfileScopedOverride(frequencyResponsePriors, profileId);
    },
    getFluidicsOverride(profileId) {
      return resolveProfileScopedOverride(fluidicsOverrides, profileId);
    }
  };

  return registry;
}
