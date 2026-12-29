export type ProvenanceLevel =
  | "official_spec"
  | "literature"
  | "measured"
  | "textbook"
  | "assumption";

export interface ProvenanceLevelMeta {
  level: ProvenanceLevel;
  labelEn: string;
  labelZh: string;
  requiresVerification: boolean;
}

export interface ParameterProvenance {
  level: ProvenanceLevel;
  source: string;
  date: string;
  applicability?: string;
  notes?: string;
  uncertain?: boolean;
}

export interface ApplicabilityDomain {
  description: string;
  bounds: Record<string, [number, number]>;
  outOfDomainBehavior: "warn" | "clamp-and-warn";
}

export type HeadProfileParamKey =
  | "vMin_v"
  | "vMax_v"
  | "maxSlew_v_per_us"
  | "minSegment_us"
  | "capacitance_nf"
  | "phaseCount"
  | "maxTotalEdges"
  | "minMarginSamples"
  | "forbidConcurrentActInact"
  | "nominalDropClass_pl"
  | "nozzleDiameter_um"
  | "defaultTargetDpi"
  | "offChannelWarnRatio"
  | "defaultPhysics.bogyTalke.t_a_us"
  | "defaultPhysics.bogyTalke.r_ref"
  | "defaultPhysics.bogyTalke.p_cap_v"
  | "defaultPhysics.bogyTalke.tau_n_us"
  | "defaultPhysics.bogyTalke.tau_r_us"
  | "defaultPhysics.bogyTalke.volume_scale_pl_per_v_us"
  | "defaultPhysics.bogyTalke.nozzle_diameter_um"
  | "defaultPhysics.bogyTalke.velocity_efficiency"
  | "defaultPhysics.lem.f_res_khz"
  | "defaultPhysics.lem.zeta"
  | "defaultPhysics.lem.gain"
  | "defaultPhysics.lem.p_cap_v"
  | "defaultPhysics.lem.tau_n_us"
  | "defaultPhysics.lem.volume_scale_pl_per_v_us"
  | "defaultPhysics.lem.nozzle_diameter_um"
  | "defaultPhysics.lem.velocity_efficiency";

export type ParameterProvenanceMap = Partial<Record<HeadProfileParamKey, ParameterProvenance>> & {
  [customKey: string]: ParameterProvenance | undefined;
};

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

export type PhysicsEngineId =
  | "bogy-talke-1d"
  | "lem-helmholtz"
  | "nce-viscothermal-1d"
  | "spice-ladder";

export interface BogyTalkeParams {
  t_a_us: number;
  r_ref: number;
  p_cap_v: number;
  tau_n_us: number;
  tau_r_us: number;
  volume_scale_pl_per_v_us?: number;
  nozzle_diameter_um?: number;
  velocity_efficiency?: number;
}

export interface LemParams {
  f_res_khz: number;
  zeta: number;
  gain: number;
  p_cap_v: number;
  tau_n_us: number;
  volume_scale_pl_per_v_us?: number;
  nozzle_diameter_um?: number;
  velocity_efficiency?: number;
}

export interface NceSegmentSpec {
  /** Axial segment length (µm) */
  length_um: number;
  /** Planar slit hydraulic height (µm) */
  height_um: number;
  /** Channel width (µm) */
  width_um: number;
  /** Whether this segment receives piezo actuation strain */
  active?: boolean;
}

export interface NceViscothermalParams {
  /** 5-segment piecewise constant-property channel geometry */
  segments?: NceSegmentSpec[];
  /** Undamped fluid speed of sound (m/s) */
  c0_m_s: number;
  /** Fluid dynamic viscosity (cP = mPa·s) */
  viscosity_cp: number;
  /** Fluid density (kg/m³) */
  density_kg_m3: number;
  /** Wall elastic compliance (Pa⁻¹) */
  wall_compliance_pa_inv: number;
  /** Piezo strain coupling coefficient (V⁻¹) */
  piezo_alpha_v_inv: number;
  /** Capillary ejection threshold (V-eq) */
  p_cap_v: number;
  /** Nozzle inertial-capillary time constant (µs) */
  tau_n_us: number;
  /** Volume impulse scale (pL / (V·µs)) */
  volume_scale_pl_per_v_us?: number;
  /** Orifice diameter (µm) */
  nozzle_diameter_um?: number;
  /** Momentum-flux velocity efficiency factor */
  velocity_efficiency?: number;
  /** Optional physical Pa -> V-eq scaling divisor */
  pa_per_v_eq?: number;
}

