export type WaveformMode = "pwl" | "shared-wall";

export type SharedWallAlignment = "right-aligned" | "left-aligned";

export type PhaseLabel =
  | "draw"
  | "dwell"
  | "release"
  | "eject"
  | "reinforce"
  | "crosscut"
  | "cancel"
  | "idle";

export interface PwlSegment {
  kind: "ramp" | "hold" | "step";
  dur_us?: number;
  slew_v_per_us?: number;
  to_v: number;
  phase?: PhaseLabel;
  label?: string;
}

export interface PwlSpec {
  baseline_v?: number;
  segments: PwlSegment[];
}

export type BitTrackInput = number[] | string;

export interface SharedWallSpec {
  sclk_ns: number;
  drive_v: number;
  phaseCount?: number;
  alignment?: SharedWallAlignment;
  tracks: {
    activeOn: BitTrackInput;
    activeOff: BitTrackInput;
    inactive: BitTrackInput;
  };
}

export interface GrayscaleSlot {
  id: string;
  label?: string;
  segments?: PwlSegment[];
  activeOn?: BitTrackInput;
  activeOff?: BitTrackInput;
  inactive?: BitTrackInput;
}

export interface GrayscaleLevel {
  level: string;
  label?: string;
  activeSlots: string[];
  isTickle?: boolean;
}

export interface GrayscaleSpec {
  selectedLevel?: string;
  slots: GrayscaleSlot[];
  levels: GrayscaleLevel[];
}

export interface TriggerPulse {
  start_us: number;
  dur_us: number;
  label?: string;
}

export interface TriggerLane {
  name: string;
  kind: "clock" | "strobe" | "gate" | "bus";
  period_us?: number;
  offset_us?: number;
  pulses?: TriggerPulse[];
  segments?: Array<{ start_us: number; dur_us: number; label: string }>;
}

export type PhysicsEngineId = "bogy-talke-1d" | "lem-helmholtz";

export interface BogyTalkeParams {
  t_a_us: number;
  r_ref: number;
  p_cap_v: number;
  tau_n_us: number;
  tau_r_us: number;
  volume_scale_pl_per_v_us?: number;
}

export interface LemParams {
  f_res_khz: number;
  zeta: number;
  gain: number;
  p_cap_v: number;
  tau_n_us: number;
  volume_scale_pl_per_v_us?: number;
}

export interface PhysicsConfig {
  engine: PhysicsEngineId;
  dt_us?: number;
  bogyTalke?: BogyTalkeParams;
  lem?: LemParams;
}

export interface InkWaveDocument {
  schemaVersion?: string;
  name: string;
  description?: string;
  mode: WaveformMode;
  headProfileId?: string;
  pwl?: PwlSpec;
  sharedWall?: SharedWallSpec;
  grayscale?: GrayscaleSpec;
  triggers?: TriggerLane[];
  physics?: PhysicsConfig;
}

export interface CompiledSegment {
  index: number;
  tStart_us: number;
  tEnd_us: number;
  dur_us: number;
  vStart: number;
  vEnd: number;
  slew_v_per_us: number;
  kind: "ramp" | "hold" | "step";
  phase?: PhaseLabel;
  label?: string;
}

export interface CompiledSharedWall {
  sclk_ns: number;
  sclk_us: number;
  drive_v: number;
  phaseCount: number;
  alignment: SharedWallAlignment;
  slotCount: number;
  nSamples: number;
  b1_activeOn: number[];
  b0_activeOff: number[];
  b2_inactive: number[];
  vWallOn: number[];
  vWallOff: number[];
  edgesOn: number;
  edgesOff: number;
  edgesInactive: number;
  totalEdges: number;
  concurrentActInactIndices: number[];
  startMarginSamples: number;
  endMarginSamples: number;
}

export interface CompiledGrayscaleTrace {
  level: string;
  label?: string;
  isTickle?: boolean;
  breakpoints: Array<{ t_us: number; v: number }>;
}

export interface CompiledWaveform {
  name: string;
  mode: WaveformMode;
  duration_us: number;
  dt_us: number;
  t_us: Float64Array;
  v: Float64Array;
  vOff?: Float64Array;
  breakpoints: Array<{ t_us: number; v: number }>;
  segments: CompiledSegment[];
  sharedWall?: CompiledSharedWall;
  grayscaleTraces?: CompiledGrayscaleTrace[];
  selectedGrayscale?: string;
  maxGrayscaleSlots?: number;
  grayscaleCycleDuration_us?: number;
  triggers: TriggerLane[];
  vMin: number;
  vMax: number;
  peakSlew_v_per_us: number;
  sumDeltaV2: number;
  returnToBaselineError_v: number;
  baseline_v: number;
}

export interface OffChannelSimulation {
  p_peak_v_eq: number;
  residual_rms_v_eq: number;
  jetting_margin_v_eq: number;
  drop_vol_pl: number;
}

export interface SimulationResult {
  engine: PhysicsEngineId;
  t_us: Float64Array;
  p_v_eq: Float64Array;
  q_proxy: Float64Array;
  p_cap_v: number;
  t_rel_us: number;
  p_peak_v_eq: number;
  q_peak_proxy: number;
  vol_impulse_v_us: number;
  drop_vol_pl: number;
  subdrop_volumes_pl: number[];
  subdrop_count: number;
  t_jet_us: number;
  residual_rms_v_eq: number;
  offChannel?: OffChannelSimulation;
}

