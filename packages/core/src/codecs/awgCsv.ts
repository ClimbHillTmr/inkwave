import type { CompiledWaveform } from "../types.js";

/**
 * Exports uniform-sampled normalized [-1, +1] CSV compatible with Keysight / Rigol / Tektronix AWGs.
 */
export function exportAwgCsv(compiled: CompiledWaveform): string {
  const absMax = Math.max(1e-6, Math.abs(compiled.vMax), Math.abs(compiled.vMin));
  const vpp = compiled.vMax - compiled.vMin;
  const sampleRateHz = Math.round(1e6 / compiled.dt_us);
  const lines = [
    `# InkWave AWG Normalized Export (Offline simulation only — verify amplifier gain before output)`,
    `# Name: ${compiled.name}`,
    `# SampleRate_Hz: ${sampleRateHz}`,
    `# Recommended_Vpp_V: ${vpp.toFixed(3)}`,
    `# PeakAbs_V: ${absMax.toFixed(3)}`,
    `sample_index,normalized_amplitude`
  ];
  for (let i = 0; i < compiled.v.length; i++) {
    const norm = Math.max(-1, Math.min(1, compiled.v[i] / absMax));
    lines.push(`${i},${norm.toFixed(6)}`);
  }
  return lines.join("\n") + "\n";
}
