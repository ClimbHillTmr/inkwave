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

export const SVG_SKINS: Record<SvgSkinId, SvgSkin> = {
  "nature-light": {
    id: "nature-light",
    bg: "#ffffff",
    panelBg: "#fafcfc",
    ink: "#132933",
    muted: "#4d6772",
    grid: "#e2ecef",
    axis: "#88a4ad",
    driveStroke: "#0072B2", // Okabe-Ito Blue
    driveFill: "rgba(0, 114, 178, 0.10)",
    ghostStroke: "#7f969e",
    scopeStroke: "#D55E00", // Okabe-Ito Vermilion
    pressureStroke: "#009E73", // Okabe-Ito Bluish Green
    outflowFill: "rgba(230, 159, 0, 0.28)", // Okabe-Ito Orange
    pCapStroke: "#CC79A7", // Okabe-Ito Reddish Purple
    triggerHigh: "#1b5e72",
    triggerBusFill: "#ddeef2",
    triggerStrobe: "#d97706",
    trackB1: "#0072B2",
    trackB2: "#D55E00",
    trackB0: "#546e78",
    drcError: "#dc2626",
    phaseShading: {
      draw: "rgba(0, 114, 178, 0.055)",
      dwell: "rgba(0, 158, 115, 0.055)",
      release: "rgba(230, 159, 0, 0.065)",
      reinforce: "rgba(213, 94, 0, 0.055)",
      crosscut: "rgba(204, 121, 167, 0.065)",
      cancel: "rgba(86, 180, 233, 0.065)"
    }
  },
  "dark-slides": {
    id: "dark-slides",
    bg: "#0b161c",
    panelBg: "#102029",
    ink: "#edf6f7",
    muted: "#8fb0ba",
    grid: "#1d3541",
    axis: "#4b7482",
    driveStroke: "#38d9c0", // High-clarity cyan-teal drive
    driveFill: "rgba(56, 217, 192, 0.14)",
    ghostStroke: "#74929c",
    scopeStroke: "#fb923c", // Distinct warm orange scope trace
    pressureStroke: "#f5b041", // Distinct warm amber acoustic pressure
    outflowFill: "rgba(249, 115, 22, 0.30)", // Crisp ejection zone
    pCapStroke: "#f472b6", // Distinct rose capillary threshold
    triggerHigh: "#38d9c0",
    triggerBusFill: "#16323e",
    triggerStrobe: "#fbbf24",
    trackB1: "#38d9c0",
    trackB2: "#fb923c",
    trackB0: "#8fb0ba",
    drcError: "#f87171",
    phaseShading: {
      draw: "rgba(56, 217, 192, 0.06)",
      dwell: "rgba(56, 189, 248, 0.06)",
      release: "rgba(245, 176, 65, 0.07)",
      reinforce: "rgba(251, 146, 60, 0.065)",
      crosscut: "rgba(244, 114, 182, 0.06)",
      cancel: "rgba(148, 163, 184, 0.06)"
    }
  },
  "mono-print": {
    id: "mono-print",
    bg: "#ffffff",
    panelBg: "#ffffff",
    ink: "#111111",
    muted: "#525252",
    grid: "#e6e6e6",
    axis: "#333333",
    driveStroke: "#111111",
    driveFill: "rgba(0, 0, 0, 0.045)",
    ghostStroke: "#888888",
    scopeStroke: "#444444",
    pressureStroke: "#222222",
    outflowFill: "rgba(0, 0, 0, 0.16)",
    pCapStroke: "#666666",
    triggerHigh: "#111111",
    triggerBusFill: "#efefef",
    triggerStrobe: "#111111",
    trackB1: "#111111",
    trackB2: "#444444",
    trackB0: "#777777",
    drcError: "#111111",
    phaseShading: {
      draw: "rgba(0, 0, 0, 0.028)",
      dwell: "rgba(0, 0, 0, 0.045)",
      release: "rgba(0, 0, 0, 0.028)",
      reinforce: "rgba(0, 0, 0, 0.045)",
      crosscut: "rgba(0, 0, 0, 0.02)",
      cancel: "rgba(0, 0, 0, 0.028)"
    },
    dashPressure: "6 3"
  }
};
