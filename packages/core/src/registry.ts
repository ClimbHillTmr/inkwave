import { BUILTIN_PRESETS, SYNTHETIC_CALIBRATION_CSV } from "./presets.js";
import { DEFAULT_HEAD_PROFILES } from "./profiles.js";
import type {
  BuiltinPreset,
  CalibrationDatasetPlugin,
  CodecPlugin,
  DrcRulePlugin,
  HeadProfile,
  InkWavePluginPack,
  PhysicsPlugin
} from "./types.js";

export type { CodecPlugin, DrcRulePlugin, InkWavePluginPack, PhysicsPlugin };

export interface InkWaveRegistry {
  codecs: Map<string, CodecPlugin>;
  physicsModels: Map<string, PhysicsPlugin>;
  drcRules: DrcRulePlugin[];
  headProfiles: Map<string, HeadProfile>;
  presets: Map<string, BuiltinPreset>;
  calibrationDatasets: Map<string, CalibrationDatasetPlugin>;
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
}

export function validatePluginPack(raw: unknown): {
  ok: boolean;
  pack?: InkWavePluginPack;
  errors: string[];
} {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["Plugin pack must be a JSON object"] };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== "string" || obj.id.trim().length === 0) {
    errors.push("Plugin pack requires a non-empty string 'id'");
  }
  if (typeof obj.name !== "string" || obj.name.trim().length === 0) {
    errors.push("Plugin pack requires a non-empty string 'name'");
  }
  if (obj.headProfiles !== undefined) {
    if (!Array.isArray(obj.headProfiles)) {
      errors.push("'headProfiles' must be an array");
    } else {
      obj.headProfiles.forEach((p, idx) => {
        if (!p || typeof p !== "object" || typeof (p as HeadProfile).id !== "string") {
          errors.push(`headProfiles[${idx}] must be an object with string 'id'`);
        }
      });
    }
  }
  if (obj.presets !== undefined) {
    if (!Array.isArray(obj.presets)) {
      errors.push("'presets' must be an array");
    } else {
      obj.presets.forEach((p, idx) => {
        const pr = p as Partial<BuiltinPreset>;
        if (!pr || typeof pr !== "object" || typeof pr.id !== "string" || typeof pr.json5 !== "string") {
          errors.push(`presets[${idx}] must have string 'id' and 'json5'`);
        }
      });
    }
  }
  if (obj.calibrationDatasets !== undefined) {
    if (!Array.isArray(obj.calibrationDatasets)) {
      errors.push("'calibrationDatasets' must be an array");
    } else {
      obj.calibrationDatasets.forEach((d, idx) => {
        const ds = d as Partial<CalibrationDatasetPlugin>;
        if (!ds || typeof ds !== "object" || typeof ds.id !== "string" || typeof ds.csv !== "string") {
          errors.push(`calibrationDatasets[${idx}] must have string 'id' and 'csv'`);
        }
      });
    }
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, pack: obj as unknown as InkWavePluginPack, errors: [] };
}

