import type { HeadProfile } from "./types.js";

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
    offChannelWarnRatio: 0.85,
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
    }
  },
  {
    id: "generic-shared-wall-fine",
    name: "Generic Fine-Drop Shared-Wall (~1 pL Class)",
    nameZh: "通用微滴共享壁喷头（~1 pL 级）",
    architecture: "shared-wall",
    vMin_v: -28,
    vMax_v: 28,
    maxSlew_v_per_us: 200,
    minSegment_us: 0.14,
    capacitance_nf: 14,
    phaseCount: 3,
    maxTotalEdges: 12,
    minMarginSamples: 1,
    forbidConcurrentActInact: true,
    nominalDropClass_pl: 1.0,
    defaultTargetDpi: 360,
    offChannelWarnRatio: 0.85,
    defaultPhysics: {
      engine: "bogy-talke-1d",
      dt_us: 0.01,
      bogyTalke: {
        t_a_us: 1.8,
        r_ref: 0.72,
        p_cap_v: 16.5,
        tau_n_us: 0.4,
        tau_r_us: 0.12,
        volume_scale_pl_per_v_us: 0.04
      },
      lem: {
        f_res_khz: 175,
        zeta: 0.17,
        gain: 1.5,
        p_cap_v: 16.5,
        tau_n_us: 0.4,
        volume_scale_pl_per_v_us: 0.04
      }
    }
  },
  {
    id: "generic-shared-wall-mid",
    name: "Generic Mid-Drop Shared-Wall (~6 pL Class)",
    nameZh: "通用中滴共享壁喷头（~6 pL 级）",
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
    defaultTargetDpi: 360,
    offChannelWarnRatio: 0.85,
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
    }
  }
];

export function getHeadProfileById(
  id: string | undefined,
  customProfiles: HeadProfile[] = []
): HeadProfile {
  const all = [...DEFAULT_HEAD_PROFILES, ...customProfiles];
  return all.find((p) => p.id === id) ?? DEFAULT_HEAD_PROFILES[0];
}
