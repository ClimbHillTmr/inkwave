import type {
  CompiledWaveform,
  DrcIssue,
  DrcOptions,
  DrcReport,
  DrcRulePlugin,
  HeadProfile,
  SimulationResult
} from "./types.js";

export function runDrc(
  compiled: CompiledWaveform,
  profile: HeadProfile,
  simResult?: SimulationResult,
  customRulesOrOptions?: DrcRulePlugin[] | DrcOptions
): DrcReport {
  const options: DrcOptions = Array.isArray(customRulesOrOptions)
    ? { customRules: customRulesOrOptions }
    : customRulesOrOptions ?? {};
  const customRules = options.customRules;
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

  // 3. PWL slew & min segment duration (including instantaneous step slew check)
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
    // Scale per-slot edge budget cleanly when compiling multi-slot grayscale shared-wall cycles
    const maxEdges = (profile.maxTotalEdges ?? 12) * Math.max(1, sw.slotCount);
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

  // 5. Phase- and grayscale-slot-aware max firing frequency, scan speed ceiling & capacitive power
  const phaseFactor = Math.max(1, compiled.sharedWall?.phaseCount ?? profile.phaseCount ?? 1);
  const slotCount = Math.max(1, compiled.maxGrayscaleSlots ?? compiled.sharedWall?.slotCount ?? 1);
  const singleSlotDurationUs = Math.max(0.1, compiled.duration_us * phaseFactor);
  const singleSlotFMaxKhz = 1000 / singleSlotDurationUs;
  const fullCycleDurationUs = Math.max(
    compiled.duration_us,
    compiled.grayscaleCycleDuration_us ?? compiled.duration_us
  );
  const effectivePeriodUs = Math.max(0.1, fullCycleDurationUs * phaseFactor);
  const fMaxKhz = 1000 / effectivePeriodUs;

  const targetDpi = Math.max(1, options.targetDpi ?? profile.defaultTargetDpi ?? 360);
  // v_max (mm/s) = f_max (Hz) * (25.4 mm / targetDpi)
  const maxScanSpeedMmS = fMaxKhz * 1000 * (25.4 / targetDpi);

  // P = 0.5 * f * C * sum(dV^2) (f in Hz, C in F -> W -> mW)
  const capF = profile.capacitance_nf * 1e-9;
  const freqHz = fMaxKhz * 1e3;
  const capPowerMw = 0.5 * freqHz * capF * compiled.sumDeltaV2 * 1e3;

  // 6. Residual oscillation grade & off-channel non-jetting safety check
  let residualRms: number | null = null;
  let residualRatio: number | null = null;
  let residualGrade: "low" | "moderate" | "high" | "unknown" = "unknown";
  let offChannelPeak: number | null = null;
  let offChannelMargin: number | null = null;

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

    if (simResult.offChannel) {
      const off = simResult.offChannel;
      offChannelPeak = off.p_peak_v_eq;
      offChannelMargin = off.jetting_margin_v_eq;
      const warnRatio = profile.offChannelWarnRatio ?? 0.85;
      if (off.p_peak_v_eq >= simResult.p_cap_v || off.drop_vol_pl > 0) {
        issues.push({
          id: "off-channel-jetting-risk",
          severity: "error",
          messageKey: "drc.offChannelJettingRisk",
          params: {
            pPeak: Number(off.p_peak_v_eq.toFixed(2)),
            pCap: Number(simResult.p_cap_v.toFixed(2)),
            margin: Number(off.jetting_margin_v_eq.toFixed(2))
          }
        });
      } else if (off.p_peak_v_eq >= warnRatio * simResult.p_cap_v) {
        issues.push({
          id: "off-channel-jetting-risk",
          severity: "warn",
          messageKey: "drc.offChannelJettingMarginLow",
          params: {
            pPeak: Number(off.p_peak_v_eq.toFixed(2)),
            pCap: Number(simResult.p_cap_v.toFixed(2)),
            margin: Number(off.jetting_margin_v_eq.toFixed(2))
          }
        });
      }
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
      slotCount,
      singleSlotFMax_khz: singleSlotFMaxKhz,
      fMax_khz: fMaxKhz,
      targetDpi,
      maxScanSpeed_mm_s: maxScanSpeedMmS,
      peakSlew_v_per_us: compiled.peakSlew_v_per_us,
      vMin_v: compiled.vMin,
      vMax_v: compiled.vMax,
      capacitivePower_mw: capPowerMw,
      residualRms_v_eq: residualRms,
      residualRatio,
      residualGrade,
      offChannelPeak_v_eq: offChannelPeak,
      offChannelMargin_v_eq: offChannelMargin
    }
  };
}
