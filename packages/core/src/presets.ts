import { parseInkWaveJson5 } from "./parser.js";
import type { BuiltinPreset, InkWaveDocument } from "./types.js";

export type { BuiltinPreset };

export const BUILTIN_PRESETS: BuiltinPreset[] = [
  {
    id: "unipolar-resonance",
    title: "1. Unipolar Resonance Trapezoid",
    titleZh: "1. 单极梯形声学共振波",
    summary: "Classic Pull-Dwell-Push trapezoid tuned near dwell ≈ T_a (2.2 µs) for constructive acoustic superposition.",
    summaryZh: "经典拉-驻留-推梯形波：驻留时间接近单程声波渡越时间 T_a (2.2 µs)，实现正压共振叠加。",
    category: "pwl",
    json5: `{
  // Clean-room textbook unipolar trapezoid (no proprietary vendor data)
  name: "Unipolar Resonance Trapezoid",
  mode: "pwl",
  headProfileId: "generic-mems-thinfilm",
  pwl: {
    baseline_v: 0,
    segments: [
      { kind: "hold", dur_us: 0.5, to_v: 0, phase: "idle", label: "Pre" },
      { kind: "ramp", dur_us: 0.6, to_v: 24, phase: "draw", label: "Draw" },
      { kind: "hold", dur_us: 2.2, to_v: 24, phase: "dwell", label: "Dwell (≈Ta)" },
      { kind: "ramp", dur_us: 0.6, to_v: 0, phase: "release", label: "Release" },
      { kind: "hold", dur_us: 4.1, to_v: 0, phase: "idle", label: "Settle" }
    ]
  },
  triggers: [
    { name: "FIRE_EN", kind: "gate", pulses: [{ start_us: 0.4, dur_us: 3.6, label: "FIRE" }] },
    { name: "STROBE", kind: "strobe", pulses: [{ start_us: 5.5, dur_us: 0.3, label: "CAM" }] }
  ],
  physics: {
    engine: "bogy-talke-1d",
    dt_us: 0.01,
    bogyTalke: { t_a_us: 2.2, r_ref: 0.72, p_cap_v: 15, tau_n_us: 0.45, tau_r_us: 0.12, volume_scale_pl_per_v_us: 0.18 }
  }
}`
  },
  {
    id: "bipolar-cancel",
    title: "2. Bipolar Pull-Push-Cancel",
    titleZh: "2. 双极拉-推-消波波形",
    summary: "Negative reinforce & cancellation tail actively damps residual acoustic ringing after droplet breakoff.",
    summaryZh: "利用反向推挤与消波尾段主动抵消墨腔余震，降低残余声压 RMS。",
    category: "pwl",
    json5: `{
  name: "Bipolar Pull-Push-Cancel",
  mode: "pwl",
  headProfileId: "generic-bulk-bend",
  pwl: {
    baseline_v: 0,
    segments: [
      { kind: "hold", dur_us: 0.5, to_v: 0, phase: "idle" },
      { kind: "ramp", dur_us: 0.7, to_v: 26, phase: "draw", label: "Draw" },
      { kind: "hold", dur_us: 3.8, to_v: 26, phase: "dwell", label: "Dwell" },
      { kind: "ramp", dur_us: 0.7, to_v: -18, phase: "reinforce", label: "Push" },
      { kind: "hold", dur_us: 2.0, to_v: -18, phase: "reinforce" },
      { kind: "ramp", dur_us: 0.6, to_v: 0, phase: "cancel", label: "Cancel" },
      { kind: "hold", dur_us: 3.7, to_v: 0, phase: "idle" }
    ]
  },
  physics: {
    engine: "bogy-talke-1d",
    dt_us: 0.01,
    bogyTalke: { t_a_us: 4.5, r_ref: 0.78, p_cap_v: 18, tau_n_us: 0.8, tau_r_us: 0.25, volume_scale_pl_per_v_us: 0.35 }
  }
}`
  },
  {
    id: "grayscale-multidrop",
    title: "3. Multi-Drop Grayscale (3dpd + Tickle)",
    titleZh: "3. 多灰阶子滴序列（含微震）",
    summary: "Sub-drop slot architecture supporting GL0 non-jetting meniscus tickle and GL1..GL3 multi-drop merging.",
    summaryZh: "子脉冲槽位架构：支持 GL0 防堵微震（Tickle）与 GL1..GL3 多滴合并灰度控制。",
    category: "grayscale",
    json5: `{
  name: "Multi-Drop Grayscale 3dpd",
  mode: "pwl",
  headProfileId: "generic-mems-thinfilm",
  pwl: {
    baseline_v: 0,
    segments: [
      { kind: "hold", dur_us: 0.4, to_v: 0, phase: "idle" },
      { kind: "ramp", dur_us: 0.5, to_v: 22, phase: "draw", label: "S1" },
      { kind: "hold", dur_us: 1.8, to_v: 22, phase: "dwell" },
      { kind: "ramp", dur_us: 0.5, to_v: 0, phase: "release" },
      { kind: "hold", dur_us: 2.0, to_v: 0, phase: "idle" }
    ]
  },
  grayscale: {
    selectedLevel: "GL3",
    slots: [
      {
        id: "tickle",
        label: "Meniscus Tickle",
        segments: [
          { kind: "hold", dur_us: 0.4, to_v: 0, phase: "idle" },
          { kind: "ramp", dur_us: 0.4, to_v: 6, phase: "draw", label: "Tickle" },
          { kind: "hold", dur_us: 1.2, to_v: 6, phase: "dwell" },
          { kind: "ramp", dur_us: 0.4, to_v: 0, phase: "release" },
          { kind: "hold", dur_us: 2.0, to_v: 0, phase: "idle" }
        ]
      },
      {
        id: "drop1",
        label: "Sub-drop 1",
        segments: [
          { kind: "hold", dur_us: 0.3, to_v: 0, phase: "idle" },
          { kind: "ramp", dur_us: 0.5, to_v: 23, phase: "draw", label: "D1" },
          { kind: "hold", dur_us: 1.8, to_v: 23, phase: "dwell" },
          { kind: "ramp", dur_us: 0.5, to_v: 0, phase: "release" },
          { kind: "hold", dur_us: 0.9, to_v: 0, phase: "idle" }
        ]
      },
      {
        id: "drop2",
        label: "Sub-drop 2",
        segments: [
          { kind: "ramp", dur_us: 0.5, to_v: 21, phase: "draw", label: "D2" },
          { kind: "hold", dur_us: 1.7, to_v: 21, phase: "dwell" },
          { kind: "ramp", dur_us: 0.5, to_v: 0, phase: "release" },
          { kind: "hold", dur_us: 0.9, to_v: 0, phase: "idle" }
        ]
      },
      {
        id: "drop3",
        label: "Sub-drop 3",
        segments: [
          { kind: "ramp", dur_us: 0.5, to_v: 20, phase: "draw", label: "D3" },
          { kind: "hold", dur_us: 1.6, to_v: 20, phase: "dwell" },
          { kind: "ramp", dur_us: 0.5, to_v: 0, phase: "release" },
          { kind: "hold", dur_us: 2.0, to_v: 0, phase: "idle" }
        ]
      }
    ],
    levels: [
      { level: "GL0", label: "0 drops (Tickle)", activeSlots: ["tickle"], isTickle: true },
      { level: "GL1", label: "1 sub-drop", activeSlots: ["drop1"] },
      { level: "GL2", label: "2 sub-drops", activeSlots: ["drop1", "drop2"] },
      { level: "GL3", label: "3 sub-drops", activeSlots: ["drop1", "drop2", "drop3"] }
    ]
  },
  physics: {
    engine: "bogy-talke-1d",
    dt_us: 0.01,
    bogyTalke: { t_a_us: 2.2, r_ref: 0.72, p_cap_v: 15, tau_n_us: 0.45, tau_r_us: 0.12, volume_scale_pl_per_v_us: 0.18 }
  }
}`
  },
  {
    id: "shared-wall-differential",
    title: "4. Shared-Wall 3-Track Differential + Cross-Cut",
    titleZh: "4. 共享壁三轨差分与切尾（纯合成教学）",
    summary: "Textbook 3-track unipolar switches (b1/b2/b0) synthesizing bipolar +V/0/-V wall drive with cross-cut tail.",
    summaryZh: "教科书级共享壁三轨开关模型：用纯 0/1 开关减法合成 +V/0/-V 差分墙压，含切尾与三相触发标注。",
    category: "shared-wall",
    json5: `{
  // Synthetic textbook shared-wall 3-track waveform (100% clean-room)
  name: "Shared-Wall 3-Track Differential",
  mode: "shared-wall",
  headProfileId: "generic-shear-sharedwall",
  sharedWall: {
    sclk_ns: 200,
    drive_v: 18.0,
    phaseCount: 3,
    alignment: "right-aligned",
    tracks: {
      activeOn:  "01.......0..............",
      inactive:  "0..........1.....0..1..0",
      activeOff: "0..........1.....0..1..0"
    }
  },
  triggers: [
    {
      name: "PHASE_ABC",
      kind: "bus",
      segments: [
        { start_us: 0, dur_us: 1.6, label: "CycA" },
        { start_us: 1.6, dur_us: 1.6, label: "CycB" },
        { start_us: 3.2, dur_us: 1.6, label: "CycC" }
      ]
    },
    { name: "STROBE", kind: "strobe", pulses: [{ start_us: 3.6, dur_us: 0.2, label: "FLASH" }] }
  ],
  physics: {
    engine: "bogy-talke-1d",
    dt_us: 0.01,
    bogyTalke: { t_a_us: 2.0, r_ref: 0.7, p_cap_v: 16, tau_n_us: 0.45, tau_r_us: 0.14, volume_scale_pl_per_v_us: 0.2 }
  }
}`
  },
  {
    id: "scope-overlay-demo",
    title: "5. Drive Wave + Synthetic Scope Trace",
    titleZh: "5. 理论波 vs 合成示波器实测叠图",
    summary: "Compare ideal PWL design against a realistic RC-rounded, noisy oscilloscope capture with auto-alignment.",
    summaryZh: "演示如何将带边沿圆滑与噪声的示波器实测 CSV 叠合到理论波上，自动对齐并计算 RMSE。",
    category: "diagnostics",
    json5: `{
  name: "Design vs Measured Scope Demo",
  mode: "pwl",
  headProfileId: "generic-mems-thinfilm",
  pwl: {
    baseline_v: 0,
    segments: [
      { kind: "hold", dur_us: 0.5, to_v: 0, phase: "idle" },
      { kind: "ramp", dur_us: 0.4, to_v: 20, phase: "draw", label: "Draw" },
      { kind: "hold", dur_us: 2.2, to_v: 20, phase: "dwell", label: "Dwell" },
      { kind: "ramp", dur_us: 0.4, to_v: -10, phase: "reinforce", label: "Push" },
      { kind: "hold", dur_us: 1.0, to_v: -10, phase: "reinforce" },
      { kind: "ramp", dur_us: 0.5, to_v: 0, phase: "cancel", label: "Cancel" },
      { kind: "hold", dur_us: 2.5, to_v: 0, phase: "idle" }
    ]
  },
  physics: {
    engine: "lem-helmholtz",
    dt_us: 0.01,
    lem: { f_res_khz: 180, zeta: 0.18, gain: 1.6, p_cap_v: 15, tau_n_us: 0.45, volume_scale_pl_per_v_us: 0.18 }
  }
}`
  },
  {
    id: "calibration-sandbox",
    title: "6. Acoustic Calibration Dataset Demo",
    titleZh: "6. 声学模型客户端拟合演示",
    summary: "Pairs with built-in 12-point synthetic (Voltage, Dwell, DropVolume) CSV to benchmark Physics Model vs Linear Baseline.",
    summaryZh: "配合内置 12 组纯合成实验 CSV 数据，在浏览器本地演示声学参数拟合与纯电压线性基线对比。",
    category: "diagnostics",
    json5: `{
  name: "Acoustic Calibration Target",
  mode: "pwl",
  headProfileId: "generic-mems-thinfilm",
  pwl: {
    baseline_v: 0,
    segments: [
      { kind: "hold", dur_us: 0.4, to_v: 0, phase: "idle" },
      { kind: "ramp", dur_us: 0.5, to_v: 22, phase: "draw", label: "Draw" },
      { kind: "hold", dur_us: 2.2, to_v: 22, phase: "dwell", label: "Dwell" },
      { kind: "ramp", dur_us: 0.5, to_v: 0, phase: "release", label: "Release" },
      { kind: "hold", dur_us: 3.4, to_v: 0, phase: "idle" }
    ]
  },
  physics: {
    engine: "bogy-talke-1d",
    dt_us: 0.01,
    bogyTalke: { t_a_us: 2.2, r_ref: 0.72, p_cap_v: 15, tau_n_us: 0.45, tau_r_us: 0.12, volume_scale_pl_per_v_us: 0.18 }
  }
}`
  },
  {
    id: "shared-wall-fine-crosscut",
    title: "7. Fine-Drop Shared-Wall (~1 pL + Cross-Cut)",
    titleZh: "7. 微滴共享壁主动切尾波（~1 pL 级合成）",
    summary: "Synthetic fine-cavity (~1 pL class) shared-wall pulse using active cross-cut tail to curb ligament satellites in low-viscosity fluids.",
    summaryZh: "纯合成 ~1 pL 级微腔共享壁波形：利用主动反相切尾缩短出流尾丝，抑制低黏高 Z 墨水卫星滴。",
    category: "shared-wall",
    json5: `{
  // Synthetic textbook ~1 pL class shared-wall waveform with active cross-cut tail
  name: "Fine-Drop Shared-Wall (~1 pL Cross-Cut)",
  mode: "shared-wall",
  headProfileId: "generic-shared-wall-fine",
  sharedWall: {
    sclk_ns: 180,
    drive_v: 16.0,
    phaseCount: 3,
    alignment: "right-aligned",
    tracks: {
      activeOn:  "01........0..........1..0...",
      inactive:  "0...........1....0..........",
      activeOff: "0...........1....0.........."
    }
  },
  triggers: [
    { name: "FIRE_GATE", kind: "gate", pulses: [{ start_us: 0.18, dur_us: 4.32, label: "SLOT" }] },
    { name: "STROBE", kind: "strobe", pulses: [{ start_us: 3.4, dur_us: 0.25, label: "CAM" }] }
  ],
  physics: {
    engine: "bogy-talke-1d",
    dt_us: 0.01,
    bogyTalke: { t_a_us: 1.8, r_ref: 0.72, p_cap_v: 16.5, tau_n_us: 0.4, tau_r_us: 0.12, volume_scale_pl_per_v_us: 0.04 }
  }
}`
  },
  {
    id: "shared-wall-mid-rjh-grayscale",
    title: "8. Mid-Drop Shared-Wall (~6 pL RJH Grayscale)",
    titleZh: "8. 中滴共享壁右对齐多灰阶（~6 pL RJH）",
    summary: "Synthetic ~6 pL class 3-slot right-aligned (RJH) grayscale shared-wall stack aligning sub-drops to the cycle end.",
    summaryZh: "纯合成 ~6 pL 级共享壁右对齐（RJH）三槽多灰阶序列，各灰阶末子滴对齐周期末端以减小落点偏差。",
    category: "grayscale",
    json5: `{
  // Synthetic textbook ~6 pL class right-aligned (RJH) multi-drop shared-wall grayscale
  name: "Mid-Drop Shared-Wall (~6 pL RJH)",
  mode: "shared-wall",
  headProfileId: "generic-shared-wall-mid",
  sharedWall: {
    sclk_ns: 220,
    drive_v: 17.5,
    phaseCount: 3,
    alignment: "right-aligned",
    tracks: {
      activeOn:  "01.......0..........",
      inactive:  "0..........1.....0..",
      activeOff: "0..........1.....0.."
    }
  },
  grayscale: {
    selectedLevel: "GL3",
    slots: [
      {
        id: "s1",
        label: "Sub-drop 1",
        activeOn:  "01.......0..........",
        inactive:  "0..........1.....0..",
        activeOff: "0..........1.....0.."
      },
      {
        id: "s2",
        label: "Sub-drop 2",
        activeOn:  "01......0...........",
        inactive:  "0.........1.....0...",
        activeOff: "0.........1.....0..."
      },
      {
        id: "s3",
        label: "Sub-drop 3",
        activeOn:  "01......0...........",
        inactive:  "0.........1....0....",
        activeOff: "0.........1....0...."
      }
    ],
    levels: [
      { level: "GL1", label: "1 sub-drop (RJH)", activeSlots: ["s3"] },
      { level: "GL2", label: "2 sub-drops (RJH)", activeSlots: ["s2", "s3"] },
      { level: "GL3", label: "3 sub-drops (RJH)", activeSlots: ["s1", "s2", "s3"] }
    ]
  },
  physics: {
    engine: "bogy-talke-1d",
    dt_us: 0.01,
    bogyTalke: { t_a_us: 2.5, r_ref: 0.74, p_cap_v: 15.0, tau_n_us: 0.55, tau_r_us: 0.15, volume_scale_pl_per_v_us: 0.12 }
  }
}`
  },
  {
    id: "shared-wall-mid-lhj-comparison",
    title: "9. Mid-Drop Shared-Wall (~6 pL LHJ Comparison)",
    titleZh: "9. 中滴共享壁左对齐对比（~6 pL LHJ）",
    summary: "Identical synthetic ~6 pL 3-slot grayscale topology configured left-aligned (LHJ) to contrast early firing and longer settling.",
    summaryZh: "与预设 8 同源的左对齐（LHJ）多灰阶对比：低灰阶子滴优先在周期前端触发，留出更长声学静息余量。",
    category: "grayscale",
    json5: `{
  // Synthetic textbook ~6 pL class left-aligned (LHJ) multi-drop shared-wall comparison
  name: "Mid-Drop Shared-Wall (~6 pL LHJ)",
  mode: "shared-wall",
  headProfileId: "generic-shared-wall-mid",
  sharedWall: {
    sclk_ns: 220,
    drive_v: 17.5,
    phaseCount: 3,
    alignment: "left-aligned",
    tracks: {
      activeOn:  "01.....0............",
      inactive:  "0........1......0...",
      activeOff: "0........1......0..."
    }
  },
  grayscale: {
    selectedLevel: "GL1",
    slots: [
      {
        id: "s1",
        label: "Sub-drop 1 (Short Draw)",
        activeOn:  "01.....0............",
        inactive:  "0........1......0...",
        activeOff: "0........1......0..."
      },
      {
        id: "s2",
        label: "Sub-drop 2",
        activeOn:  "01......0...........",
        inactive:  "0.........1.....0...",
        activeOff: "0.........1.....0..."
      },
      {
        id: "s3",
        label: "Sub-drop 3",
        activeOn:  "01......0...........",
        inactive:  "0.........1....0....",
        activeOff: "0.........1....0...."
      }
    ],
    levels: [
      { level: "GL1", label: "1 sub-drop (LHJ)", activeSlots: ["s1"] },
      { level: "GL2", label: "2 sub-drops (LHJ)", activeSlots: ["s1", "s2"] },
      { level: "GL3", label: "3 sub-drops (LHJ)", activeSlots: ["s1", "s2", "s3"] }
    ]
  },
  physics: {
    engine: "bogy-talke-1d",
    dt_us: 0.01,
    bogyTalke: { t_a_us: 2.5, r_ref: 0.74, p_cap_v: 15.0, tau_n_us: 0.55, tau_r_us: 0.15, volume_scale_pl_per_v_us: 0.12 }
  }
}`
  },
  {
    id: "shared-wall-meniscus-agitation",
    title: "10. Non-Jetting Meniscus Agitation (vOff Safety)",
    titleZh: "10. 非喷射弯月面微扰与离道安全检查",
    summary: "Demonstrates sub-capillary off-channel meniscus tickle (vWallOff != 0) verified by off-channel acoustic simulation and DRC margin checks.",
    summaryZh: "演示共享壁非喷射通道（b0/vOff）弯月面防干涸微扰，验证离道声压峰值严格低于 P_cap 门限。",
    category: "diagnostics",
    json5: `{
  // Synthetic textbook shared-wall waveform with gentle sub-capillary off-channel tickle
  name: "Shared-Wall Meniscus Agitation (vOff Safe)",
  mode: "shared-wall",
  headProfileId: "generic-shared-wall-fine",
  sharedWall: {
    sclk_ns: 140,
    drive_v: 15.0,
    phaseCount: 3,
    alignment: "right-aligned",
    tracks: {
      activeOn:  "01..........0...................",
      inactive:  "0.............1.....0...........",
      activeOff: "0.............1.....0....10....."
    }
  },
  triggers: [
    { name: "OFF_TICKLE", kind: "strobe", pulses: [{ start_us: 3.5, dur_us: 0.14, label: "AGIT" }] }
  ],
  physics: {
    engine: "bogy-talke-1d",
    dt_us: 0.01,
    bogyTalke: { t_a_us: 1.8, r_ref: 0.72, p_cap_v: 16.5, tau_n_us: 0.4, tau_r_us: 0.22, volume_scale_pl_per_v_us: 0.04 }
  }
}`
  }
];