export interface SpiceLadderParams {
  /** Manifold viscous resistance per half-branch (Pa·s/m³) */
  r_in: number;
  /** Manifold acoustic inertance per half-branch (Pa·s²/m³) */
  l_in: number;
  /** Distributed chamber RLC section resistance (Pa·s/m³) */
  r_c: number;
  /** Distributed chamber RLC section inertance (Pa·s²/m³) */
  l_c: number;
  /** Distributed chamber node compliance C_c2 (m³/Pa) */
  c_c2: number;
  /** Number of RLC sections per half-chamber (default 4) */
  sections_per_half?: number;
  /** Piezo voltage-to-pressure gain (Pa/V) */
  piezo_gain_pa_per_v: number;
  /** Central nozzle viscous resistance (Pa·s/m³) */
  r_n: number;
  /** Central nozzle inertance (Pa·s²/m³) */
  l_n: number;
  /** Meniscus capillary compliance C_m (m³/Pa) */
  c_m: number;
  /** Laplace capillary ejection threshold pressure (Pa) */
  p_cap_pa: number;
  /** Smooth threshold rectifier diode ideality factor */
  diode_ideality?: number;
  /** Display conversion factor (Pa per V-eq) */
  pressure_per_v_eq?: number;
  /** Optional jetting flow calibration multiplier (default 1.0) */
  volume_scale_factor?: number;
  /** Orifice diameter (µm) */
  nozzle_diameter_um?: number;
  /** Momentum-flux velocity efficiency factor */
  velocity_efficiency?: number;
  /** Optional burst shot count */
  burst_shots?: number;
  /** Optional DoD firing frequency (kHz) */
  dod_freq_khz?: number;
}

export interface MultiShotBurstShotResult {
  shotIndex: number;
  startTime_us: number;
  drop_vol_pl: number;
  drop_vel_m_s: number;
  p_peak_pa: number;
  p_peak_v_eq: number;
  ratio_to_shot1: number;
  initial_meniscus_pressure_pa: number;
  initial_meniscus_charge_fl: number;
}

export interface MultiShotBurstResult {
  shots: number;
  dod_freq_khz: number;
  period_us: number;
  shotResults: MultiShotBurstShotResult[];
  minRatio: number;
  maxRatio: number;
  modulationSpanPct: number;
  lastToFirstRatio: number;
  t_us: Float64Array;
  p_v_eq: Float64Array;
  meniscus_p_pa: Float64Array;
}

export interface PhysicsConfig {
  engine: PhysicsEngineId;
  dt_us?: number;
  bogyTalke?: BogyTalkeParams;
  lem?: LemParams;
  nceViscothermal?: NceViscothermalParams;
  spiceLadder?: SpiceLadderParams;
}

export type PinchOffStatus =
  | "no_ejection"
  | "clean_single_drop"
  | "slender_tail_recoil"
  | "satellite_breakup";

export interface NozzleJettingParams {
  /** Fluid dynamic viscosity (cP = mPa·s) */
  viscosity_cp?: number;
  /** Fluid surface tension (mN/m) */
  surfaceTension_mn_m?: number;
  /** Fluid density (kg/m³) */
  density_kg_m3?: number;
  /** Nozzle orifice diameter (µm) */
  nozzleDiameter_um?: number;
  /** Static meniscus backpressure (mbar, negative) */
  meniscusPressure_mbar?: number;
  /** Optional physical Pa per V-eq unit */
  pa_per_v_eq?: number;
  /** Maximum coupled 1D free-surface simulation duration (µs) */
  maxTime_us?: number;
  /** Axial grid resolution hint */
  nGrid?: number;
}

export interface NozzleJettingResult {
  pinchOffStatus: PinchOffStatus;
  pinchOffTime_us: number | null;
  mainDropVolume_pl: number;
  mainDropVelocity_m_s: number;
  ligamentLength_um: number;
  ligamentAspectRatio: number;
  satelliteRiskScore: number;
  satelliteCountEstimate: number;
  neckRadiusHistory_um: number[];
  tipPositionHistory_um: number[];
  time_us: number[];
  oh: number;
  zNumber: number;
  pCap_mbar: number;
  rayleighCriticalRatio: number;
  couplingMode: "one-way";
  notes: string[];
}

