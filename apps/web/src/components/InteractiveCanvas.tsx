import { useMemo, useRef, useState } from "react";
import {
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
  ghostOverlay: CompiledWaveform | null;
  scopeOverlay: { trace: ScopeTrace; alignment: ScopeAlignment } | null;
  drcErrorSegments: number[];
  hoverTimeUs: number | null;
  onHoverTime: (t_us: number | null) => void;
  onDragSegment: (segIndex: number, nextDurUs: number, nextToV: number) => void;
}

export function InteractiveCanvas({
  compiled,
  sim,
  skin,
  lang,
  showTriggers,
  showAcoustic,
  ghostOverlay,
  scopeOverlay,
  drcErrorSegments,
  hoverTimeUs,
  onHoverTime,
  onDragSegment
}: Props) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [draggingSeg, setDraggingSeg] = useState<number | null>(null);

  const W = 860;
  const padL = 82;
  const padR = 28;
  const plotW = W - padL - padR;

  const svgMarkup = useMemo(
    () =>
      renderWaveformSvg(compiled, sim, {
        skin,
        lang,
        width: W,
        showTriggers,
        showAcoustic,
        ghostOverlay,
        scopeOverlay,
        drcErrorSegments
      }),
    [compiled, sim, skin, lang, showTriggers, showAcoustic, ghostOverlay, scopeOverlay, drcErrorSegments]
  );

  const maxT = Math.max(compiled.duration_us, 0.1);
  const hasShared = compiled.mode === "shared-wall" && !!compiled.sharedWall;
  const trigRows =
    (showTriggers ? (hasShared ? 3 : 0) + compiled.triggers.length : 0);
  const trigH = trigRows > 0 ? trigRows * 26 + 14 : 0;
  const yDriveTop = 44 + (trigH > 0 ? trigH + 18 : 0);
  const driveH = 200;

  const vPad = Math.max(4, (compiled.vMax - compiled.vMin) * 0.16);
  let yMinV = Math.min(0, compiled.vMin) - vPad;
  let yMaxV = Math.max(0, compiled.vMax) + vPad;
  if (ghostOverlay) {
    yMinV = Math.min(yMinV, ghostOverlay.vMin - vPad);
    yMaxV = Math.max(yMaxV, ghostOverlay.vMax + vPad);
  }
  const vSpan = Math.max(1, yMaxV - yMinV);
  const xOf = (t: number) => padL + (Math.max(0, Math.min(maxT, t)) / maxT) * plotW;
  const yV = (v: number) => yDriveTop + 14 + ((yMaxV - v) / vSpan) * (driveH - 28);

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

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = clientToTimeV(e.clientX, e.clientY);
    if (!pt) return;
    if (pt.t >= 0 && pt.t <= maxT) {
      onHoverTime(pt.t);
    } else {
      onHoverTime(null);
    }
    if (draggingSeg !== null && compiled.mode === "pwl") {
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

  // Sample values at hoverTimeUs for live readout
  const readout = useMemo(() => {
    if (hoverTimeUs === null) return null;
    const idx = Math.min(
      compiled.t_us.length - 1,
      Math.max(0, Math.round(hoverTimeUs / compiled.dt_us))
    );
    const pIdx = Math.min(sim.p_v_eq.length - 1, idx);
    return {
      t: hoverTimeUs,
      v: compiled.v[idx] ?? 0,
      p: sim.p_v_eq[pIdx] ?? 0,
      q: sim.q_proxy[pIdx] ?? 0
    };
  }, [hoverTimeUs, compiled, sim]);

  return (
    <div className="space-y-2">
      <div
        ref={wrapperRef}
        className="relative w-full overflow-hidden rounded-lg border border-[var(--line)] select-none"
        onPointerMove={handlePointerMove}
        onPointerUp={() => setDraggingSeg(null)}
        onPointerLeave={() => {
          setDraggingSeg(null);
          onHoverTime(null);
        }}
      >
        <div
          className="w-full [&>svg]:w-full [&>svg]:h-auto [&>svg]:block"
          dangerouslySetInnerHTML={{ __html: svgMarkup }}
        />

        {/* Interactive Overlay for Crosshair & Draggable PWL Nodes */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox={`0 0 ${W} ${yDriveTop + driveH + (showAcoustic ? 170 + 18 : 0) + 38}`}
        >
          {hoverTimeUs !== null && (
            <line
              x1={xOf(hoverTimeUs)}
              y1={44}
              x2={xOf(hoverTimeUs)}
              y2={yDriveTop + driveH + (showAcoustic ? 188 : 0)}
              stroke="var(--accent)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          )}

          {compiled.mode === "pwl" &&
            compiled.segments.map((seg) => {
              const cx = xOf(seg.tEnd_us);
              const cy = yV(seg.vEnd);
              const isErr = drcErrorSegments.includes(seg.index);
              return (
                <circle
                  key={seg.index}
                  cx={cx}
                  cy={cy}
                  r={draggingSeg === seg.index ? 6.5 : 5}
                  fill={isErr ? "#dc2626" : "var(--surface)"}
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
        </svg>
      </div>

      {/* Live Crosshair Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--line)] text-[11.5px] font-mono-code">
        {readout ? (
          <div className="flex flex-wrap gap-4">
            <span>t = {readout.t.toFixed(2)} µs</span>
            <span>V = {readout.v.toFixed(2)} V</span>
            <span>p = {readout.p.toFixed(2)} V-eq</span>
            <span>q = {readout.q.toFixed(2)}</span>
          </div>
        ) : (
          <span className="text-[var(--muted)]">
            {compiled.mode === "pwl"
              ? lang === "zh"
                ? "提示：可直接拖拽波形圆点改时长/电压（按住 Shift 精细微调）"
                : "Tip: Drag waveform nodes to edit duration/voltage (hold Shift for fine-tune)"
              : lang === "zh"
                ? "提示：在左侧开关矩阵点击 0/1 格，或悬停查看共享壁电压差"
                : "Tip: Click 0/1 cells in the left matrix or hover to inspect wall deflection"}
          </span>
        )}
        <span className="text-[var(--muted)]">
          {compiled.mode === "pwl" ? "PWL" : "Shared-Wall"} · {compiled.duration_us.toFixed(2)} µs
        </span>
      </div>
    </div>
  );
}
