import { useMemo, useRef, useState, type CSSProperties } from "react";
import {
  WAVEFORM_LAYOUT,
  computeRenderMaxTimeUs,
  renderWaveformSvg,
  type CompiledWaveform,
  type ScopeAlignment,
  type ScopeTrace,
  type SimulationResult,
  type SvgSkinId
} from "@inkwave/core";
import type { Lang } from "../i18n/dict.js";

interface Props {
  compiled: CompiledWaveform;
  sim: SimulationResult;
  skin: SvgSkinId;
  lang: Lang;
  showTriggers: boolean;
  showAcoustic: boolean;
  showGrayscaleOverlay?: boolean;
  hasGrayscale?: boolean;
  ghostOverlay: CompiledWaveform | null;
  scopeOverlay: { trace: ScopeTrace; alignment: ScopeAlignment } | null;
  drcErrorSegments: number[];
  hoverTimeUs: number | null;
  onHoverTime: (t_us: number | null) => void;
  onDragSegment: (segIndex: number, nextDurUs: number, nextToV: number) => void;
  onDragEnd: () => void;
  onToggleSharedBit?: (track: "activeOn" | "inactive" | "activeOff", index: number) => void;
}

function interpolateTraceValue(t_us: Float64Array, v: Float64Array, queryT: number): number | null {
  const n = t_us.length;
  if (n === 0 || queryT < t_us[0] || queryT > t_us[n - 1]) return null;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t_us[mid] <= queryT) lo = mid;
    else hi = mid;
  }
  const dt = t_us[hi] - t_us[lo];
  if (dt <= 1e-12) return v[lo];
  return v[lo] + (v[hi] - v[lo]) * ((queryT - t_us[lo]) / dt);
}