export interface LevelSetBoundarySpec {
  schemaVersion: "1.0";
  couplingMode: "one-way";
  modelType: "comsol-2d-axisymmetric-level-set";
  nozzleDiameter_um: number;
  nozzleRadius_um: number;
  fluid: {
    viscosity_pa_s: number;
    surfaceTension_n_m: number;
    density_kg_m3: number;
    oh: number;
    zNumber: number;
  };
  pressure: {
    laplaceCapillary_pa: number;
    meniscusBackpressure_pa: number;
    peakInlet_pa: number;
  };
  levelSet: {
    reinitialization_gamma_m_s: number;
    interfaceThickness_epsilon_m: number;
    recommendedMeshMax_um: number;
    meshRule: string;
  };
  pwl_time_s: number[];
  pwl_pressure_pa: number[];
  pwl_velocity_m_s: number[];
  provenanceNote: string;
}

export interface DocumentCrosstalkConfig {
  neighbors?: CrosstalkNeighborActivity[];
  standoff_mm?: number;
  scanSpeed_mm_s?: number;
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
  crosstalk?: DocumentCrosstalkConfig;
}

export type WaveformDocument = InkWaveDocument;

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
  drop_vel_m_s: number;
  subdrop_volumes_pl: number[];
  subdrop_velocities_m_s: number[];
  subdrop_vel_spread_m_s: number;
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
  nozzleDiameter_um?: number;
  defaultTargetDpi?: number;
  offChannelWarnRatio?: number;
  defaultPhysics: PhysicsConfig;
  provenanceDefault?: ParameterProvenance;
  provenance?: ParameterProvenanceMap;
}

export type CrosstalkNeighborKind = "same-phase" | "physical-adjacent" | "temporal" | "other";

export interface CrosstalkWeightEntry {
  deltaNozzle: number;
  deltaCycle: number;
  weightVel: number;
  weightVol: number;
  kind?: CrosstalkNeighborKind;
}

export interface CrosstalkNeighborActivity {
  deltaNozzle: number;
  deltaCycle?: number;
  activity: number;
}

export interface CrosstalkModelConfig {
  id: string;
  phaseCount: number;
  weights: CrosstalkWeightEntry[];
  doseWarnPct?: number;
  doseErrorPct?: number;
  velocityWarnPct?: number;
  provenance: ParameterProvenance;
  applicability: ApplicabilityDomain;
}

export interface CrosstalkEvalInput {
  baselineVelocity_m_s: number;
  baselineVolume_pl: number;
  neighbors: CrosstalkNeighborActivity[];
  standoff_mm?: number;
  scanSpeed_mm_s?: number;
  model?: CrosstalkModelConfig;
  phaseCount?: number;
}

export type CrosstalkDominantSource = "same-phase" | "physical-adjacent" | "temporal" | "none";

export interface CrosstalkEvalResult {
  deltaVelocityRatio: number;
  deltaVolumeRatio: number;
  effectiveVelocity_m_s: number;
  effectiveVolume_pl: number;
  deltaVelocity_m_s: number;
  deltaVolume_pl: number;
  landingError_um: number;
  dominantSource: CrosstalkDominantSource;
  samePhaseContributionVel: number;
  physicalAdjacentContributionVel: number;
  samePhaseContributionVol: number;
  withinApplicabilityDomain: boolean;
  warnings: string[];
  provenance: ParameterProvenance;
}

export interface MeniscusLatencyCoefficients {
  retractionSlope_cz: number;
  baseRecoveryTime_us: number;
  recoveryExpRate_beta: number;
  depinningThreshold_u: number;
  oscillationAmpRatio: number;
  volSensitivity_kV: number;
  velSensitivity_kv: number;
  intervalUncertaintyScale: number;
  evaporativeOnset_ms: number;
  volBaselineJitterPct?: number;
  velBaselineJitterPct?: number;
}

export interface MeniscusLatencyModelConfig {
  id: string;
  coefficients: MeniscusLatencyCoefficients;
  parameterProvenance: Record<keyof MeniscusLatencyCoefficients, ParameterProvenance>;
  provenance: ParameterProvenance;
  applicability: ApplicabilityDomain;
}

export interface MeniscusLatencyInput {
  driveVoltage_v?: number;
  thresholdVoltage_v?: number;
  nominalVoltage_v?: number;
  normalizedAmplitude?: number;
  idleTime_us: number;
  nozzleDiameter_um?: number;
  viscosity_cp?: number;
  surfaceTension_mn_m?: number;
  f_h_khz?: number;
  q_factor?: number;
  baselineVelocity_m_s?: number;
  standoff_mm?: number;
  tickleActive?: boolean;
  model?: MeniscusLatencyModelConfig;
}

export type MeniscusRiskTier = "low" | "moderate" | "high" | "out-of-domain";

