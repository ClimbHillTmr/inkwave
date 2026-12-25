import type {
  BitTrackInput,
  CompiledGrayscaleTrace,
  CompiledSegment,
  CompiledSharedWall,
  CompiledWaveform,
  InkWaveDocument,
  PwlSegment,
  SharedWallAlignment,
  TriggerLane
} from "./types.js";

const DEFAULT_DT_US = 0.01;
const MIN_STEP_TRANSITION_US = 0.001; // 1 ns physical floor for ideal instantaneous steps

export function parseBitTrack(input: BitTrackInput): number[] {
  if (Array.isArray(input)) {
    return input.map((v) => (Number(v) ? 1 : 0));
  }
  const bits: number[] = [];
  let last = 0;
  for (const ch of input) {
    if (ch === "0" || ch === "l" || ch === "L") {
      last = 0;
      bits.push(0);
    } else if (ch === "1" || ch === "h" || ch === "H") {
      last = 1;
      bits.push(1);
    } else if (ch === ".") {
      bits.push(last);
    } else if (/\s/.test(ch)) {
      continue;
    } else {
      throw new Error(`Unsupported shared-wall track character '${ch}'`);
    }
  }
  return bits;
}

export function encodeBitTrackString(bits: number[]): string {
  if (bits.length === 0) return "";
  let out = "";
  let prev = -1;
  for (const b of bits) {
    const bit = b ? 1 : 0;
    out += bit === prev ? "." : String(bit);
    prev = bit;
  }
  return out;
}

function assertEqualTrackLengths(
  b1: number[],
  b0: number[],
  b2: number[],
  contextLabel: string
): number {
  if (b1.length !== b0.length || b1.length !== b2.length) {
    throw new Error(
      `${contextLabel} track length mismatch: activeOn=${b1.length}, activeOff=${b0.length}, inactive=${b2.length}. All three shared-wall tracks must have equal length.`
    );
  }
  if (b1.length === 0) {
    throw new Error(`${contextLabel} tracks must have at least 1 sample`);
  }
  return b1.length;
}

function padBitsForAlignment(
  bits: number[],
  targetLen: number,
  alignment: SharedWallAlignment
): number[] {
  if (bits.length >= targetLen) return bits;
  const pad = new Array<number>(targetLen - bits.length).fill(0);
  return alignment === "right-aligned" ? [...pad, ...bits] : [...bits, ...pad];
}

function resolvePwlSegments(
  segments: PwlSegment[],
  baseline_v: number
): {
  compiledSegs: CompiledSegment[];
  breakpoints: Array<{ t_us: number; v: number }>;
  duration_us: number;
} {
  let t = 0;
  let v = baseline_v;
  const compiledSegs: CompiledSegment[] = [];
  const breakpoints: Array<{ t_us: number; v: number }> = [{ t_us: 0, v: baseline_v }];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const vStart = v;
    const vEnd = seg.to_v;
    const dv = vEnd - vStart;
    let dur = 0;

    if (seg.kind === "step") {
      dur = 0;
    } else if (typeof seg.dur_us === "number") {
      dur = Math.max(0, seg.dur_us);
    } else if (typeof seg.slew_v_per_us === "number") {
      if (Math.abs(dv) < 1e-12) {
        dur = 0;
      } else {
        const slewMag = Math.abs(seg.slew_v_per_us);
        if (slewMag < 1e-9) {
          throw new Error(`Segment ${i} has zero slew_v_per_us with non-zero voltage change`);
        }
        dur = Math.abs(dv) / slewMag;
      }
    }

    const tStart = t;
    const tEnd = t + dur;
    // Instantaneous steps (dur <= 1e-12 with non-zero dV) must not bypass slew-rate DRC
    const slew =
      dur > 1e-12
        ? dv / dur
        : Math.abs(dv) > 1e-9
          ? dv / MIN_STEP_TRANSITION_US
          : 0;
    compiledSegs.push({
      index: i,
      tStart_us: tStart,
      tEnd_us: tEnd,
      dur_us: dur,
      vStart,
      vEnd,
      slew_v_per_us: slew,
      kind: seg.kind,
      phase: seg.phase,
      label: seg.label
    });
    breakpoints.push({ t_us: tEnd, v: vEnd });
    t = tEnd;
    v = vEnd;
  }

  return { compiledSegs, breakpoints, duration_us: t };
}