export interface HeadProfile {
  id: string;
  name: string;
  nameZh?: string;
  architecture: WaveformMode;
  vMin_v: number;
  vMax_v: number;
  maxSlew_v_per_us: number;
  minSegment_us: number;
  capacitance_nf: number;
  phaseCount: number;
  maxTotalEdges?: number;
  minMarginSamples?: number;
  forbidConcurrentActInact?: boolean;
  nominalDropClass_pl?: number;
  defaultTargetDpi?: number;
  offChannelWarnRatio?: number;
  defaultPhysics: PhysicsConfig;
}

export type DrcSeverity = "error" | "warn" | "info";

export interface DrcIssue {
  id: string;
  severity: DrcSeverity;
  messageKey: string;
  params: Record<string, string | number>;
  segmentIndex?: number;
  sampleIndex?: number;
}

export type DrcRulePlugin = (
  compiled: CompiledWaveform,
  profile: HeadProfile,
  sim?: SimulationResult
) => DrcIssue[];

export interface DrcOptions {
  targetDpi?: number;
  customRules?: DrcRulePlugin[];
}

export interface DrcReport {
  issues: DrcIssue[];
  errorCount: number;
  warnCount: number;
  metrics: {
    duration_us: number;
    slotCount: number;
    singleSlotFMax_khz: number;
    fMax_khz: number;
    targetDpi: number;
    maxScanSpeed_mm_s: number;
    peakSlew_v_per_us: number;
    vMin_v: number;
    vMax_v: number;
    capacitivePower_mw: number;
    residualRms_v_eq: number | null;
    residualRatio: number | null;
    residualGrade: "low" | "moderate" | "high" | "unknown";
    offChannelPeak_v_eq: number | null;
    offChannelMargin_v_eq: number | null;
  };
}

export interface ScopeTrace {
  sourceName: string;
  t_us: Float64Array;
  v: Float64Array;
  rawRows: number;
  detectedTimeUnit: string;
  detectedVoltageUnit: string;
}

export interface ScopeAlignment {
  dt_shift_us: number;
  dv_offset_v: number;
  rmse_v: number;
  maxAbsError_v: number;
  overlapCount: number;
}

export interface Sweep1DPoint {
  paramValue: number;
  drop_vol_pl: number;
  p_peak_v_eq: number;
  residual_rms_v_eq: number;
}

export interface Sweep2DResult {
  xLabel: string;
  yLabel: string;
  xValues: number[];
  yValues: number[];
  dropVolGrid: number[][];
  residualRmsGrid: number[][];
  minVol_pl: number;
  maxVol_pl: number;
}

export interface CalibrationPoint {
  voltage_v: number;
  timing_us: number;
  drop_vol_pl: number;
  group: string;
  waveform_id?: string;
}

export interface CalibrationPointFit {
  point: CalibrationPoint;
  predicted_pl: number;
  linear_baseline_pl: number;
  residual_pl: number;
}

export interface CalibrationOptions {
  waveformsById?: Record<string, InkWaveDocument | CompiledWaveform>;
  fitTauN?: boolean;
  onProgress?: (pct: number) => void;
}

export interface CalibrationResult {
  engine: PhysicsEngineId;
  bestParams: Record<string, number>;
  groupScales: Record<string, number>;
  modelRmse_pl: number;
  linearBaselineRmse_pl: number;
  improvementFactor: number;
  points: CalibrationPointFit[];
}

export interface FluidicsInput {
  viscosity_cp: number;
  surfaceTension_mn_m: number;
  density_kg_m3: number;
  nozzleDiameter_um: number;
  cavityLength_mm?: number;
  acousticSpeed_m_s?: number;
  jetVelocity_m_s?: number;
}

export type FluidicsRegime =
  | "viscous-damped"
  | "marginal-viscous"
  | "printable-window"
  | "high-z-marginal"
  | "satellite-prone";

export interface FluidicsResult {
  ohnesorge_oh: number;
  z_number: number;
  weber_we?: number;
  reynolds_re?: number;
  laplace_p_cap_mbar: number;
  acoustic_period_ta_us?: number;
  regime: FluidicsRegime;
  recommended_meniscus_mbar: [number, number];
  warnings: string[];
}

export interface BuiltinPreset {
  id: string;
  title: string;
  titleZh: string;
  summary: string;
  summaryZh: string;
  category?: "pwl" | "shared-wall" | "grayscale" | "diagnostics" | "custom";
  json5: string;
}

export interface CalibrationDatasetPlugin {
  id: string;
  name: string;
  nameZh?: string;
  description?: string;
  csv: string;
  defaultPresetId?: string;
}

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

export interface InkWavePluginPack {
  id: string;
  name: string;
  version?: string;
  notice?: string;
  headProfiles?: HeadProfile[];
  presets?: BuiltinPreset[];
  calibrationDatasets?: CalibrationDatasetPlugin[];
  drcRules?: DrcRulePlugin[];
  codecs?: CodecPlugin[];
  physicsModels?: PhysicsPlugin[];
}

export type SvgSkinId = "nature-light" | "dark-slides" | "mono-print";

export interface RenderOptions {
  skin?: SvgSkinId;
  lang?: "en" | "zh";
  width?: number;
  showTriggers?: boolean;
  showAcoustic?: boolean;
  showCallouts?: boolean;
  showPhaseShading?: boolean;
  showGrayscaleOverlay?: boolean;
  showLegend?: boolean;
  extendAcousticTail?: boolean;
  ghostOverlay?: CompiledWaveform | null;
  scopeOverlay?: {
    trace: ScopeTrace;
    alignment: ScopeAlignment;
  } | null;
  drcErrorSegments?: number[];
  titleOverride?: string;
}
