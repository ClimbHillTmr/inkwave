import type {
  HeadProfile,
  ParameterProvenance,
  ParameterProvenanceMap,
  ProvenanceLevel,
  ProvenanceLevelMeta
} from "./types.js";

const PROVENANCE_DATE = "2026-12-29";

export const PROVENANCE_LEVEL_META: Record<ProvenanceLevel, ProvenanceLevelMeta> = {
  official_spec: {
    level: "official_spec",
    labelEn: "Official Spec",
    labelZh: "官方规格",
    requiresVerification: false
  },
  literature: {
    level: "literature",
    labelEn: "Literature",
    labelZh: "公开文献",
    requiresVerification: false
  },
  measured: {
    level: "measured",
    labelEn: "Measured",
    labelZh: "实验标定",
    requiresVerification: false
  },
  textbook: {
    level: "textbook",
    labelEn: "Textbook",
    labelZh: "教科书级",
    requiresVerification: false
  },
  assumption: {
    level: "assumption",
    labelEn: "Assumption (Placeholder)",
    labelZh: "工程假设（占位符）",
    requiresVerification: true
  }
};

export const DEFAULT_OFF_CHANNEL_WARN_RATIO = 0.85;

export const DEFAULT_OFF_CHANNEL_WARN_RATIO_PROVENANCE: ParameterProvenance = {
  level: "assumption",
  source:
    "InkWave synthetic 85% P_cap off-channel safety-margin placeholder (no literature citation)",
  date: PROVENANCE_DATE,
  applicability: "Shared-wall non-firing channel (vOff) screening only",
  notes:
    "Override via HeadProfile or InkWavePluginPack with hardware-validated off-channel margin",
  uncertain: true
};

function textbookEnvelope(source: string, applicability?: string, notes?: string): ParameterProvenance {
  return {
    level: "textbook",
    source,
    date: PROVENANCE_DATE,
    ...(applicability ? { applicability } : {}),
    ...(notes ? { notes } : {})
  };
}

function assumptionPlaceholder(
  source: string,
  applicability?: string,
  notes?: string
): ParameterProvenance {
  return {
    level: "assumption",
    source,
    date: PROVENANCE_DATE,
    ...(applicability ? { applicability } : {}),
    ...(notes ? { notes } : {}),
    uncertain: true
  };
}

function buildPhysicsAssumptions(classLabel: string): ParameterProvenanceMap {
  const btNote =
    "Uncalibrated synthetic teaching default; inject hardware-calibrated values via InkWavePluginPack or CSV calibration";
  const lemNote =
    "Uncalibrated synthetic Helmholtz LEM default (decoupled from Bogy-Talke T_a); calibrate before hardware use";
  return {
    "defaultPhysics.bogyTalke.t_a_us": assumptionPlaceholder(
      `Synthetic ${classLabel} one-way acoustic transit time T_a placeholder`,
      "1D Bogy-Talke open-open cavity teaching model",
      btNote
    ),
    "defaultPhysics.bogyTalke.r_ref": assumptionPlaceholder(
      `Synthetic ${classLabel} acoustic boundary reflection coefficient placeholder`,
      "1D Bogy-Talke linear acoustic regime",
      btNote
    ),
    "defaultPhysics.bogyTalke.p_cap_v": assumptionPlaceholder(
      `Synthetic ${classLabel} voltage-equivalent capillary threshold P_cap placeholder`,
      "Nominal ambient ink surface tension; uncalibrated to physical mbar",
      btNote
    ),
    "defaultPhysics.bogyTalke.tau_n_us": assumptionPlaceholder(
      `Synthetic ${classLabel} nozzle inertial-viscous outflow time constant placeholder`,
      "First-order nozzle outflow proxy",
      btNote
    ),
    "defaultPhysics.bogyTalke.tau_r_us": assumptionPlaceholder(
      `Synthetic ${classLabel} pressure rise/damping smoothing time constant placeholder`,
      "1D Bogy-Talke discrete impulse smoothing",
      btNote
    ),
    "defaultPhysics.bogyTalke.volume_scale_pl_per_v_us": assumptionPlaceholder(
      `Synthetic ${classLabel} drop-volume scaling factor placeholder`,
      "Order-of-magnitude volume normalization only",
      btNote
    ),
    "defaultPhysics.lem.f_res_khz": assumptionPlaceholder(
      `Synthetic ${classLabel} Helmholtz resonant frequency placeholder`,
      "2nd-order lumped-element acoustic model",
      lemNote
    ),
    "defaultPhysics.lem.zeta": assumptionPlaceholder(
      `Synthetic ${classLabel} Helmholtz damping ratio placeholder`,
      "Underdamped cavity approximation (zeta < 1)",
      lemNote
    ),
    "defaultPhysics.lem.gain": assumptionPlaceholder(
      `Synthetic ${classLabel} electro-acoustic coupling gain placeholder`,
      "Normalized pressure-to-voltage proxy",
      lemNote
    ),
    "defaultPhysics.lem.p_cap_v": assumptionPlaceholder(
      `Synthetic ${classLabel} LEM voltage-equivalent capillary threshold P_cap placeholder`,
      "Nominal ambient ink surface tension; uncalibrated",
      lemNote
    ),
    "defaultPhysics.lem.tau_n_us": assumptionPlaceholder(
      `Synthetic ${classLabel} LEM nozzle outflow time constant placeholder`,
      "First-order nozzle outflow proxy",
      lemNote
    ),
    "defaultPhysics.lem.volume_scale_pl_per_v_us": assumptionPlaceholder(
      `Synthetic ${classLabel} LEM drop-volume scaling factor placeholder`,
      "Order-of-magnitude volume normalization only",
      lemNote
    )
  };
}