function sampleBreakpoints(
  breakpoints: Array<{ t_us: number; v: number }>,
  duration_us: number,
  dt_us: number
): { t_us: Float64Array; v: Float64Array } {
  const totalDur = Math.max(duration_us, dt_us);
  const n = Math.max(2, Math.floor(totalDur / dt_us) + 1);
  const tArr = new Float64Array(n);
  const vArr = new Float64Array(n);

  let bpIdx = 0;
  for (let k = 0; k < n; k++) {
    const tk = k * dt_us;
    tArr[k] = tk;
    while (bpIdx + 1 < breakpoints.length && breakpoints[bpIdx + 1].t_us < tk - 1e-12) {
      bpIdx++;
    }
    if (bpIdx + 1 >= breakpoints.length) {
      vArr[k] = breakpoints[breakpoints.length - 1].v;
      continue;
    }
    // Handle vertical steps at exact timestamp
    while (
      bpIdx + 1 < breakpoints.length &&
      Math.abs(breakpoints[bpIdx + 1].t_us - breakpoints[bpIdx].t_us) < 1e-12 &&
      tk >= breakpoints[bpIdx + 1].t_us - 1e-12
    ) {
      bpIdx++;
    }
    if (bpIdx + 1 >= breakpoints.length) {
      vArr[k] = breakpoints[breakpoints.length - 1].v;
      continue;
    }
    const p0 = breakpoints[bpIdx];
    const p1 = breakpoints[bpIdx + 1];
    const span = p1.t_us - p0.t_us;
    if (span <= 1e-12) {
      vArr[k] = p1.v;
    } else {
      const alpha = Math.min(1, Math.max(0, (tk - p0.t_us) / span));
      vArr[k] = p0.v + (p1.v - p0.v) * alpha;
    }
  }
  return { t_us: tArr, v: vArr };
}

