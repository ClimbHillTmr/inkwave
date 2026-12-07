import type { CompiledWaveform, InkWaveDocument, PwlSegment } from "../types.js";

export function exportGenericCsv(compiled: CompiledWaveform): string {
  const lines = [
    `# InkWave Offline Waveform CSV (Not hardware-certified)`,
    `# Name: ${compiled.name}`,
    `t_ns,V_mV`
  ];
  for (const bp of compiled.breakpoints) {
    lines.push(`${(bp.t_us * 1000).toFixed(2)},${(bp.v * 1000).toFixed(2)}`);
  }
  return lines.join("\n") + "\n";
}

export function importGenericCsv(csvText: string, name = "Imported CSV Waveform"): InkWaveDocument {
  const rows = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
  if (rows.length < 2) {
    throw new Error("CSV must have a header and at least 2 points");
  }
  const header = rows[0].toLowerCase();
  const timeInNs = header.includes("ns");
  const voltInMv = header.includes("mv");

  const pts: Array<{ t_us: number; v: number }> = [];
  for (let i = 1; i < rows.length; i++) {
    const parts = rows[i].split(",").map((p) => Number(p.trim()));
    if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) continue;
    pts.push({
      t_us: timeInNs ? parts[0] * 1e-3 : parts[0],
      v: voltInMv ? parts[1] * 1e-3 : parts[1]
    });
  }
  if (pts.length < 2) {
    throw new Error("No valid numeric (t, V) rows found in CSV");
  }

  const segments: PwlSegment[] = [];
  for (let i = 1; i < pts.length; i++) {
    const dt = Math.max(0, pts[i].t_us - pts[i - 1].t_us);
    const kind: PwlSegment["kind"] =
      dt < 1e-6 ? "step" : Math.abs(pts[i].v - pts[i - 1].v) < 1e-6 ? "hold" : "ramp";
    segments.push({
      kind,
      dur_us: Number(dt.toFixed(4)),
      to_v: Number(pts[i].v.toFixed(4))
    });
  }

  return {
    name,
    mode: "pwl",
    pwl: {
      baseline_v: Number(pts[0].v.toFixed(4)),
      segments
    }
  };
}