export function InteractiveCanvas({
  compiled,
  sim,
  skin,
  lang,
  showTriggers,
  showAcoustic,
  showGrayscaleOverlay = false,
  hasGrayscale = false,
  ghostOverlay,
  scopeOverlay,
  drcErrorSegments,
  hoverTimeUs,
  onHoverTime,
  onDragSegment,
  onDragEnd,
  onToggleSharedBit
}: Props) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [draggingSeg, setDraggingSeg] = useState<number | null>(null);

  const W = WAVEFORM_LAYOUT.defaultWidth;
  const {
    padL,
    padR,
    topHeaderH: yTrigTop,
    triggerRowH,
    triggerPadH,
    drivePanelH: driveH,
    acousticPanelH: acousticH,
    gap,
    bottomAxisH
  } = WAVEFORM_LAYOUT;
  const plotW = W - padL - padR;

  const svgMarkup = useMemo(
    () =>
      renderWaveformSvg(compiled, sim, {
        skin,
        lang,
        width: W,
        showTriggers,
        showAcoustic,
        showGrayscaleOverlay,
        ghostOverlay,
        scopeOverlay,
        drcErrorSegments
      }),
    [
      W,
      compiled,
      sim,
      skin,
      lang,
      showTriggers,
      showAcoustic,
      showGrayscaleOverlay,
      ghostOverlay,
      scopeOverlay,
      drcErrorSegments
    ]
  );

  // Sync 1:1 with renderWaveformSvg's unclipped post-pulse acoustic tail
  const maxT = computeRenderMaxTimeUs(compiled, sim, { showAcoustic });
  const hasShared = compiled.mode === "shared-wall" && !!compiled.sharedWall;
  const hasTrigs = showTriggers && (hasShared || compiled.triggers.length > 0);
  const trigRows = hasTrigs ? (hasShared ? 3 : 0) + compiled.triggers.length : 0;
  const trigH = trigRows > 0 ? trigRows * triggerRowH + triggerPadH : 0;
  const yDriveTop = yTrigTop + (trigH > 0 ? trigH + gap : 0);
  const yAcousticTop = yDriveTop + driveH + gap;
  const totalH =
    yDriveTop + driveH + (showAcoustic ? gap + acousticH : 0) + bottomAxisH;

  const vPad = Math.max(4, (compiled.vMax - compiled.vMin) * 0.17);
  let yMinV = Math.min(0, compiled.vMin) - vPad;
  let yMaxV = Math.max(0, compiled.vMax) + vPad;
  if (ghostOverlay) {
    yMinV = Math.min(yMinV, ghostOverlay.vMin - vPad);
    yMaxV = Math.max(yMaxV, ghostOverlay.vMax + vPad);
  }
  if (showGrayscaleOverlay && compiled.grayscaleTraces) {
    for (const tr of compiled.grayscaleTraces) {
      for (const bp of tr.breakpoints) {
        yMinV = Math.min(yMinV, bp.v - vPad);
        yMaxV = Math.max(yMaxV, bp.v + vPad);
      }
    }
  }
  const vSpan = Math.max(1, yMaxV - yMinV);
  const xOf = (t: number) => padL + (Math.max(0, Math.min(maxT, t)) / maxT) * plotW;
  const yV = (v: number) => yDriveTop + 14 + ((yMaxV - v) / vSpan) * (driveH - 28);

  const pBounds = useMemo(() => {
    let pMin = -sim.p_cap_v;
    let pMax = sim.p_cap_v;
    for (let i = 0; i < sim.p_v_eq.length; i++) {
      if (sim.p_v_eq[i] < pMin) pMin = sim.p_v_eq[i];
      if (sim.p_v_eq[i] > pMax) pMax = sim.p_v_eq[i];
    }
    const pPad = Math.max(3, (pMax - pMin) * 0.16);
    const pLo = pMin - pPad;
    const pHi = pMax + pPad;
    return { pLo, pHi, pSpan: Math.max(1, pHi - pLo) };
  }, [sim]);
  const yP = (p: number) =>
    yAcousticTop + 20 + ((pBounds.pHi - p) / pBounds.pSpan) * (acousticH - 32);

  const clientToTimeV = (clientX: number, clientY: number) => {
    const el = wrapperRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const scaleX = W / rect.width;
    const svgX = (clientX - rect.left) * scaleX;
    const svgY = (clientY - rect.top) * scaleX;
    const t = ((svgX - padL) / plotW) * maxT;
    const v = yMaxV - ((svgY - (yDriveTop + 14)) / (driveH - 28)) * vSpan;
    return { t, v, svgX };
  };

  const finishDrag = () => {
    if (draggingSeg !== null) {
      setDraggingSeg(null);
      onDragEnd();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = clientToTimeV(e.clientX, e.clientY);
    if (!pt) return;
    if (pt.t >= 0 && pt.t <= maxT) {
      onHoverTime(pt.t);
    } else {
      onHoverTime(null);
    }
    if (draggingSeg !== null && compiled.mode === "pwl" && !hasGrayscale) {
      const seg = compiled.segments[draggingSeg];
      if (!seg) return;
      const snap = !e.shiftKey;
      let rawDur = Math.max(0.05, pt.t - seg.tStart_us);
      let rawV = pt.v;
      if (snap) {
        rawDur = Math.round(rawDur / 0.05) * 0.05;
        rawV = Math.round(rawV / 0.5) * 0.5;
      }
      onDragSegment(draggingSeg, Number(rawDur.toFixed(3)), Number(rawV.toFixed(2)));
    }
  };

  const readout = useMemo(() => {
    if (hoverTimeUs === null) return null;
    const rawIdx = Math.max(0, Math.round(hoverTimeUs / compiled.dt_us));
    const idx = Math.min(compiled.t_us.length - 1, rawIdx);
    const pIdx = Math.min(sim.p_v_eq.length - 1, rawIdx);
    const inDriveWindow = hoverTimeUs <= compiled.duration_us + 1e-6;
    const vVal = inDriveWindow ? compiled.v[idx] ?? compiled.baseline_v : compiled.baseline_v;
    const prevIdx = Math.max(0, idx - 1);
    const dvdt =
      inDriveWindow && idx > prevIdx
        ? (compiled.v[idx] - compiled.v[prevIdx]) / ((idx - prevIdx) * compiled.dt_us)
        : 0;
    let vMeas: number | null = null;
    if (scopeOverlay) {
      const raw = interpolateTraceValue(
        scopeOverlay.trace.t_us,
        scopeOverlay.trace.v,
        hoverTimeUs - scopeOverlay.alignment.dt_shift_us
      );
      if (raw !== null) vMeas = raw + scopeOverlay.alignment.dv_offset_v;
    }
    return {
      t: hoverTimeUs,
      v: vVal,
      dvdt,
      p: sim.p_v_eq[pIdx] ?? 0,
      q: sim.q_proxy[pIdx] ?? 0,
      vMeas
    };
  }, [hoverTimeUs, compiled, sim, scopeOverlay]);

  const aspectStyle = {
    "--svg-aspect": `${(W / totalH).toFixed(5)}`
  } as CSSProperties;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Container-query aspect-locked SVG stage: fills available width & height with zero clipping */}
      <div className="flex-1 min-h-0 w-full flex items-center justify-center px-2 py-1 iw-canvas-stage">
        <div
          ref={wrapperRef}
          style={aspectStyle}
          className="relative w-full iw-canvas-box overflow-hidden select-none"
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerLeave={() => {
            finishDrag();
            onHoverTime(null);
          }}
        >
          <div
            className="w-full h-full [&>svg]:w-full [&>svg]:h-full [&>svg]:block"
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />

          {/* Interactive Overlay synced 1:1 via shared WAVEFORM_LAYOUT & computeRenderMaxTimeUs */}
          <svg
            className="absolute inset-0 w-full h-full pointer-events-none"
            viewBox={`0 0 ${W} ${totalH}`}
          >
            {hoverTimeUs !== null && readout && (
              <>
                <line
                  x1={xOf(hoverTimeUs)}
                  y1={yTrigTop}
                  x2={xOf(hoverTimeUs)}
                  y2={totalH - bottomAxisH}
                  stroke="var(--accent)"
                  strokeWidth="1"
                  strokeOpacity="0.65"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={xOf(hoverTimeUs)}
                  cy={yV(readout.v)}
                  r="4"
                  fill="var(--accent)"
                  stroke="var(--surface-canvas)"
                  strokeWidth="1.8"
                />
                {showAcoustic && (
                  <circle
                    cx={xOf(hoverTimeUs)}
                    cy={yP(readout.p)}
                    r="4"
                    fill="var(--pressure-accent)"
                    stroke="var(--surface-canvas)"
                    strokeWidth="1.8"
                  />
                )}
              </>
            )}

            {compiled.mode === "pwl" &&
              !hasGrayscale &&
              compiled.segments.map((seg) => {
                const cx = xOf(seg.tEnd_us);
                const cy = yV(seg.vEnd);
                const isErr = drcErrorSegments.includes(seg.index);
                return (
                  <circle
                    key={seg.index}
                    cx={cx}
                    cy={cy}
                    r={draggingSeg === seg.index ? 6.2 : 4.6}
                    fill={isErr ? "#dc2626" : "var(--surface-canvas)"}
                    stroke={isErr ? "#ffffff" : "var(--accent)"}
                    strokeWidth="2"
                    className="pointer-events-auto cursor-grab active:cursor-grabbing"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setDraggingSeg(seg.index);
                    }}
                  />
                );
              })}

            {hasShared &&
              showTriggers &&
              onToggleSharedBit &&
              !hasGrayscale &&
              compiled.sharedWall &&
              (["activeOn", "inactive", "activeOff"] as const).map((trKey, rowIdx) => {
                const sw = compiled.sharedWall!;
                const ry = yTrigTop + 5 + rowIdx * triggerRowH;
                return Array.from({ length: sw.nSamples }, (_, idx) => {
                  const x0 = xOf(idx * sw.sclk_us);
                  const x1 = xOf((idx + 1) * sw.sclk_us);
                  return (
                    <rect
                      key={`${trKey}-${idx}`}
                      x={x0}
                      y={ry}
                      width={Math.max(1.5, x1 - x0)}
                      height={triggerRowH - 2}
                      fill="transparent"
                      className="pointer-events-auto cursor-pointer hover:fill-[var(--accent)] hover:opacity-15"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSharedBit(trKey, idx);
                      }}
                    >
                      <title>{`${trKey}[${idx}] (click to toggle)`}</title>
                    </rect>
                  );
                });
              })}
          </svg>
        </div>
      </div>

      {/* Hairline Footer Readout Strip */}
      <div className="px-3.5 py-1.5 border-t border-[var(--line)] bg-[var(--surface)] flex flex-wrap items-center justify-between gap-2 iw-text-sm tabular-nums shrink-0">
        {readout ? (
          <div className="flex flex-wrap items-center gap-3.5">
            <span className="font-semibold text-[var(--ink)]">t = {readout.t.toFixed(2)} µs</span>
            <span className="inline-flex items-center gap-1.5 text-[var(--ink)]">
              <span className="w-2.5 h-0.5 rounded-full bg-[var(--accent)]" />
              V = {readout.v.toFixed(2)} V
            </span>
            <span className="text-[var(--muted)]">dV/dt = {readout.dvdt.toFixed(1)} V/µs</span>
            <span className="inline-flex items-center gap-1.5 text-[var(--ink)]">
              <span className="w-2.5 h-0.5 rounded-full bg-[var(--pressure-accent)]" />
              p = {readout.p.toFixed(2)} V-eq
            </span>
            <span className="inline-flex items-center gap-1.5 text-[var(--muted)]">
              q = {readout.q.toFixed(2)}
            </span>
            {readout.vMeas !== null && (
              <span className="text-[var(--accent)] font-medium">
                V<sub>meas</sub> = {readout.vMeas.toFixed(2)} V
              </span>
            )}
          </div>
        ) : (
          <span className="text-[var(--muted)] truncate">
            {compiled.mode === "pwl"
              ? hasGrayscale
                ? lang === "zh"
                  ? "悬停画布读取同步电声游标；上方可切换多灰阶槽位"
                  : "Hover canvas for synchronized readout, or switch grayscale levels above"
                : lang === "zh"
                  ? "直接拖拽波形拐点调整时长与电压（按住 Shift 精细微调）"
                  : "Drag waveform breakpoints to adjust duration and voltage (hold Shift for fine steps)"
              : hasGrayscale
                ? lang === "zh"
                  ? "悬停画布读取共享壁声压与多灰阶对齐（RJH/LHJ）"
                  : "Hover canvas to inspect shared-wall acoustics and RJH/LHJ alignment"
                : lang === "zh"
                  ? "直接点击画布上方 b1/b2/b0 开关轨或左侧比特矩阵切换 0/1"
                  : "Click b1/b2/b0 switch tracks above or use the left bit matrix to toggle 0 and 1"}
          </span>
        )}
        <span className="text-[var(--muted)] shrink-0">
          {compiled.mode === "pwl"
            ? "PWL"
            : `Shared-wall (${compiled.sharedWall?.alignment === "left-aligned" ? "LHJ" : "RJH"})`}{" "}
          · {compiled.duration_us.toFixed(2)} µs
        </span>
      </div>
    </div>
  );
}