export interface MeniscusLatencyResult {
  normalizedAmplitude: number;
  idleTime_us: number;
  retractionDepth_um: number;
  recoveryTime_us: number;
  pseudoRefillSpeed_m_s: number;
  tauOsc_us: number;
  oscillationEnvelope: number;
  refillResidual: number;
  depinningTriggered: boolean;
  volumeBiasPct: number;
  volumeDeviationIntervalPct: [number, number];
  velocityBiasPct: number;
  velocityDeviationIntervalPct: [number, number];
  arrivalTimeBias_us: number;
  arrivalTimeInterval_us: [number, number];
  riskTier: MeniscusRiskTier;
  withinApplicabilityDomain: boolean;
  warnings: string[];
  provenance: ParameterProvenance;
  parameterProvenance: Record<keyof MeniscusLatencyCoefficients, ParameterProvenance>;
}

export interface FrequencySweepPoint {
  freq_khz: number;
  response: number;
  nPulses?: number;
  group?: string;
  observable?: "velocity_m_s" | "drop_vol_pl" | "ratio";
}

export interface HoathFrequencyParams {
  f_h_khz: number;
  q_factor: number;
  y0: number;
  alpha?: number;
  opw_us: number;
  bandwidth_khz: number;
  zeta_equiv: number;
  mode: "strict" | "coupled";
  dampedFrequency: boolean;
}

export interface FrequencyCalibrationOptions {
  mode?: "strict" | "coupled";
  dampedFrequency?: boolean;
  nPulses?: number;
  fHBounds_khz?: [number, number];
  qBounds?: [number, number];
  onProgress?: (pct: number) => void;
}

export interface FrequencyCalibrationPointFit {
  point: FrequencySweepPoint;
  predicted: number;
  rFactor: number;
  residual: number;
}

