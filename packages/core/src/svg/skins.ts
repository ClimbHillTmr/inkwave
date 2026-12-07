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
    panelBg: "#fbfdfb",
    ink: "#19343e",
    muted: "#506872",
    grid: "#e3edef",
    axis: "#7a99a1",
    driveStroke: "#0072B2", // Okabe-Ito Blue
    driveFill: "rgba(0, 114, 178, 0.08)",
    ghostStroke: "#8a9ca3",
    scopeStroke: "#D55E00", // Okabe-Ito Vermilion
    pressureStroke: "#009E73", // Okabe-Ito Bluish Green
    outflowFill: "rgba(230, 159, 0, 0.25)", // Okabe-Ito Orange
    pCapStroke: "#CC79A7", // Okabe-Ito Reddish Purple
    triggerHigh: "#205b6d",
    triggerBusFill: "#dcebef",
    triggerStrobe: "#E69F00",
    trackB1: "#0072B2",
    trackB2: "#D55E00",
    trackB0: "#506872",
    drcError: "#dc2626",
    phaseShading: {
      draw: "rgba(0, 114, 178, 0.06)",
      dwell: "rgba(0, 158, 115, 0.06)",
      release: "rgba(230, 159, 0, 0.07)",
      reinforce: "rgba(213, 94, 0, 0.06)",
      crosscut: "rgba(204, 121, 167, 0.07)",
      cancel: "rgba(86, 180, 233, 0.07)"
    }
  },
  "dark-slides": {
    id: "dark-slides",
    bg: "#11262e",
    panelBg: "#1a3540",
    ink: "#ecf5f4",
    muted: "#9cbbc2",
    grid: "#2b4854",
    axis: "#5b858e",
    driveStroke: "#8bcac8",
    driveFill: "rgba(139, 202, 200, 0.12)",
    ghostStroke: "#76959d",
    scopeStroke: "#f0a368",
    pressureStroke: "#a8cfc1",
    outflowFill: "rgba(240, 163, 104, 0.26)",
    pCapStroke: "#d2b495",
    triggerHigh: "#8bcac8",
    triggerBusFill: "#1d4049",
    triggerStrobe: "#f0a368",
    trackB1: "#8bcac8",
    trackB2: "#f0a368",
    trackB0: "#9cbbc2",
    drcError: "#f87171",
    phaseShading: {
      draw: "rgba(139, 202, 200, 0.08)",
      dwell: "rgba(168, 207, 193, 0.08)",
      release: "rgba(240, 163, 104, 0.08)",
      reinforce: "rgba(210, 180, 149, 0.08)",
      crosscut: "rgba(139, 202, 200, 0.06)",
      cancel: "rgba(168, 207, 193, 0.06)"
    }
  },
  "mono-print": {
    id: "mono-print",
    bg: "#ffffff",
    panelBg: "#ffffff",
    ink: "#111111",
    muted: "#555555",
    grid: "#e5e5e5",
    axis: "#333333",
    driveStroke: "#111111",
    driveFill: "rgba(0, 0, 0, 0.04)",
    ghostStroke: "#888888",
    scopeStroke: "#444444",
    pressureStroke: "#222222",
    outflowFill: "rgba(0, 0, 0, 0.15)",
    pCapStroke: "#666666",
    triggerHigh: "#111111",
    triggerBusFill: "#efefef",
    triggerStrobe: "#111111",
    trackB1: "#111111",
    trackB2: "#444444",
    trackB0: "#777777",
    drcError: "#111111",
    phaseShading: {
      draw: "rgba(0, 0, 0, 0.03)",
      dwell: "rgba(0, 0, 0, 0.05)",
      release: "rgba(0, 0, 0, 0.03)",
      reinforce: "rgba(0, 0, 0, 0.05)",
      crosscut: "rgba(0, 0, 0, 0.02)",
      cancel: "rgba(0, 0, 0, 0.03)"
    },
    dashPressure: "6 3"
  }
};
