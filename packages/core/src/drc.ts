import type {
  CompiledWaveform,
  DrcIssue,
  DrcReport,
  HeadProfile,
  SimulationResult
} from "./types.js";

export function runDrc(
  compiled: CompiledWaveform,
  profile: HeadProfile,
  simResult?: SimulationResult,
  customRules?: Array<(c: CompiledWaveform, p: HeadProfile, s?: SimulationResult) => DrcIssue[]>
): DrcReport {
  const issues: DrcIssue[] = [];

  // 1. Voltage bounds
  if (compiled.vMax > profile.vMax_v + 1e-6) {
    issues.push({
      id: "voltage-over-max",
      severity: "error",
      messageKey: "drc.voltageOverMax",
      params: { vMax: Number(compiled.vMax.toFixed(2)), limit: profile.vMax_v }
    });
  }
  if (compiled.vMin < profile.vMin_v - 1e-6) {
    issues.push({
      id: "voltage-under-min",
      severity: "error",
      messageKey: "drc.voltageUnderMin",
      params: { vMin: Number(compiled.vMin.toFixed(2)), limit: profile.vMin_v }
    });
  }

  // 2. Return to baseline
  if (compiled.returnToBaselineError_v > 0.05) {
    issues.push({
      id: "baseline-unreturned",
      severity: "error",
      messageKey: "drc.baselineUnreturned",
      params: { err: Number(compiled.returnToBaselineError_v.toFixed(2)), base: compiled.baseline_v },
      segmentIndex: Math.max(0, compiled.segments.length - 1)
    });
  }

  // 3. PWL slew & min segment duration
  if (compiled.mode === "pwl") {
    compiled.segments.forEach((seg, idx) => {
      if (Math.abs(seg.slew_v_per_us) > profile.maxSlew_v_per_us + 1e-6) {
        issues.push({
          id: "slew-exceeded",
          severity: "error",
          messageKey: "drc.slewExceeded",
          params: {
            seg: idx,
            slew: Number(Math.abs(seg.slew_v_per_us).toFixed(1)),
            limit: profile.maxSlew_v_per_us
          },
          segmentIndex: idx
        });
      }
      if (seg.kind !== "step" && seg.dur_us > 0 && seg.dur_us < profile.minSegment_us - 1e-6) {
        issues.push({
          id: "min-segment-dur",
          severity: "warn",
          messageKey: "drc.minSegmentDur",
          params: {
            seg: idx,
            dur: Number(seg.dur_us.toFixed(3)),
            limit: profile.minSegment_us
          },
          segmentIndex: idx
        });
      }
    });
  }

  // 4. Shared-wall rules
  if (compiled.mode === "shared-wall" && compiled.sharedWall) {
    const sw = compiled.sharedWall;
    if (profile.forbidConcurrentActInact !== false && sw.concurrentActInactIndices.length > 0) {
      issues.push({
        id: "concurrent-edges",
        severity: "error",
        messageKey: "drc.concurrentEdges",
        params: {
          count: sw.concurrentActInactIndices.length,
          firstSample: sw.concurrentActInactIndices[0]
        },
        sampleIndex: sw.concurrentActInactIndices[0]
      });
    }
    const maxEdges = profile.maxTotalEdges ?? 12;
    if (sw.totalEdges > maxEdges) {
      issues.push({
        id: "too-many-edges",
        severity: "warn",
        messageKey: "drc.tooManyEdges",
        params: { edges: sw.totalEdges, limit: maxEdges }
      });
    }
    const minMargin = profile.minMarginSamples ?? 1;
    if (sw.startMarginSamples < minMargin || sw.endMarginSamples < minMargin) {
      issues.push({
        id: "margin-too-small",
        severity: "warn",
        messageKey: "drc.marginTooSmall",
        params: { start: sw.startMarginSamples, end: sw.endMarginSamples, limit: minMargin }
      });
    }
    if (sw.sclk_us < profile.minSegment_us - 1e-6) {
      issues.push({
        id: "sclk-below-min",
        severity: "error",
        messageKey: "drc.sclkBelowMin",
        params: { sclk_ns: sw.sclk_ns, min_ns: Math.round(profile.minSegment_us * 1000) }
      });
    }
  }

  // 5. Theoretical max firing frequency & capacitive power
  const phaseFactor = Math.max(1, profile.phaseCount || 1);
  const effectivePeriodUs = Math.max(0.1, compiled.duration_us * phaseFactor);
  const fMaxKhz = 1000 / effectivePeriodUs;
  // P = 0.5 * f * C * sum(dV^2) (f in Hz, C in F -> W -> mW)
  const capF = profile.capacitance_nf * 1e-9;
  const freqHz = fMaxKhz * 1e3;
  const capPowerMw = 0.5 * freqHz * capF * compiled.sumDeltaV2 * 1e3;

  // 6. Residual oscillation grade
  let residualRms: number | null = null;
  let residualRatio: number | null = null;
  let residualGrade: "low" | "moderate" | "high" | "unknown" = "unknown";

  if (simResult) {
    residualRms = simResult.residual_rms_v_eq;
    const peakSpan = Math.max(1e-6, compiled.vMax - compiled.vMin);
    residualRatio = residualRms / peakSpan;
    if (residualRatio < 0.08) {
      residualGrade = "low";
    } else if (residualRatio < 0.18) {
      residualGrade = "moderate";
    } else {
      residualGrade = "high";
      issues.push({
        id: "high-residual-ringing",
        severity: "warn",
        messageKey: "drc.highResidualRinging",
        params: {
          rms: Number(residualRms.toFixed(2)),
          pct: Number((residualRatio * 100).toFixed(1))
        }
      });
    }
  }

  if (customRules) {
    for (const rule of customRules) {
      issues.push(...rule(compiled, profile, simResult));
    }
  }

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warnCount = issues.filter((i) => i.severity === "warn").length;

  return {
    issues,
    errorCount,
    warnCount,
    metrics: {
      duration_us: compiled.duration_us,
      fMax_khz: fMaxKhz,
      peakSlew_v_per_us: compiled.peakSlew_v_per_us,
      vMin_v: compiled.vMin,
      vMax_v: compiled.vMax,
      capacitivePower_mw: capPowerMw,
      residualRms_v_eq: residualRms,
      residualRatio,
      residualGrade
    }
  };
}