export interface FrequencyCalibrationResult {
  params: HoathFrequencyParams;
  rmse: number;
  baselineRmse: number;
  rSquared: number;
  improvementFactor: number;
  points: FrequencyCalibrationPointFit[];
  warnings: string[];
  provenance: ParameterProvenance;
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

export interface DrcProvenanceSummary {
  totalChecked: number;
  missingCount: number;
  assumptionCount: number;
  textbookCount: number;
  verifiedCount: number;
}

export interface DrcOptions {
  targetDpi?: number;
  customRules?: DrcRulePlugin[];
  checkProvenance?: boolean;
  allowAssumptionProvenance?: boolean;
  crosstalkConfig?: CrosstalkModelConfig;
  crosstalkNeighbors?: CrosstalkNeighborActivity[];
  checkWorstCaseSamePhaseCrosstalk?: boolean;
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
    provenanceSummary?: DrcProvenanceSummary;
    crosstalkDoseDeviationPct?: number | null;
    crosstalkVelocityDeviationPct?: number | null;
    offChannelWarnRatioUsed?: number | null;
    offChannelWarnRatioProvenanceLevel?: ProvenanceLevel | null;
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

export type SweepCellClassification =
  | "both-pass"
  | "vol-pass-vel-fail"
  | "vol-fail-vel-pass"
  | "both-fail"
  | "no-jet";

export interface SweepTargetSpec {
  targetVol_pl: number;
  volTol_pl?: number;
  volTolPct?: number;
  targetVel_m_s: number;
  velTol_m_s?: number;
  maxSubdropVelSpread_m_s?: number;
}

export interface Sweep1DPoint {
  paramValue: number;
  drop_vol_pl: number;
  drop_vel_m_s: number;
  subdrop_vel_spread_m_s: number;
  p_peak_v_eq: number;
  residual_rms_v_eq: number;
  classification?: SweepCellClassification;
}

export interface Sweep2DSummary {
  totalCount: number;
  noJetCount: number;
  bothPassCount: number;
  volPassVelFailCount: number;
  volFailVelPassCount: number;
  bothFailCount: number;
  falsePassRateAmongVolPass: number;
  worstVelErrorAmongVolPass_m_s: number;
}

export interface Sweep2DResult {
  xLabel: string;
  yLabel: string;
  xValues: number[];
  yValues: number[];
  dropVolGrid: number[][];
  dropVelGrid: number[][];
  subdropVelSpreadGrid: number[][];
  residualRmsGrid: number[][];
  minVol_pl: number;
  maxVol_pl: number;
  minVel_m_s: number;
  maxVel_m_s: number;
  targetSpec?: SweepTargetSpec;
  classificationGrid?: SweepCellClassification[][];
  summary?: Sweep2DSummary;
}

export interface GrayscaleVelocityConsistencyLevel {
  level: string;
  drop_vol_pl: number;
  drop_vel_m_s: number;
  subdrop_count: number;
  subdrop_velocities_m_s: number[];
  subdrop_vel_spread_m_s: number;
}

export interface GrayscaleVelocityConsistencyResult {
  levels: GrayscaleVelocityConsistencyLevel[];
  globalMinVel_m_s: number;
  globalMaxVel_m_s: number;
  globalVelSpread_m_s: number;
  maxAllowedSpread_m_s: number;
  passesVelocityConsistency: boolean;
  warnings: string[];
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

export interface MeniscusWindowOverride {
  window_mbar?: [number, number];
  fractionOfPCap?: [number, number];
  clamp_mbar?: [number, number];
  minLaplaceWarn_mbar?: number;
  label?: string;
  provenance: ParameterProvenance;
}

export interface FluidicsWindowOverridePlugin extends MeniscusWindowOverride {
  id: string;
  headProfileId?: string;
  applicability?: ApplicabilityDomain | string;
}

export interface FluidicsInput {
  viscosity_cp: number;
  surfaceTension_mn_m: number;
  density_kg_m3: number;
  nozzleDiameter_um: number;
  cavityLength_mm?: number;
  acousticSpeed_m_s?: number;
  jetVelocity_m_s?: number;
  meniscusOverride?: MeniscusWindowOverride;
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
  meniscus_window_source: "heuristic" | "override";
  meniscus_window_provenance: ParameterProvenance;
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

export type CalibrationDatasetKind = "time-domain" | "frequency-response";

export interface CalibrationDatasetPlugin {
  id: string;
  name: string;
  nameZh?: string;
  description?: string;
  kind?: CalibrationDatasetKind;
  headProfileId?: string;
  csv: string;
  defaultPresetId?: string;
  provenance?: ParameterProvenance;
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

export interface HeadProfileOverride {
  targetProfileId: string;
  name?: string;
  nameZh?: string;
  constraints?: Partial<
    Pick<
      HeadProfile,
      | "vMin_v"
      | "vMax_v"
      | "maxSlew_v_per_us"
      | "minSegment_us"
      | "capacitance_nf"
      | "phaseCount"
      | "maxTotalEdges"
      | "minMarginSamples"
      | "forbidConcurrentActInact"
      | "nominalDropClass_pl"
      | "nozzleDiameter_um"
      | "defaultTargetDpi"
      | "offChannelWarnRatio"
    >
  >;
  defaultPhysics?: {
    engine?: PhysicsEngineId;
    dt_us?: number;
    bogyTalke?: Partial<BogyTalkeParams>;
    lem?: Partial<LemParams>;
  };
  provenance?: ParameterProvenanceMap;
}

export interface CrosstalkOverridePlugin {
  id: string;
  headProfileId?: string;
  label?: string;
  phaseCount?: number;
  weights: CrosstalkWeightEntry[];
  doseWarnPct?: number;
  doseErrorPct?: number;
  velocityWarnPct?: number;
  provenance: ParameterProvenance;
  applicability?: ApplicabilityDomain | string;
}

export interface MeniscusLatencyOverridePlugin {
  id: string;
  headProfileId?: string;
  label?: string;
  coefficients: Partial<MeniscusLatencyCoefficients>;
  parameterProvenance?: Partial<Record<keyof MeniscusLatencyCoefficients, ParameterProvenance>>;
  provenance: ParameterProvenance;
  applicability?: ApplicabilityDomain | string;
}

export interface FrequencyResponsePriorPlugin {
  id: string;
  headProfileId?: string;
  label?: string;
  f_h_khz: number;
  q_factor: number;
  subdropCount?: number;
  fitBounds?: {
    f_h_khz?: [number, number];
    q_factor?: [number, number];
  };
  provenance: Record<string, ParameterProvenance> | ParameterProvenance;
  applicability?: ApplicabilityDomain | string;
}

export interface InkWavePluginPack {
  schemaVersion?: "1.0" | "2.0";
  id: string;
  name: string;
  version?: string;
  notice?: string;
  headProfiles?: HeadProfile[];
  headProfileOverrides?: HeadProfileOverride[];
  presets?: BuiltinPreset[];
  calibrationDatasets?: CalibrationDatasetPlugin[];
  crosstalkOverrides?: CrosstalkOverridePlugin[];
  meniscusLatencyOverrides?: MeniscusLatencyOverridePlugin[];
  frequencyResponsePriors?: FrequencyResponsePriorPlugin[];
  fluidicsOverrides?: FluidicsWindowOverridePlugin[];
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