export function createRegistry(): InkWaveRegistry {
  const codecs = new Map<string, CodecPlugin>();
  const physicsModels = new Map<string, PhysicsPlugin>();
  const drcRules: DrcRulePlugin[] = [];
  const headProfiles = new Map<string, HeadProfile>();
  const presets = new Map<string, BuiltinPreset>();
  const calibrationDatasets = new Map<string, CalibrationDatasetPlugin>();
  const pluginPacks = new Map<string, InkWavePluginPack>();

  // Track ownership for clean unregisterPluginPack
  const packOwnedRules = new Map<string, DrcRulePlugin[]>();

  for (const p of DEFAULT_HEAD_PROFILES) {
    headProfiles.set(p.id, p);
  }
  for (const preset of BUILTIN_PRESETS) {
    presets.set(preset.id, preset);
  }
  calibrationDatasets.set("synthetic-demo-12pt", {
    id: "synthetic-demo-12pt",
    name: "Synthetic 12-Point Calibration Demo",
    nameZh: "内置 12 点纯合成声学标定数据",
    description: "Clean-room textbook (voltage, dwell, drop volume) calibration benchmark.",
    csv: SYNTHETIC_CALIBRATION_CSV,
    defaultPresetId: "calibration-sandbox"
  });

  const registry: InkWaveRegistry = {
    codecs,
    physicsModels,
    drcRules,
    headProfiles,
    presets,
    calibrationDatasets,
    pluginPacks,
    registerCodec(plugin) {
      codecs.set(plugin.id, plugin);
    },
    registerPhysicsModel(plugin) {
      physicsModels.set(plugin.id, plugin);
    },
    registerDrcRule(rule) {
      drcRules.push(rule);
    },
    registerHeadProfile(profile) {
      headProfiles.set(profile.id, profile);
    },
    registerPreset(preset) {
      presets.set(preset.id, preset);
    },
    registerCalibrationDataset(dataset) {
      calibrationDatasets.set(dataset.id, dataset);
    },
    registerPluginPack(pack) {
      const check = validatePluginPack(pack);
      if (!check.ok) {
        throw new Error(`Invalid InkWavePluginPack: ${check.errors.join("; ")}`);
      }
      if (pluginPacks.has(pack.id)) {
        registry.unregisterPluginPack(pack.id);
      }
      pluginPacks.set(pack.id, pack);
      if (pack.headProfiles) {
        for (const p of pack.headProfiles) headProfiles.set(p.id, p);
      }
      if (pack.presets) {
        for (const pr of pack.presets) presets.set(pr.id, pr);
      }
      if (pack.calibrationDatasets) {
        for (const ds of pack.calibrationDatasets) calibrationDatasets.set(ds.id, ds);
      }
      if (pack.codecs) {
        for (const c of pack.codecs) codecs.set(c.id, c);
      }
      if (pack.physicsModels) {
        for (const m of pack.physicsModels) physicsModels.set(m.id, m);
      }
      if (pack.drcRules && pack.drcRules.length > 0) {
        packOwnedRules.set(pack.id, [...pack.drcRules]);
        for (const rule of pack.drcRules) drcRules.push(rule);
      }
    },
    unregisterPluginPack(packId) {
      const existing = pluginPacks.get(packId);
      if (!existing) return false;
      pluginPacks.delete(packId);

      const builtinProfileMap = new Map(DEFAULT_HEAD_PROFILES.map((p) => [p.id, p]));
      const builtinPresetMap = new Map(BUILTIN_PRESETS.map((p) => [p.id, p]));

      if (existing.headProfiles) {
        for (const p of existing.headProfiles) {
          const fallback = builtinProfileMap.get(p.id);
          if (fallback) headProfiles.set(p.id, fallback);
          else headProfiles.delete(p.id);
        }
      }
      if (existing.presets) {
        for (const pr of existing.presets) {
          const fallback = builtinPresetMap.get(pr.id);
          if (fallback) presets.set(pr.id, fallback);
          else presets.delete(pr.id);
        }
      }
      if (existing.calibrationDatasets) {
        for (const ds of existing.calibrationDatasets) {
          if (ds.id !== "synthetic-demo-12pt") calibrationDatasets.delete(ds.id);
        }
      }
      if (existing.codecs) {
        for (const c of existing.codecs) codecs.delete(c.id);
      }
      if (existing.physicsModels) {
        for (const m of existing.physicsModels) physicsModels.delete(m.id);
      }
      const owned = packOwnedRules.get(packId);
      if (owned) {
        for (const rule of owned) {
          const idx = drcRules.indexOf(rule);
          if (idx >= 0) drcRules.splice(idx, 1);
        }
        packOwnedRules.delete(packId);
      }
      return true;
    },
    listPluginPacks() {
      return Array.from(pluginPacks.values());
    },
    getHeadProfile(id) {
      if (id && headProfiles.has(id)) {
        return headProfiles.get(id)!;
      }
      return DEFAULT_HEAD_PROFILES[0];
    },
    getAllHeadProfiles() {
      return Array.from(headProfiles.values());
    },
    getAllPresets() {
      return Array.from(presets.values());
    },
    getAllCalibrationDatasets() {
      return Array.from(calibrationDatasets.values());
    }
  };

  return registry;
}