export function compileWaveform(
  doc: InkWaveDocument,
  options?: { dt_us?: number; grayscaleLevel?: string }
): CompiledWaveform {
  const dt_us = Math.max(0.001, options?.dt_us ?? doc.physics?.dt_us ?? DEFAULT_DT_US);
  const triggers: TriggerLane[] = doc.triggers ? structuredClone(doc.triggers) : [];

  if (doc.mode === "pwl") {
    if (!doc.pwl) {
      throw new Error("Missing pwl specification");
    }
    const baseline_v = doc.pwl.baseline_v ?? 0;
    let segmentsToCompile = doc.pwl.segments;
    let grayscaleTraces: CompiledGrayscaleTrace[] | undefined;
    let selectedGrayscale: string | undefined;
    let maxGrayscaleSlots = 1;
    let grayscaleCycleDuration_us: number | undefined;

    if (doc.grayscale && doc.grayscale.levels.length > 0 && doc.grayscale.slots.length > 0) {
      selectedGrayscale =
        options?.grayscaleLevel ?? doc.grayscale.selectedLevel ?? doc.grayscale.levels[0].level;
      const slotMap = new Map(doc.grayscale.slots.map((s) => [s.id, s]));

      let maxDur = 0;
      grayscaleTraces = doc.grayscale.levels.map((lvl) => {
        maxGrayscaleSlots = Math.max(maxGrayscaleSlots, lvl.activeSlots.length || 1);
        const segs: PwlSegment[] = [];
        for (const slotId of lvl.activeSlots) {
          const slot = slotMap.get(slotId);
          if (slot?.segments) {
            segs.push(...slot.segments);
          }
        }
        const effective = segs.length > 0 ? segs : doc.pwl!.segments;
        const resolved = resolvePwlSegments(effective, baseline_v);
        if (resolved.duration_us > maxDur) maxDur = resolved.duration_us;
        return {
          level: lvl.level,
          label: lvl.label,
          isTickle: lvl.isTickle,
          breakpoints: resolved.breakpoints
        };
      });
      grayscaleCycleDuration_us = maxDur > 0 ? maxDur : undefined;

      const activeLvl =
        doc.grayscale.levels.find((l) => l.level === selectedGrayscale) ?? doc.grayscale.levels[0];
      selectedGrayscale = activeLvl.level;
      const combined: PwlSegment[] = [];
      for (const slotId of activeLvl.activeSlots) {
        const slot = slotMap.get(slotId);
        if (slot?.segments) {
          combined.push(...slot.segments);
        }
      }
      if (combined.length > 0) {
        segmentsToCompile = combined;
      }
    }

    const { compiledSegs, breakpoints, duration_us } = resolvePwlSegments(
      segmentsToCompile,
      baseline_v
    );
    const { t_us, v } = sampleBreakpoints(breakpoints, duration_us, dt_us);

    let vMin = Infinity;
    let vMax = -Infinity;
    for (let i = 0; i < v.length; i++) {
      if (v[i] < vMin) vMin = v[i];
      if (v[i] > vMax) vMax = v[i];
    }
    let peakSlew = 0;
    let sumDeltaV2 = 0;
    for (const seg of compiledSegs) {
      peakSlew = Math.max(peakSlew, Math.abs(seg.slew_v_per_us));
      const dv = seg.vEnd - seg.vStart;
      sumDeltaV2 += dv * dv;
    }
    const lastV = breakpoints[breakpoints.length - 1]?.v ?? baseline_v;

    return {
      name: doc.name,
      mode: "pwl",
      duration_us,
      dt_us,
      t_us,
      v,
      breakpoints,
      segments: compiledSegs,
      grayscaleTraces,
      selectedGrayscale,
      maxGrayscaleSlots,
      grayscaleCycleDuration_us: grayscaleCycleDuration_us ?? duration_us,
      triggers,
      vMin,
      vMax,
      peakSlew_v_per_us: peakSlew,
      sumDeltaV2,
      returnToBaselineError_v: Math.abs(lastV - baseline_v),
      baseline_v
    };
  }

  // mode === "shared-wall"
  if (!doc.sharedWall) {
    throw new Error("Missing sharedWall specification");
  }
  const sw = doc.sharedWall;
  const sclk_us = sw.sclk_ns * 1e-3;
  const drive_v = sw.drive_v;
  const phaseCount = Math.max(1, Math.round(sw.phaseCount ?? 3));
  const alignment: SharedWallAlignment = sw.alignment ?? "right-aligned";

  let b1 = parseBitTrack(sw.tracks.activeOn);
  let b0 = parseBitTrack(sw.tracks.activeOff);
  let b2 = parseBitTrack(sw.tracks.inactive);
  assertEqualTrackLengths(b1, b0, b2, "Shared-wall base");

  let selectedGrayscale: string | undefined;
  let grayscaleTraces: CompiledGrayscaleTrace[] | undefined;
  let maxGrayscaleSlots = 1;
  let activeSlotCount = 1;

  if (doc.grayscale && doc.grayscale.levels.length > 0 && doc.grayscale.slots.length > 0) {
    selectedGrayscale =
      options?.grayscaleLevel ?? doc.grayscale.selectedLevel ?? doc.grayscale.levels[0].level;
    const slotMap = new Map(doc.grayscale.slots.map((s) => [s.id, s]));

    const buildLevelBits = (activeSlotIds: string[], levelName: string) => {
      const onBits: number[] = [];
      const offBits: number[] = [];
      const inactBits: number[] = [];
      let usedSlots = 0;
      for (const sid of activeSlotIds) {
        const slot = slotMap.get(sid);
        if (!slot || !slot.activeOn || !slot.activeOff || !slot.inactive) continue;
        const sOn = parseBitTrack(slot.activeOn);
        const sOff = parseBitTrack(slot.activeOff);
        const sIn = parseBitTrack(slot.inactive);
        assertEqualTrackLengths(sOn, sOff, sIn, `Shared-wall grayscale slot '${sid}' (${levelName})`);
        onBits.push(...sOn);
        offBits.push(...sOff);
        inactBits.push(...sIn);
        usedSlots++;
      }
      return { onBits, offBits, inactBits, usedSlots };
    };

    const builtLevels = doc.grayscale.levels.map((lvl) => {
      const built = buildLevelBits(lvl.activeSlots, lvl.level);
      maxGrayscaleSlots = Math.max(maxGrayscaleSlots, built.usedSlots || 1);
      return { lvl, built };
    });

    const totalFrameSamples = Math.max(
      0,
      ...builtLevels.map((entry) => entry.built.onBits.length)
    );

    if (totalFrameSamples > 0) {
      grayscaleTraces = builtLevels.map(({ lvl, built }) => {
        const paddedOn = padBitsForAlignment(built.onBits, totalFrameSamples, alignment);
        const paddedInact = padBitsForAlignment(built.inactBits, totalFrameSamples, alignment);
        const bps: Array<{ t_us: number; v: number }> = [];
        for (let i = 0; i < totalFrameSamples; i++) {
          const vw = (paddedOn[i] - paddedInact[i]) * drive_v;
          bps.push({ t_us: i * sclk_us, v: vw });
          bps.push({ t_us: (i + 1) * sclk_us, v: vw });
        }
        return {
          level: lvl.level,
          label: lvl.label,
          isTickle: lvl.isTickle,
          breakpoints: bps
        };
      });

      const activeEntry =
        builtLevels.find((e) => e.lvl.level === selectedGrayscale) ?? builtLevels[0];
      selectedGrayscale = activeEntry.lvl.level;
      if (activeEntry.built.onBits.length > 0) {
        b1 = padBitsForAlignment(activeEntry.built.onBits, totalFrameSamples, alignment);
        b0 = padBitsForAlignment(activeEntry.built.offBits, totalFrameSamples, alignment);
        b2 = padBitsForAlignment(activeEntry.built.inactBits, totalFrameSamples, alignment);
        activeSlotCount = Math.max(1, activeEntry.built.usedSlots);
      }
    }
  }

  const nSamples = assertEqualTrackLengths(b1, b0, b2, "Shared-wall compiled");

  const vWallOn = b1.map((val, i) => (val - b2[i]) * drive_v);
  const vWallOff = b0.map((val, i) => (val - b2[i]) * drive_v);

  let edgesOn = 0;
  let edgesOff = 0;
  let edgesInactive = 0;
  const concurrentActInactIndices: number[] = [];
  for (let i = 1; i < nSamples; i++) {
    const actChanged = b1[i] !== b1[i - 1];
    const offChanged = b0[i] !== b0[i - 1];
    const inactChanged = b2[i] !== b2[i - 1];
    if (actChanged) edgesOn++;
    if (offChanged) edgesOff++;
    if (inactChanged) edgesInactive++;
    if (actChanged && inactChanged) {
      concurrentActInactIndices.push(i);
    }
  }

  let startMarginSamples = 0;
  while (startMarginSamples < nSamples && vWallOn[startMarginSamples] === 0) {
    startMarginSamples++;
  }
  let endMarginSamples = 0;
  while (endMarginSamples < nSamples && vWallOn[nSamples - 1 - endMarginSamples] === 0) {
    endMarginSamples++;
  }

  const duration_us = nSamples * sclk_us;
  const breakpoints: Array<{ t_us: number; v: number }> = [{ t_us: 0, v: vWallOn[0] }];
  const segments: CompiledSegment[] = [];
  let sumDeltaV2 = 0;
  let prevV = 0;

  for (let i = 0; i < nSamples; i++) {
    const t0 = i * sclk_us;
    const t1 = (i + 1) * sclk_us;
    const vi = vWallOn[i];
    if (i === 0) {
      sumDeltaV2 += vi * vi;
    } else if (vi !== prevV) {
      const dv = vi - prevV;
      sumDeltaV2 += dv * dv;
      breakpoints.push({ t_us: t0, v: vi });
    }
    breakpoints.push({ t_us: t1, v: vi });
    segments.push({
      index: i,
      tStart_us: t0,
      tEnd_us: t1,
      dur_us: sclk_us,
      vStart: vi,
      vEnd: vi,
      slew_v_per_us: 0,
      kind: "hold",
      phase: vi > 0 ? "draw" : vi < 0 ? "reinforce" : "idle"
    });
    prevV = vi;
  }

  const totalGrid = Math.floor(duration_us / dt_us) + 1;
  const t_us = new Float64Array(totalGrid);
  const v = new Float64Array(totalGrid);
  const vOff = new Float64Array(totalGrid);
  for (let k = 0; k < totalGrid; k++) {
    const tk = k * dt_us;
    t_us[k] = tk;
    const idx = Math.min(nSamples - 1, Math.floor(tk / sclk_us + 1e-12));
    v[k] = vWallOn[idx];
    vOff[k] = vWallOff[idx];
  }

  const swCompiled: CompiledSharedWall = {
    sclk_ns: sw.sclk_ns,
    sclk_us,
    drive_v,
    phaseCount,
    alignment,
    slotCount: activeSlotCount,
    nSamples,
    b1_activeOn: b1,
    b0_activeOff: b0,
    b2_inactive: b2,
    vWallOn,
    vWallOff,
    edgesOn,
    edgesOff,
    edgesInactive,
    totalEdges: edgesOn + edgesOff + edgesInactive,
    concurrentActInactIndices,
    startMarginSamples,
    endMarginSamples
  };

  return {
    name: doc.name,
    mode: "shared-wall",
    duration_us,
    dt_us,
    t_us,
    v,
    vOff,
    breakpoints,
    segments,
    sharedWall: swCompiled,
    grayscaleTraces,
    selectedGrayscale,
    maxGrayscaleSlots,
    grayscaleCycleDuration_us: duration_us,
    triggers,
    vMin: Math.min(...vWallOn),
    vMax: Math.max(...vWallOn),
    peakSlew_v_per_us: drive_v / Math.max(0.02, sclk_us * 0.15),
    sumDeltaV2,
    returnToBaselineError_v: Math.abs(vWallOn[nSamples - 1]),
    baseline_v: 0
  };
}