export const DEFAULT_HEAD_PROFILES: HeadProfile[] = [
  {
    id: "generic-mems-thinfilm",
    name: "Generic MEMS Thin-Film Piezo",
    nameZh: "通用 MEMS 薄膜压电喷头",
    architecture: "pwl",
    vMin_v: -5,
    vMax_v: 36,
    maxSlew_v_per_us: 80,
    minSegment_us: 0.2,
    capacitance_nf: 12,
    phaseCount: 1,
    nominalDropClass_pl: 2.5,
    defaultTargetDpi: 600,
    defaultPhysics: {
      engine: "bogy-talke-1d",
      dt_us: 0.01,
      bogyTalke: {
        t_a_us: 2.2,
        r_ref: 0.72,
        p_cap_v: 15,
        tau_n_us: 0.45,
        tau_r_us: 0.12,
        volume_scale_pl_per_v_us: 0.18
      },
      lem: {
        f_res_khz: 180,
        zeta: 0.18,
        gain: 1.6,
        p_cap_v: 15,
        tau_n_us: 0.45,
        volume_scale_pl_per_v_us: 0.18
      }
    },
    provenanceDefault: assumptionPlaceholder(
      "Synthetic generic MEMS thin-film piezo teaching profile (not a specific printhead datasheet)"
    ),
    provenance: {
      vMin_v: textbookEnvelope(
        "Textbook thin-film PZT unipolar/low-negative depolarization guard envelope",
        "Generic silicon MEMS thin-film piezo class"
      ),
      vMax_v: textbookEnvelope(
        "Textbook thin-film PZT maximum drive voltage class envelope",
        "Generic silicon MEMS thin-film piezo class"
      ),
      maxSlew_v_per_us: textbookEnvelope(
        "Textbook piezo driver slew-rate envelope for thin-film MEMS actuator",
        "Generic PWL analog drive amplifier class"
      ),
      minSegment_us: textbookEnvelope(
        "Textbook minimum PWL waveform segment width envelope",
        "Generic DAC-driven PWL waveform generator"
      ),
      capacitance_nf: textbookEnvelope(
        "Textbook order-of-magnitude piezo actuator bank capacitance",
        "Estimated capacitive power metric only"
      ),
      phaseCount: textbookEnvelope(
        "Textbook single-phase independent-channel PWL firing architecture",
        "Non-shared-wall MEMS inkjet array"
      ),
      nominalDropClass_pl: textbookEnvelope(
        "Textbook fine-drop MEMS thin-film nominal volume class (~2.5 pL)",
        "Synthetic reference class only"
      ),
      defaultTargetDpi: textbookEnvelope(
        "Textbook 600 DPI printing pitch reference for MEMS thin-film class"
      ),
      ...buildPhysicsAssumptions("MEMS thin-film")
    }
  },
  {
    id: "generic-shear-sharedwall",
    name: "Generic Shared-Wall Shear (3-Phase)",
    nameZh: "通用共享壁剪切喷头（三相轮询）",
    architecture: "shared-wall",
    vMin_v: -32,
    vMax_v: 32,
    maxSlew_v_per_us: 180,
    minSegment_us: 0.12,
    capacitance_nf: 18,
    phaseCount: 3,
    maxTotalEdges: 12,
    minMarginSamples: 1,
    forbidConcurrentActInact: true,
    nominalDropClass_pl: 3.0,
    defaultTargetDpi: 360,
    offChannelWarnRatio: DEFAULT_OFF_CHANNEL_WARN_RATIO,
    defaultPhysics: {
      engine: "bogy-talke-1d",
      dt_us: 0.01,
      bogyTalke: {
        t_a_us: 2.0,
        r_ref: 0.7,
        p_cap_v: 16,
        tau_n_us: 0.45,
        tau_r_us: 0.14,
        volume_scale_pl_per_v_us: 0.2
      },
      lem: {
        f_res_khz: 150,
        zeta: 0.16,
        gain: 1.5,
        p_cap_v: 16,
        tau_n_us: 0.45,
        volume_scale_pl_per_v_us: 0.2
      }
    },
    provenanceDefault: assumptionPlaceholder(
      "Synthetic 3-phase shared-wall shear teaching profile (not a specific printhead datasheet)"
    ),
    provenance: {
      vMin_v: textbookEnvelope(
        "Textbook symmetric bipolar differential wall-voltage lower bound",
        "Generic 3-phase shared-wall shear piezo class"
      ),
      vMax_v: textbookEnvelope(
        "Textbook symmetric bipolar differential wall-voltage upper bound",
        "Generic 3-phase shared-wall shear piezo class"
      ),
      maxSlew_v_per_us: textbookEnvelope(
        "Textbook switched-rail shared-wall slew-rate envelope"
      ),
      minSegment_us: textbookEnvelope(
        "Textbook minimum SClk sample-clock period envelope (120 ns)"
      ),
      capacitance_nf: textbookEnvelope(
        "Textbook order-of-magnitude shared-wall shear channel bank capacitance",
        "Estimated capacitive power metric only"
      ),
      phaseCount: textbookEnvelope(
        "Textbook 3-phase (A/B/C) shared-wall shear firing cycle architecture",
        "Wijshoff (2010) / standard shared-wall piezo paradigm"
      ),
      maxTotalEdges: assumptionPlaceholder(
        "Synthetic per-slot switching-edge budget heuristic (12 edges/slot)",
        "Shared-wall waveform DRC linting heuristic"
      ),
      minMarginSamples: assumptionPlaceholder(
        "Synthetic minimum idle guard-sample heuristic (1 SClk sample)",
        "Shared-wall waveform DRC linting heuristic"
      ),
      forbidConcurrentActInact: textbookEnvelope(
        "Textbook shared-wall switching constraint preventing simultaneous active/neighbor edge ambiguity"
      ),
      nominalDropClass_pl: textbookEnvelope(
        "Synthetic small-to-mid shared-wall nominal drop class (~3 pL)"
      ),
      defaultTargetDpi: textbookEnvelope(
        "Textbook 360 npi native pitch reference for shared-wall arrays"
      ),
      offChannelWarnRatio: DEFAULT_OFF_CHANNEL_WARN_RATIO_PROVENANCE,
      ...buildPhysicsAssumptions("3-phase shared-wall")
    }
  },
  {
    id: "generic-bulk-bend",
    name: "Generic Bulk PZT Bend Actuator",
    nameZh: "通用块状压电弯曲喷头",
    architecture: "pwl",
    vMin_v: -30,
    vMax_v: 45,
    maxSlew_v_per_us: 50,
    minSegment_us: 0.5,
    capacitance_nf: 25,
    phaseCount: 1,
    nominalDropClass_pl: 10.0,
    defaultTargetDpi: 300,
    defaultPhysics: {
      engine: "lem-helmholtz",
      dt_us: 0.02,
      bogyTalke: {
        t_a_us: 4.5,
        r_ref: 0.78,
        p_cap_v: 18,
        tau_n_us: 0.8,
        tau_r_us: 0.25,
        volume_scale_pl_per_v_us: 0.35
      },
      lem: {
        f_res_khz: 85,
        zeta: 0.22,
        gain: 1.45,
        p_cap_v: 18,
        tau_n_us: 0.8,
        volume_scale_pl_per_v_us: 0.35
      }
    },
    provenanceDefault: assumptionPlaceholder(
      "Synthetic generic bulk PZT bend-mode teaching profile (not a specific printhead datasheet)"
    ),
    provenance: {
      vMin_v: textbookEnvelope("Textbook bipolar bulk-PZT negative drive voltage envelope"),
      vMax_v: textbookEnvelope("Textbook bipolar bulk-PZT positive drive voltage envelope"),
      maxSlew_v_per_us: textbookEnvelope(
        "Textbook slew-rate envelope for high-capacitance bulk PZT actuators"
      ),
      minSegment_us: textbookEnvelope("Textbook minimum PWL segment duration envelope (0.5 µs)"),
      capacitance_nf: textbookEnvelope(
        "Textbook order-of-magnitude bulk PZT actuator capacitance",
        "Estimated capacitive power metric only"
      ),
      phaseCount: textbookEnvelope("Textbook single-phase PWL firing architecture"),
      nominalDropClass_pl: textbookEnvelope(
        "Textbook macro/mid-drop bulk PZT nominal volume class (~10 pL)"
      ),
      defaultTargetDpi: textbookEnvelope("Textbook 300 DPI reference pitch for bulk PZT class"),
      ...buildPhysicsAssumptions("bulk PZT bend")
    }
  },
  {
    id: "generic-highvoltage-lab",
    name: "Generic High-Voltage Lab Fixture",
    nameZh: "通用高压实验夹具",
    architecture: "pwl",
    vMin_v: -60,
    vMax_v: 60,
    maxSlew_v_per_us: 120,
    minSegment_us: 0.1,
    capacitance_nf: 10,
    phaseCount: 1,
    nominalDropClass_pl: 5.0,
    defaultTargetDpi: 360,
    defaultPhysics: {
      engine: "bogy-talke-1d",
      dt_us: 0.01,
      bogyTalke: {
        t_a_us: 3.0,
        r_ref: 0.72,
        p_cap_v: 22,
        tau_n_us: 0.6,
        tau_r_us: 0.15,
        volume_scale_pl_per_v_us: 0.25
      },
      lem: {
        f_res_khz: 120,
        zeta: 0.2,
        gain: 1.5,
        p_cap_v: 22,
        tau_n_us: 0.6,
        volume_scale_pl_per_v_us: 0.25
      }
    },
    provenanceDefault: assumptionPlaceholder(
      "Synthetic generic high-voltage single-nozzle bench fixture profile"
    ),
    provenance: {
      vMin_v: textbookEnvelope("Textbook benchtop bipolar HV piezo amplifier lower rail (-60 V)"),
      vMax_v: textbookEnvelope("Textbook benchtop bipolar HV piezo amplifier upper rail (+60 V)"),
      maxSlew_v_per_us: textbookEnvelope("Textbook HV benchtop amplifier slew-rate envelope"),
      minSegment_us: textbookEnvelope("Textbook arbitrary waveform generator minimum segment (0.1 µs)"),
      capacitance_nf: textbookEnvelope(
        "Textbook single-channel piezo tube/fixture capacitance order of magnitude"
      ),
      phaseCount: textbookEnvelope("Textbook single-channel / single-phase benchtop fixture"),
      nominalDropClass_pl: textbookEnvelope("Textbook benchtop glass-capillary / single-nozzle class (~5 pL)"),
      defaultTargetDpi: textbookEnvelope("Textbook 360 DPI reference pitch"),
      ...buildPhysicsAssumptions("high-voltage lab fixture")
    }
  },
  {
    id: "generic-shared-wall-mid",
    name: "Generic Shared-Wall GS6-Scale (~6 pL Class)",
    nameZh: "通用共享壁 GS6 尺度喷头（~6 pL 级）",
    architecture: "shared-wall",
    vMin_v: -32,
    vMax_v: 32,
    maxSlew_v_per_us: 180,
    minSegment_us: 0.16,
    capacitance_nf: 22,
    phaseCount: 3,
    maxTotalEdges: 14,
    minMarginSamples: 1,
    forbidConcurrentActInact: true,
    nominalDropClass_pl: 6.0,
    nozzleDiameter_um: 27.8,
    defaultTargetDpi: 360,
    offChannelWarnRatio: DEFAULT_OFF_CHANNEL_WARN_RATIO,
    defaultPhysics: {
      engine: "bogy-talke-1d",
      dt_us: 0.01,
      bogyTalke: {
        t_a_us: 2.5,
        r_ref: 0.74,
        p_cap_v: 15.0,
        tau_n_us: 0.55,
        tau_r_us: 0.15,
        volume_scale_pl_per_v_us: 0.12
      },
      lem: {
        f_res_khz: 135,
        zeta: 0.18,
        gain: 1.55,
        p_cap_v: 15.0,
        tau_n_us: 0.55,
        volume_scale_pl_per_v_us: 0.12
      }
    },
    provenanceDefault: assumptionPlaceholder(
      "Synthetic GS6-scale (~6 pL) 3-phase shared-wall reference profile; acoustic defaults are uncalibrated placeholders"
    ),
    provenance: {
      vMin_v: textbookEnvelope("Textbook symmetric bipolar shared-wall voltage lower bound"),
      vMax_v: textbookEnvelope("Textbook symmetric bipolar shared-wall voltage upper bound"),
      maxSlew_v_per_us: textbookEnvelope("Textbook switched-rail shared-wall slew-rate envelope"),
      minSegment_us: textbookEnvelope("Textbook minimum SClk sample-clock period envelope (160 ns)"),
      capacitance_nf: textbookEnvelope(
        "Textbook order-of-magnitude mid-drop shared-wall bank capacitance",
        "Estimated capacitive power metric only"
      ),
      phaseCount: textbookEnvelope(
        "Textbook 3-phase (A/B/C) shared-wall shear firing cycle architecture"
      ),
      maxTotalEdges: assumptionPlaceholder(
        "Synthetic per-slot switching-edge budget heuristic (14 edges/slot)",
        "Shared-wall waveform DRC linting heuristic"
      ),
      minMarginSamples: assumptionPlaceholder(
        "Synthetic minimum idle guard-sample heuristic (1 SClk sample)",
        "Shared-wall waveform DRC linting heuristic"
      ),
      forbidConcurrentActInact: textbookEnvelope(
        "Textbook shared-wall switching constraint preventing simultaneous active/neighbor edge ambiguity"
      ),
      nominalDropClass_pl: {
        level: "literature",
        source:
          "Public GS6 6 pL nominal sub-drop class (scaled against GS12 12 pL / 35 µm in Jackson & Condie 2019, IS&T Printing for Fabrication)",
        date: PROVENANCE_DATE,
        applicability: "Nominal grayscale sub-drop volume class"
      },
      nozzleDiameter_um: assumptionPlaceholder(
        "Cubic-root geometric scaling 35 * (6/12)^(1/3) ≈ 27.8 µm from Jackson & Condie (2019) GS12 = 35 µm",
        "GS6-scale fluidics & velocity estimation placeholder",
        "Geometric V^(1/3) scaling estimate (not directly measured on GS6; constant-slug V^(1/2) scaling yields ~24.8 µm)"
      ),
      defaultTargetDpi: textbookEnvelope(
        "Textbook 360 npi native pitch reference for shared-wall arrays"
      ),
      offChannelWarnRatio: DEFAULT_OFF_CHANNEL_WARN_RATIO_PROVENANCE,
      ...buildPhysicsAssumptions("GS6-scale shared-wall")
    }
  }
];

const REMOVED_PROFILE_ALIASES: Record<string, string> = {
  "generic-shared-wall-fine": "generic-shear-sharedwall"
};

export function getHeadProfileById(
  id: string | undefined,
  customProfiles: HeadProfile[] = []
): HeadProfile {
  const all = [...DEFAULT_HEAD_PROFILES, ...customProfiles];
  if (id) {
    const exact = all.find((p) => p.id === id);
    if (exact) return exact;
    const aliasTarget = REMOVED_PROFILE_ALIASES[id];
    if (aliasTarget) {
      const aliased = all.find((p) => p.id === aliasTarget);
      if (aliased) return aliased;
    }
  }
  return DEFAULT_HEAD_PROFILES[0];
}
