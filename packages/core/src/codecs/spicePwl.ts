import type { CompiledWaveform, InkWaveDocument, PwlSegment } from "../types.js";

export function exportSpicePwl(compiled: CompiledWaveform, sourceName = "Vdrive"): string {
  const header = `* InkWave Offline Simulation Export (Not hardware-certified)\n* Waveform: ${compiled.name}\n`;
  const pairs = compiled.breakpoints
    .map((bp) => `${bp.t_us.toFixed(4)}u ${bp.v.toFixed(4)}`)
    .join(" ");
  return `${header}${sourceName} n_pos n_neg PWL(${pairs})\n`;
}

function parseSpiceUnitNumber(token: string): number {
  const m = token.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([a-zA-Zµ]*)$/);
  if (!m) throw new Error(`Invalid SPICE number token: ${token}`);
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  const mult: Record<string, number> = {
    "": 1,
    s: 1e6,
    ms: 1e3,
    us: 1,
    "µs": 1,
    u: 1,
    ns: 1e-3,
    ps: 1e-6,
    v: 1,
    mv: 1e-3,
    kv: 1e3
  };
  const scale = mult[unit];
  if (scale === undefined) throw new Error(`Unsupported SPICE unit '${m[2]}'`);
  return val * scale;
}

export function importSpicePwl(text: string, name = "Imported SPICE PWL"): InkWaveDocument {
  const match = text.match(/PWL\s*\(([\s\S]*?)\)/i);
  if (!match) {
    throw new Error("Could not find PWL(...) block in SPICE text");
  }
  const tokens = match[1]
    .replace(/[,+]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length < 4 || tokens.length % 2 !== 0) {
    throw new Error("PWL(...) must contain an even number of (time, voltage) tokens");
  }
  const pts: Array<{ t_us: number; v: number }> = [];
  for (let i = 0; i < tokens.length; i += 2) {
    pts.push({
      t_us: parseSpiceUnitNumber(tokens[i]),
      v: parseSpiceUnitNumber(tokens[i + 1])
    });
  }

  const segments: PwlSegment[] = [];
  for (let i = 1; i < pts.length; i++) {
    const dt = Math.max(0, pts[i].t_us - pts[i - 1].t_us);
    const prevV = pts[i - 1].v;
    const nextV = pts[i].v;
    const kind: PwlSegment["kind"] =
      dt < 1e-6 ? "step" : Math.abs(nextV - prevV) < 1e-6 ? "hold" : "ramp";
    segments.push({
      kind,
      dur_us: Number(dt.toFixed(4)),
      to_v: Number(nextV.toFixed(4))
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
