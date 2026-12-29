import { DEFAULT_SPICE_LADDER_PARAMS } from "../physics/spiceLadder.js";
import type { CompiledWaveform, InkWaveDocument, PwlSegment, SpiceLadderParams } from "../types.js";

export function exportSpicePwl(compiled: CompiledWaveform, sourceName = "Vdrive"): string {
  const header = `* InkWave Offline Simulation Export (Not hardware-certified)\n* Waveform: ${compiled.name}\n`;
  const pairs = compiled.breakpoints
    .map((bp) => `${bp.t_us.toFixed(4)}u ${bp.v.toFixed(4)}`)
    .join(" ");
  return `${header}${sourceName} n_pos n_neg PWL(${pairs})\n`;
}

export interface SpiceChamberNetlistOptions {
  /** SPICE diode saturation current parameter (default 1e-14) */
  diodeIs?: number;
  /**
   * SPICE diode emission coefficient N (default 200, giving ~5.2 Pa thermal voltage
   * for a crisp knee above the explicit Vcap threshold source). Note: standalone
   * zero-Vcap decks use N=65000 per Sivaramakrishnan & Boltryk (2014).
   */
  diodeN?: number;
  /** Transient stop time in microseconds (default duration + 6 us) */
  tranStop_us?: number;
  /** Transient max step in nanoseconds (default 20 ns) */
  tranStep_ns?: number;
}

/**
 * Exports a runnable Ngspice/LTspice .cir equivalent circuit netlist for the symmetric
 * Chamber/2 4-section distributed RLC ladder + meniscus capillary compliance (Cm1) +
 * Laplace threshold rectifier diode (D1) driven by a PWL(...) waveform source.
 *
 * Uses explicit Vcap Laplace threshold with RS = 0.45 * r_n to mirror diodeJetFlow().
 * Standalone zero-Vcap decks in literature use N=65000.
 *
 * Literature basis:
 *   S. Sivaramakrishnan & P. Boltryk, COMSOL Conference Cambridge (2014).
 */
export function exportSpiceChamberNetlist(
  compiled: CompiledWaveform,
  paramsInput?: Partial<SpiceLadderParams>,
  options?: SpiceChamberNetlistOptions
): string {
  const p: SpiceLadderParams = { ...DEFAULT_SPICE_LADDER_PARAMS, ...paramsInput };
  const m = Math.max(1, Math.min(8, Math.round(p.sections_per_half ?? 4)));
  const gain = p.piezo_gain_pa_per_v;
  const baseV = compiled.baseline_v;
  const tranStopUs = options?.tranStop_us ?? Math.max(10, compiled.duration_us + 6);
  const tranStepNs = options?.tranStep_ns ?? 20;
  const diodeIs = options?.diodeIs ?? 1e-14;
  const diodeN = options?.diodeN ?? 200;
  const rJet = Math.max(1e9, 0.45 * p.r_n);

  // Enforce strictly monotonic emitted PWL timestamps (offset duplicates by +0.1 ns)
  let lastTUs = -Infinity;
  const pwlPairs = compiled.breakpoints
    .map((bp) => {
      let tUs = Number(bp.t_us.toFixed(4));
      if (Number.isFinite(lastTUs) && tUs <= lastTUs + 1e-6) {
        tUs = Number((lastTUs + 1e-4).toFixed(4));
      }
      lastTUs = tUs;
      return `${tUs.toFixed(4)}u ${(-gain * (bp.v - baseV)).toFixed(2)}`;
    })
    .join(" ");

  const lines: string[] = [
    `* InkWave v0.5.0 Symmetric Chamber/2 Equivalent Circuit Netlist`,
    `* Offline Simulation Only — Not hardware-certified`,
    `* Waveform: ${compiled.name} (${compiled.mode}, duration=${compiled.duration_us.toFixed(3)} us)`,
    `* Topology: Symmetric Chamber/2 (${m} RLC sections/half) + Cm1 + D1`,
    ``,
    `* Piezo-equivalent pressure drive (1 V == 1 Pa analogy; negative draw -> positive release)`,
    `Vpzt npzt 0 PWL(${pwlPairs})`,
    ``
  ];

  // Left half-branch (supply manifold -> central nozzle node nmid)
  lines.push(`* Left Chamber/2 RLC ladder`);
  lines.push(`Rin_L 0 lm0 ${p.r_in.toExponential(4)}`);
  lines.push(`Lin_L lm0 l0 ${p.l_in.toExponential(4)}`);
  for (let i = 0; i < m; i++) {
    const nextNode = i === m - 1 ? "nmid" : `l${i + 1}`;
    lines.push(`Cc_L${i} l${i} npzt ${p.c_c2.toExponential(4)}`);
    lines.push(`Rc_L${i} l${i} lx${i} ${p.r_c.toExponential(4)}`);
    lines.push(`Lc_L${i} lx${i} ${nextNode} ${p.l_c.toExponential(4)}`);
  }
  lines.push(``);

  // Center node compliance
  lines.push(`* Central cavity compliance node feeding nozzle`);
  lines.push(`Cc_M nmid npzt ${p.c_c2.toExponential(4)}`);
  lines.push(``);

  // Right half-branch (return manifold -> central nozzle node nmid)
  lines.push(`* Right Chamber/2 RLC ladder`);
  lines.push(`Rin_R 0 rm0 ${p.r_in.toExponential(4)}`);
  lines.push(`Lin_R rm0 r0 ${p.l_in.toExponential(4)}`);
  for (let i = 0; i < m; i++) {
    const nextNode = i === m - 1 ? "nmid" : `r${i + 1}`;
    lines.push(`Cc_R${i} r${i} npzt ${p.c_c2.toExponential(4)}`);
    lines.push(`Rc_R${i} r${i} rx${i} ${p.r_c.toExponential(4)}`);
    lines.push(`Lc_R${i} rx${i} ${nextNode} ${p.l_c.toExponential(4)}`);
  }
  lines.push(``);

  // Central nozzle + meniscus compliance Cm1 + Laplace threshold diode D1
  lines.push(`* Nozzle orifice branch, meniscus capillary compliance Cm1, and threshold diode D1`);
  lines.push(`Rn nmid nx ${p.r_n.toExponential(4)}`);
  lines.push(`Ln nx nmen ${p.l_n.toExponential(4)}`);
  lines.push(`Cm1 nmen 0 ${p.c_m.toExponential(4)}`);
  lines.push(`Vcap ncap 0 ${p.p_cap_pa.toFixed(2)}`);
  lines.push(`D1 nmen ncap diode1`);
  lines.push(`Rleak nmen 0 1e18`);
  lines.push(`.model diode1 D(IS=${diodeIs.toExponential(2)} N=${diodeN} RS=${rJet.toExponential(4)})`);
  lines.push(``);
  lines.push(`.options gmin=1e-22 abstol=1e-18 chgtol=1e-24 vntol=1e-6 reltol=1e-4 method=gear`);
  lines.push(`.tran ${tranStepNs.toFixed(1)}n ${tranStopUs.toFixed(2)}u`);
  // In SPICE convention, i(Vcap) is positive flowing ncap -> 0 when D1 conducts forward
  lines.push(`.meas tran p_mid_peak MAX v(nmid)`);
  lines.push(`.meas tran p_men_peak MAX v(nmen)`);
  lines.push(`.meas tran vol_m3 INTEG i(Vcap)`);
  lines.push(`.end`);
  return lines.join("\n") + "\n";
}

