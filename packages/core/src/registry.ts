import { DEFAULT_HEAD_PROFILES } from "./profiles.js";
import type {
  CompiledWaveform,
  DrcIssue,
  HeadProfile,
  InkWaveDocument,
  PhysicsConfig,
  SimulationResult
} from "./types.js";

export interface CodecPlugin {
  id: string;
  label: string;
  extensions: string[];
  exportText?: (doc: InkWaveDocument, compiled: CompiledWaveform) => string;
  importText?: (text: string) => InkWaveDocument;
}

export interface PhysicsPlugin {
  id: string;
  label: string;
  simulate: (compiled: CompiledWaveform, config?: PhysicsConfig) => SimulationResult;
}

export type DrcRulePlugin = (
  compiled: CompiledWaveform,
  profile: HeadProfile,
  sim?: SimulationResult
) => DrcIssue[];

export interface InkWaveRegistry {
  codecs: Map<string, CodecPlugin>;
  physicsModels: Map<string, PhysicsPlugin>;
  drcRules: DrcRulePlugin[];
  headProfiles: Map<string, HeadProfile>;
  registerCodec: (plugin: CodecPlugin) => void;
  registerPhysicsModel: (plugin: PhysicsPlugin) => void;
  registerDrcRule: (rule: DrcRulePlugin) => void;
  registerHeadProfile: (profile: HeadProfile) => void;
}

export function createRegistry(): InkWaveRegistry {
  const codecs = new Map<string, CodecPlugin>();
  const physicsModels = new Map<string, PhysicsPlugin>();
  const drcRules: DrcRulePlugin[] = [];
  const headProfiles = new Map<string, HeadProfile>();

  for (const p of DEFAULT_HEAD_PROFILES) {
    headProfiles.set(p.id, p);
  }

  return {
    codecs,
    physicsModels,
    drcRules,
    headProfiles,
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
    }
  };
}
