import type { SvgSkinId } from "../types.js";

export interface SvgSkin {
  id: SvgSkinId;
  bg: string;
  panelBg: string;
  ink: string;
  muted: string;
  grid: string;
  axis: string;
  driveStroke: string;
  driveFill: string;
  ghostStroke: string;
  scopeStroke: string;
  pressureStroke: string;
  outflowFill: string;
  pCapStroke: string;
  triggerHigh: string;
  triggerBusFill: string;
  triggerStrobe: string;
  trackB1: string;
  trackB2: string;
  trackB0: string;
  drcError: string;
  phaseShading: Record<string, string>;
  dashPressure?: string;
}

/**
 * Subtractive scientific skins aligned with google-gemini/demolab `research-visuals`:
 * - Uniform flat ground (#FFFFFF for light/print, matte #0B0D11 for dark keynotes)
 * - #111111 primary ink, #575B5F secondary text, #D8DCE0 quiet hairlines
 * - Zero tinted panel boxes or gradients; high-separation colorblind-safe data series
 */
export const SVG_SKINS: Record<SvgSkinId, SvgSkin> = {
  "nature-light": {
    id: "nature-light",
    bg: "#FFFFFF",
    panelBg: "#FFFFFF",
    ink: "#111111",
    muted: "#575B5F",
    grid: "#E4E7EB",
    axis: "#8C939D",
    driveStroke: "#0072B2", // Okabe-Ito Blue
    driveFill: "rgba(0, 114, 178, 0.06)",
    ghostStroke: "#7D8590",
    scopeStroke: "#D55E00", // Okabe-Ito Vermilion
    pressureStroke: "#009E73", // Okabe-Ito Bluish Green
    outflowFill: "rgba(230, 159, 0, 0.24)", // Okabe-Ito Orange flat integral fill
    pCapStroke: "#B54D88", // Accessible Reddish Purple
    triggerHigh: "#0B647A",
    triggerBusFill: "#EDF4F6",
    triggerStrobe: "#D97706",
    trackB1: "#0072B2",
    trackB2: "#D55E00",
    trackB0: "#575B5F",
    drcError: "#DC2626",
    phaseShading: {
      draw: "rgba(0, 114, 178, 0.04)",
      dwell: "rgba(0, 158, 115, 0.04)",
      release: "rgba(230, 159, 0, 0.05)",
      reinforce: "rgba(213, 94, 0, 0.04)",
      crosscut: "rgba(181, 77, 136, 0.045)",
      cancel: "rgba(86, 180, 233, 0.045)"
    }
  },
  "dark-slides": {
    id: "dark-slides",
    bg: "#0B0D11",
    panelBg: "#0B0D11",
    ink: "#F3F5F8",
    muted: "#9199A6",
    grid: "#1F242E",
    axis: "#4A5365",
    driveStroke: "#38D9C0",
    driveFill: "rgba(56, 217, 192, 0.08)",
    ghostStroke: "#737D8C",
    scopeStroke: "#FB923C",
    pressureStroke: "#F5B041",
    outflowFill: "rgba(249, 115, 22, 0.26)",
    pCapStroke: "#F472B6",
    triggerHigh: "#38D9C0",
    triggerBusFill: "#16222B",
    triggerStrobe: "#FBBF24",
    trackB1: "#38D9C0",
    trackB2: "#FB923C",
    trackB0: "#9199A6",
    drcError: "#F87171",
    phaseShading: {
      draw: "rgba(56, 217, 192, 0.045)",
      dwell: "rgba(56, 189, 248, 0.045)",
      release: "rgba(245, 176, 65, 0.05)",
      reinforce: "rgba(251, 146, 60, 0.05)",
      crosscut: "rgba(244, 114, 182, 0.045)",
      cancel: "rgba(148, 163, 184, 0.045)"
    }
  },
  "mono-print": {
    id: "mono-print",
    bg: "#FFFFFF",
    panelBg: "#FFFFFF",
    ink: "#111111",
    muted: "#575B5F",
    grid: "#D8DCE0",
    axis: "#333333",
    driveStroke: "#111111",
    driveFill: "rgba(0, 0, 0, 0.035)",
    ghostStroke: "#808080",
    scopeStroke: "#444444",
    pressureStroke: "#222222",
    outflowFill: "rgba(0, 0, 0, 0.14)",
    pCapStroke: "#666666",
    triggerHigh: "#111111",
    triggerBusFill: "#F2F3F5",
    triggerStrobe: "#111111",
    trackB1: "#111111",
    trackB2: "#444444",
    trackB0: "#737373",
    drcError: "#111111",
    phaseShading: {
      draw: "rgba(0, 0, 0, 0.022)",
      dwell: "rgba(0, 0, 0, 0.038)",
      release: "rgba(0, 0, 0, 0.022)",
      reinforce: "rgba(0, 0, 0, 0.038)",
      crosscut: "rgba(0, 0, 0, 0.018)",
      cancel: "rgba(0, 0, 0, 0.022)"
    },
    dashPressure: "6 3"
  }
};