export const SYNTHETIC_SCOPE_CSV = `# Generic Benchtop Oscilloscope Synthetic Export (100% Clean-Room Demo)
Record Length,150
Sample Interval,5e-8
Horizontal Units,s
Vertical Units,V
TIME,CH1
0.000000e+0,0.08
5.000000e-8,0.03
1.000000e-7,-0.04
1.500000e-7,0.02
2.000000e-7,0.05
2.500000e-7,0.01
3.000000e-7,-0.02
3.500000e-7,0.04
4.000000e-7,0.01
4.500000e-7,0.03
5.000000e-7,0.22
5.500000e-7,1.45
6.000000e-7,4.10
6.500000e-7,7.25
7.000000e-7,10.60
7.500000e-7,13.90
8.000000e-7,16.85
8.500000e-7,18.90
9.000000e-7,19.75
9.500000e-7,20.15
1.000000e-6,20.02
1.100000e-6,19.95
1.300000e-6,20.04
1.500000e-6,19.98
1.800000e-6,20.06
2.100000e-6,19.92
2.400000e-6,20.01
2.700000e-6,19.96
3.000000e-6,19.85
3.100000e-6,16.90
3.200000e-6,10.20
3.300000e-6,2.10
3.400000e-6,-5.80
3.500000e-6,-9.75
3.600000e-6,-10.25
3.800000e-6,-9.96
4.100000e-6,-10.04
4.400000e-6,-9.95
4.550000e-6,-7.90
4.700000e-6,-4.20
4.850000e-6,-1.10
5.000000e-6,0.18
5.200000e-6,-0.06
5.500000e-6,0.03
6.000000e-6,-0.02
6.500000e-6,0.01
7.000000e-6,0.00`;

export const SYNTHETIC_CALIBRATION_CSV = `voltage_v,dwell_us,drop_vol_pl,group,waveform_id
18.0,1.4,1.35,batch_a,uni_18v
18.0,2.2,2.18,batch_a,uni_18v_res
18.0,3.2,1.62,batch_a,uni_18v_long
20.0,1.4,1.82,batch_a,uni_20v
20.0,2.2,2.84,batch_a,uni_20v_res
20.0,3.2,2.12,batch_a,uni_20v_long
22.0,1.4,2.38,batch_a,uni_22v
22.0,2.2,3.55,batch_a,uni_22v_res
22.0,3.2,2.68,batch_a,uni_22v_long
24.0,1.4,2.95,batch_a,uni_24v
24.0,2.2,4.31,batch_a,uni_24v_res
24.0,3.2,3.25,batch_a,uni_24v_long`;

export function getPresetDocument(presetId: string): InkWaveDocument | null {
  const found = BUILTIN_PRESETS.find((p) => p.id === presetId);
  if (!found) return null;
  const parsed = parseInkWaveJson5(found.json5);
  return parsed.ok && parsed.doc ? parsed.doc : null;
}