function parseSpiceTimeUs(token: string): number {
  const m = token.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([a-zA-Zµ]*)$/);
  if (!m) throw new Error(`Invalid SPICE time token: ${token}`);
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  const mult: Record<string, number> = {
    "": 1e6, // bare SPICE time is seconds -> us; note: bare 0 stays 0
    s: 1e6,
    ms: 1e3,
    m: 1e3,
    us: 1,
    "µs": 1,
    u: 1,
    ns: 1e-3,
    n: 1e-3,
    ps: 1e-6,
    p: 1e-6,
    fs: 1e-9,
    f: 1e-9
  };
  const scale = mult[unit];
  if (scale === undefined) throw new Error(`Unsupported SPICE time unit '${m[2]}'`);
  return val * scale;
}

function parseSpiceVoltageV(token: string): number {
  const m = token.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([a-zA-Zµ]*)$/);
  if (!m) throw new Error(`Invalid SPICE voltage token: ${token}`);
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  const mult: Record<string, number> = {
    "": 1,
    v: 1,
    mv: 1e-3,
    m: 1e-3,
    uv: 1e-6,
    "µv": 1e-6,
    u: 1e-6,
    kv: 1e3,
    k: 1e3,
    meg: 1e6
  };
  const scale = mult[unit];
  if (scale === undefined) throw new Error(`Unsupported SPICE voltage unit '${m[2]}'`);
  return val * scale;
}

export function importSpicePwl(text: string, name = "Imported SPICE PWL"): InkWaveDocument {
  const match = text.match(/PWL\s*\(([\s\S]*?)\)/i);
  if (!match) {
    throw new Error("Could not find PWL(...) block in SPICE text");
  }
  // Strip ONLY SPICE line-continuation '+' at line starts and commas — preserve '+5V' and '1e+3'!
  const cleaned = match[1]
    .replace(/(^|\r?\n)\s*\+/g, " ")
    .replace(/,/g, " ")
    .trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length < 4 || tokens.length % 2 !== 0) {
    throw new Error("PWL(...) must contain an even number of (time, voltage) tokens");
  }
  const pts: Array<{ t_us: number; v: number }> = [];
  for (let i = 0; i < tokens.length; i += 2) {
    pts.push({
      t_us: parseSpiceTimeUs(tokens[i]),
      v: parseSpiceVoltageV(tokens[i + 1])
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
