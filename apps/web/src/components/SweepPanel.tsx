import { useCallback, useEffect, useRef, useState } from "react";
import type {
  HeadProfile,
  InkWaveDocument,
  PhysicsConfig,
  Sweep1DPoint,
  Sweep2DResult,
  SweepCellClassification,
  SweepTargetSpec
} from "@inkwave/core";
import { DICT, type Lang } from "../i18n/dict.js";
import type { WorkerResponse } from "../workers/sim.worker.js";

interface Props {
  doc: InkWaveDocument;
  physics: PhysicsConfig;
  profile?: HeadProfile;
  lang: Lang;
}

type SweepMetric = "vol" | "vel" | "rms";

/** Perceptually uniform colorblind-safe scientific colormaps */
function sampleColormap(norm: number, mode: SweepMetric): [number, number, number] {
  const t = Math.max(0, Math.min(1, norm));
  const stops: Array<[number, number, number]> =
    mode === "vol"
      ? [
          [14, 34, 48],
          [20, 88, 108],
          [42, 168, 152],
          [148, 214, 134],
          [246, 224, 94]
        ]
      : mode === "vel"
        ? [
            [0, 32, 76],
            [52, 78, 114],
            [124, 123, 120],
            [195, 175, 102],
            [253, 231, 55]
          ]
        : [
            [22, 34, 48],
            [66, 74, 114],
            [166, 76, 112],
            [232, 124, 68],
            [251, 211, 102]
          ];
  const scaled = t * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const f = scaled - idx;
  const a = stops[idx];
  const b = stops[idx + 1];
  return [
    Math.round(a[0] + (b[0] - a[0]) * f),
    Math.round(a[1] + (b[1] - a[1]) * f),
    Math.round(a[2] + (b[2] - a[2]) * f)
  ];
}

function buildTargetSpec(
  volMin: number,
  volMax: number,
  velMin: number,
  velMax: number
): SweepTargetSpec {
  const loV = Math.min(volMin, volMax);
  const hiV = Math.max(volMin, volMax);
  const loVel = Math.min(velMin, velMax);
  const hiVel = Math.max(velMin, velMax);
  return {
    targetVol_pl: Number(((loV + hiV) / 2).toFixed(3)),
    volTol_pl: Number(Math.max(0.01, (hiV - loV) / 2).toFixed(3)),
    targetVel_m_s: Number(((loVel + hiVel) / 2).toFixed(3)),
    velTol_m_s: Number(Math.max(0.05, (hiVel - loVel) / 2).toFixed(3))
  };
}

export function SweepPanel({ doc, physics, profile, lang }: Props) {
  const t = DICT[lang];
  const isShared = doc.mode === "shared-wall";
  const timeUnit = isShared ? "ns" : "µs";
  const nominalVol = profile?.nominalDropClass_pl ?? 2.5;

  const [timingMin, setTimingMin] = useState(isShared ? 150 : 0.6);
  const [timingMax, setTimingMax] = useState(isShared ? 280 : 4.4);
  const [voltMin, setVoltMin] = useState(0.7);
  const [voltMax, setVoltMax] = useState(1.3);
  const [metric, setMetric] = useState<SweepMetric>("vol");

  // Reinhold (2010) dual Volume-Velocity target bounds
  const [targetVolMin, setTargetVolMin] = useState(() => Number((nominalVol * 0.9).toFixed(2)));
  const [targetVolMax, setTargetVolMax] = useState(() => Number((nominalVol * 1.1).toFixed(2)));
  const [targetVelMin, setTargetVelMin] = useState(5.0);
  const [targetVelMax, setTargetVelMax] = useState(8.0);
  const [flagVelFail, setFlagVelFail] = useState(true);

  const [running, setRunning] = useState(false);
  const [sweep1D, setSweep1D] = useState<Sweep1DPoint[] | null>(null);
  const [sweep2D, setSweep2D] = useState<Sweep2DResult | null>(null);
  const [hoverCell, setHoverCell] = useState<{
    ix: number;
    iy: number;
    x: number;
    y: number;
    vol: number;
    vel: number;
    rms: number;
    cls?: SweepCellClassification;
  } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reqIdRef = useRef(0);
  const prevModeRef = useRef(doc.mode);
  const prevProfileIdRef = useRef(profile?.id);

  const dispatchSweep = useCallback(
    (
      targetDoc: InkWaveDocument,
      targetPhysics: PhysicsConfig,
      tMin: number,
      tMax: number,
      vMin: number,
      vMax: number,
      targetSpec?: SweepTargetSpec,
      nozzleDia?: number
    ) => {
      if (!workerRef.current) return;
      setRunning(true);
      setErr(null);
      setHoverCell(null);
      const id = ++reqIdRef.current;
      workerRef.current.postMessage({
        id,
        type: "sweep",
        doc: targetDoc,
        physics: targetPhysics,
        timingMin: tMin,
        timingMax: tMax,
        voltScaleMin: vMin,
        voltScaleMax: vMax,
        target: targetSpec,
        nozzleDiameter_um: nozzleDia
      });
    },
    []
  );

  // Initialize worker once and guard against stale out-of-order responses by reqId
  useEffect(() => {
    const w = new Worker(new URL("../workers/sim.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = w;
    w.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (msg.id !== reqIdRef.current) return;
      if (msg.type === "sweepResult") {
        setSweep1D(msg.sweep1D);
        setSweep2D(msg.sweep2D);
        setRunning(false);
      } else if (msg.type === "error") {
        setErr(msg.message);
        setRunning(false);
      }
    };
    return () => {
      w.terminate();
      workerRef.current = null;
    };
  }, []);

  // Re-sync automatically when active preset / doc / physics / profile changes while on Sweep tab
  useEffect(() => {
    let nextMin = timingMin;
    let nextMax = timingMax;
    if (prevModeRef.current !== doc.mode) {
      prevModeRef.current = doc.mode;
      nextMin = doc.mode === "shared-wall" ? 150 : 0.6;
      nextMax = doc.mode === "shared-wall" ? 280 : 4.4;
      setTimingMin(nextMin);
      setTimingMax(nextMax);
    }
    let nextVolMin = targetVolMin;
    let nextVolMax = targetVolMax;
    if (prevProfileIdRef.current !== profile?.id) {
      prevProfileIdRef.current = profile?.id;
      const nom = profile?.nominalDropClass_pl ?? 2.5;
      nextVolMin = Number((nom * 0.9).toFixed(2));
      nextVolMax = Number((nom * 1.1).toFixed(2));
      setTargetVolMin(nextVolMin);
      setTargetVolMax(nextVolMax);
    }
    const spec = buildTargetSpec(nextVolMin, nextVolMax, targetVelMin, targetVelMax);
    dispatchSweep(doc, physics, nextMin, nextMax, voltMin, voltMax, spec, profile?.nozzleDiameter_um);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, physics, profile?.id, dispatchSweep]);

  const activeGrid = sweep2D
    ? metric === "vol"
      ? sweep2D.dropVolGrid
      : metric === "vel"
        ? sweep2D.dropVelGrid
        : sweep2D.residualRmsGrid
    : null;

  const gridRange = (() => {
    if (!activeGrid) return { min: 0, max: 1 };
    let mn = Infinity;
    let mx = -Infinity;
    for (const row of activeGrid) {
      for (const v of row) {
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
    }
    return { min: Number.isFinite(mn) ? mn : 0, max: Number.isFinite(mx) ? mx : 1 };
  })();

  useEffect(() => {
    if (!sweep2D || !activeGrid || !canvasRef.current) return;
    const cv = canvasRef.current;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const ny = sweep2D.yValues.length;
    const nx = sweep2D.xValues.length;
    const w = cv.width;
    const h = cv.height;
    const cellW = w / nx;
    const cellH = h / ny;
    const span = Math.max(1e-6, gridRange.max - gridRange.min);
    const clsGrid = sweep2D.classificationGrid;

    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const val = activeGrid[iy][ix];
        const norm = (val - gridRange.min) / span;
        const [r, g, b] = sampleColormap(norm, metric);
        const x0 = ix * cellW;
        const y0 = (ny - 1 - iy) * cellH;
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(x0, y0, Math.ceil(cellW), Math.ceil(cellH));

        if (flagVelFail && clsGrid) {
          const cls = clsGrid[iy]?.[ix];
          if (cls === "vol-pass-vel-fail") {
            ctx.save();
            ctx.beginPath();
            ctx.rect(x0, y0, cellW, cellH);
            ctx.clip();
            ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
            ctx.lineWidth = 1.4;
            const step = 6;
            for (let d = -cellH; d < cellW + cellH; d += step) {
              ctx.beginPath();
              ctx.moveTo(x0 + d, y0 + cellH);
              ctx.lineTo(x0 + d + cellH, y0);
              ctx.stroke();
            }
            ctx.strokeStyle = "#f43f5e";
            ctx.lineWidth = 1.6;
            ctx.strokeRect(x0 + 0.8, y0 + 0.8, Math.max(1, cellW - 1.6), Math.max(1, cellH - 1.6));
            ctx.restore();
          } else if (cls === "both-pass") {
            ctx.save();
            ctx.strokeStyle = "rgba(74, 222, 128, 0.9)";
            ctx.lineWidth = 1.3;
            ctx.strokeRect(x0 + 0.8, y0 + 0.8, Math.max(1, cellW - 1.6), Math.max(1, cellH - 1.6));
            ctx.restore();
          }
        }
      }
    }

    if (hoverCell) {
      const cx = (hoverCell.ix + 0.5) * cellW;
      const cy = (ny - 1 - hoverCell.iy + 0.5) * cellH;
      ctx.save();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, h);
      ctx.moveTo(0, cy);
      ctx.lineTo(w, cy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.8;
      ctx.strokeRect(
        hoverCell.ix * cellW + 0.5,
        (ny - 1 - hoverCell.iy) * cellH + 0.5,
        Math.max(2, cellW - 1),
        Math.max(2, cellH - 1)
      );
      ctx.restore();
    }
  }, [sweep2D, activeGrid, metric, gridRange.min, gridRange.max, hoverCell, flagVelFail]);

  const runSweep = () => {
    const spec = buildTargetSpec(targetVolMin, targetVolMax, targetVelMin, targetVelMax);
    dispatchSweep(doc, physics, timingMin, timingMax, voltMin, voltMax, spec, profile?.nozzleDiameter_um);
  };

  const handleCanvasHover = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!sweep2D || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const nx = sweep2D.xValues.length;
    const ny = sweep2D.yValues.length;
    const ix = Math.min(nx - 1, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * nx)));
    const iy = Math.min(
      ny - 1,
      Math.max(0, ny - 1 - Math.floor(((e.clientY - rect.top) / rect.height) * ny))
    );
    setHoverCell({
      ix,
      iy,
      x: sweep2D.xValues[ix],
      y: sweep2D.yValues[iy],
      vol: sweep2D.dropVolGrid[iy][ix],
      vel: sweep2D.dropVelGrid[iy][ix],
      rms: sweep2D.residualRmsGrid[iy][ix],
      cls: sweep2D.classificationGrid?.[iy]?.[ix]
    });
  };

  const statusMeta = (cls?: SweepCellClassification) => {
    switch (cls) {
      case "both-pass":
        return { label: t.sweepStatusPass, color: "var(--sage)", bg: "var(--sage-soft)" };
      case "vol-pass-vel-fail":
        return { label: t.sweepStatusVolPassVelFail, color: "var(--danger)", bg: "var(--danger-soft)" };
      case "vol-fail-vel-pass":
        return { label: t.sweepStatusVolFailVelPass, color: "var(--warn)", bg: "var(--warn-soft)" };
      case "no-jet":
        return { label: t.sweepStatusNoJet, color: "var(--muted)", bg: "var(--surface-subtle)" };
      default:
        return { label: t.sweepStatusFail, color: "var(--muted)", bg: "var(--surface-subtle)" };
    }
  };

  const metricLabel =
    metric === "vol" ? t.heatmapMetricVol : metric === "vel" ? t.heatmapMetricVel : t.heatmapMetricRms;
  const metricUnit = metric === "vol" ? "pL" : metric === "vel" ? "m/s" : "V";

  const colorbarGradient =
    metric === "vol"
      ? "linear-gradient(90deg, rgb(14,34,48), rgb(20,88,108), rgb(42,168,152), rgb(148,214,134), rgb(246,224,94))"
      : metric === "vel"
        ? "linear-gradient(90deg, rgb(0,32,76), rgb(52,78,114), rgb(124,123,120), rgb(195,175,102), rgb(253,231,55))"
        : "linear-gradient(90deg, rgb(22,34,48), rgb(66,74,114), rgb(166,76,112), rgb(232,124,68), rgb(251,211,102))";

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5">
      {/* Compact Control Strip: Sweep Bounds + Reinhold Dual Target Window */}
      <div className="iw-card px-3.5 py-2 space-y-2 iw-text-sm tabular-nums shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5">
              <span className="text-[var(--muted)]">
                {isShared
                  ? lang === "zh" ? "SClk 范围 (ns)" : "SClk (ns)"
                  : lang === "zh" ? "驻留范围 (µs)" : "Dwell (µs)"}
              </span>
              <input
                type="number"
                className="iw-input w-16 tabular-nums"
                value={timingMin}
                onChange={(e) => setTimingMin(Number(e.target.value))}
              />
              <span className="text-[var(--muted)]">{lang === "zh" ? "至" : "to"}</span>
              <input
                type="number"
                className="iw-input w-16 tabular-nums"
                value={timingMax}
                onChange={(e) => setTimingMax(Number(e.target.value))}
              />
            </label>

            <label className="inline-flex items-center gap-1.5">
              <span className="text-[var(--muted)]">
                {lang === "zh" ? "电压倍率" : "Voltage scale"}
              </span>
              <input
                type="number"
                step="0.05"
                className="iw-input w-16 tabular-nums"
                value={voltMin}
                onChange={(e) => setVoltMin(Number(e.target.value))}
              />
              <span className="text-[var(--muted)]">{lang === "zh" ? "至" : "to"}</span>
              <input
                type="number"
                step="0.05"
                className="iw-input w-16 tabular-nums"
                value={voltMax}
                onChange={(e) => setVoltMax(Number(e.target.value))}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="iw-segmented">
              <button
                className="iw-seg-btn"
                data-active={metric === "vol"}
                onClick={() => setMetric("vol")}
              >
                {t.heatmapMetricVol}
              </button>
              <button
                className="iw-seg-btn"
                data-active={metric === "vel"}
                onClick={() => setMetric("vel")}
              >
                {t.heatmapMetricVel}
              </button>
              <button
                className="iw-seg-btn"
                data-active={metric === "rms"}
                onClick={() => setMetric("rms")}
              >
                {t.heatmapMetricRms}
              </button>
            </div>

            <button className="iw-btn iw-btn-primary" onClick={runSweep} disabled={running}>
              {running ? t.sweepRunning : t.sweepRun}
            </button>
            {err && <span className="text-[var(--danger)]">{err}</span>}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--line)]">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5">
              <span className="text-[var(--muted)]">{t.sweepTargetVol}</span>
              <input
                type="number"
                step="0.2"
                min="0"
                className="iw-input w-16 !py-0.5 tabular-nums"
                value={targetVolMin}
                onChange={(e) => setTargetVolMin(Number(e.target.value))}
              />
              <span className="text-[var(--muted)]">–</span>
              <input
                type="number"
                step="0.2"
                min="0"
                className="iw-input w-16 !py-0.5 tabular-nums"
                value={targetVolMax}
                onChange={(e) => setTargetVolMax(Number(e.target.value))}
              />
            </label>

            <label className="inline-flex items-center gap-1.5">
              <span className="text-[var(--muted)]">{t.sweepTargetVel}</span>
              <input
                type="number"
                step="0.5"
                min="0"
                className="iw-input w-16 !py-0.5 tabular-nums"
                value={targetVelMin}
                onChange={(e) => setTargetVelMin(Number(e.target.value))}
              />
              <span className="text-[var(--muted)]">–</span>
              <input
                type="number"
                step="0.5"
                min="0"
                className="iw-input w-16 !py-0.5 tabular-nums"
                value={targetVelMax}
                onChange={(e) => setTargetVelMax(Number(e.target.value))}
              />
            </label>
          </div>

          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--ink-secondary)]">
            <input
              type="checkbox"
              className="accent-[var(--accent)]"
              checked={flagVelFail}
              onChange={(e) => setFlagVelFail(e.target.checked)}
            />
            <span>{t.sweepFlagVelFail}</span>
          </label>
        </div>
      </div>

      {sweep1D && sweep2D && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Unboxed Subtractive 1D Resonance Slice */}
          <div className="iw-card p-3.5 flex flex-col min-h-0">
            <div className="flex items-baseline justify-between shrink-0 mb-1">
              <h3 className="m-0 iw-text-body font-semibold text-[var(--ink)]">
                {lang === "zh"
                  ? `一维谐振切片：${sweep2D.xLabel}`
                  : `1D resonance slice by ${sweep2D.xLabel}`}
              </h3>
              <span className="iw-text-sm text-[var(--muted)]">{metricLabel}</span>
            </div>

            <div className="flex-1 min-h-0 flex items-center justify-center">
              <svg viewBox="0 0 460 245" className="w-full h-full max-h-full tabular-nums">
                {(() => {
                  const xs = sweep1D.map((p) => p.paramValue);
                  const ys = sweep1D.map((p) =>
                    metric === "vol"
                      ? p.drop_vol_pl
                      : metric === "vel"
                        ? p.drop_vel_m_s
                        : p.residual_rms_v_eq
                  );
                  const x0 = Math.min(...xs);
                  const x1 = Math.max(...xs);
                  const y1 = Math.max(0.5, ...ys) * 1.15;
                  const px = (x: number) => 48 + ((x - x0) / Math.max(1e-6, x1 - x0)) * 392;
                  const py = (y: number) => 204 - (y / y1) * 182;
                  const d = ys
                    .map((val, i) => `${i === 0 ? "M" : "L"} ${px(xs[i]).toFixed(1)} ${py(val).toFixed(1)}`)
                    .join(" ");
                  let peakIdx = 0;
                  for (let i = 1; i < ys.length; i++) {
                    if (ys[i] > ys[peakIdx]) peakIdx = i;
                  }
                  const peakX = px(xs[peakIdx]);
                  const peakY = py(ys[peakIdx]);
                  return (
                    <>
                      {[0.25, 0.5, 0.75, 1].map((frac) => (
                        <line
                          key={frac}
                          x1="48"
                          y1={204 - frac * 182}
                          x2="440"
                          y2={204 - frac * 182}
                          stroke="var(--line)"
                          strokeWidth="1"
                        />
                      ))}
                      <line x1="48" y1="204" x2="440" y2="204" stroke="var(--line-strong)" strokeWidth="1" />
                      <path d={d} fill="none" stroke="var(--accent)" strokeWidth="2.25" strokeLinejoin="round" />
                      {flagVelFail &&
                        sweep1D.map((pt, i) => {
                          if (pt.classification !== "vol-pass-vel-fail") return null;
                          const cx = px(xs[i]);
                          const cy = py(ys[i]);
                          return (
                            <polygon
                              key={i}
                              points={`${cx},${cy - 5} ${cx + 5},${cy} ${cx},${cy + 5} ${cx - 5},${cy}`}
                              fill="var(--surface)"
                              stroke="#f43f5e"
                              strokeWidth="1.8"
                            >
                              <title>
                                {`${t.sweepStatusVolPassVelFail}: ${pt.drop_vol_pl.toFixed(2)} pL, ${pt.drop_vel_m_s.toFixed(2)} m/s`}
                              </title>
                            </polygon>
                          );
                        })}
                      <circle cx={peakX} cy={peakY} r="4.2" fill="var(--outflow-accent)" stroke="var(--surface)" strokeWidth="1.6" />
                      <text
                        x={Math.min(378, Math.max(106, peakX))}
                        y={Math.max(28, peakY - 9)}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="600"
                        fill="var(--ink)"
                        stroke="var(--surface)"
                        strokeWidth="3.5"
                        paintOrder="stroke"
                      >
                        Peak {ys[peakIdx].toFixed(2)} {metricUnit} at {xs[peakIdx].toFixed(2)} {timeUnit}
                      </text>
                      <text x="48" y="224" fontSize="11" fill="var(--muted)">
                        {x0.toFixed(1)}
                      </text>
                      <text x="244" y="224" textAnchor="middle" fontSize="11" fill="var(--muted)">
                        {((x0 + x1) / 2).toFixed(1)}
                      </text>
                      <text x="440" y="224" textAnchor="end" fontSize="11" fill="var(--muted)">
                        {x1.toFixed(1)}
                      </text>
                      <text x="244" y="240" textAnchor="middle" fontSize="11" fill="var(--muted)">
                        {sweep2D.xLabel}
                      </text>
                      <text x="40" y="26" textAnchor="end" fontSize="11" fill="var(--muted)">
                        {y1.toFixed(1)}
                      </text>
                      <text x="40" y="208" textAnchor="end" fontSize="11" fill="var(--muted)">
                        0
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>
          </div>

          {/* 2D Parameter Heatmap */}
          <div className="iw-card p-3.5 flex flex-col min-h-0 tabular-nums">
            <div className="flex flex-wrap justify-between items-baseline gap-2 shrink-0 mb-2">
              <h3 className="m-0 iw-text-body font-semibold text-[var(--ink)]">
                {lang === "zh"
                  ? `二维参数热图：${sweep2D.xLabel} × ${sweep2D.yLabel}`
                  : `2D parameter map: ${sweep2D.xLabel} by ${sweep2D.yLabel}`}
              </h3>
              <div className="flex items-center gap-2 iw-text-sm">
                {flagVelFail && sweep2D.summary && (
                  <span
                    className="inline-flex items-center gap-1.5"
                    title={
                      lang === "zh"
                        ? `Reinhold (2010): 体积达标点中 ${(sweep2D.summary.falsePassRateAmongVolPass * 100).toFixed(0)}% 速度超差，最大速度误差 ${sweep2D.summary.worstVelErrorAmongVolPass_m_s.toFixed(2)} m/s`
                        : `Reinhold (2010): ${(sweep2D.summary.falsePassRateAmongVolPass * 100).toFixed(0)}% of volume-pass cells fail velocity (worst error ${sweep2D.summary.worstVelErrorAmongVolPass_m_s.toFixed(2)} m/s)`
                    }
                  >
                    <span className="px-1.5 py-0.5 rounded bg-[var(--sage-soft)] text-[var(--sage)] font-medium">
                      {t.sweepStatusPass}: {sweep2D.summary.bothPassCount}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-[var(--danger-soft)] text-[var(--danger)] font-medium">
                      {t.sweepStatusVolPassVelFail}: {sweep2D.summary.volPassVelFailCount}
                    </span>
                  </span>
                )}
                <span className="text-[var(--muted)]">
                  {gridRange.min.toFixed(2)}–{gridRange.max.toFixed(2)} {metricUnit}
                </span>
              </div>
            </div>

            <div className="flex-1 min-h-[180px] flex items-stretch gap-2.5">
              <div className="flex flex-col justify-between iw-text-sm text-[var(--muted)] py-0.5 text-right w-11 shrink-0">
                <span>{sweep2D.yValues[sweep2D.yValues.length - 1].toFixed(2)}×</span>
                <span>{((sweep2D.yValues[0] + sweep2D.yValues[sweep2D.yValues.length - 1]) / 2).toFixed(2)}×</span>
                <span>{sweep2D.yValues[0].toFixed(2)}×</span>
              </div>
              <div className="flex-1 min-h-0 flex flex-col gap-1">
                <canvas
                  ref={canvasRef}
                  width={420}
                  height={220}
                  onMouseMove={handleCanvasHover}
                  onMouseLeave={() => setHoverCell(null)}
                  className="w-full flex-1 min-h-0 rounded-sm cursor-crosshair block"
                />
                <div className="flex justify-between iw-text-sm text-[var(--muted)] shrink-0">
                  <span>{sweep2D.xValues[0].toFixed(1)}</span>
                  <span>{((sweep2D.xValues[0] + sweep2D.xValues[sweep2D.xValues.length - 1]) / 2).toFixed(1)}</span>
                  <span>{sweep2D.xValues[sweep2D.xValues.length - 1].toFixed(1)}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 iw-text-sm text-[var(--muted)] pt-2 mt-2 border-t border-[var(--line)] shrink-0">
              <div className="flex items-center gap-2">
                <span>{gridRange.min.toFixed(2)}</span>
                <div
                  className="w-28 h-2.5 rounded-sm"
                  style={{ background: colorbarGradient }}
                />
                <span>{gridRange.max.toFixed(2)}</span>
                {flagVelFail && (
                  <span className="text-[11px] text-[var(--danger)] font-medium">
                    /// {t.sweepStatusVolPassVelFail}
                  </span>
                )}
              </div>
              <span className="text-[var(--ink)] font-medium flex items-center gap-1.5">
                {hoverCell ? (
                  <>
                    <span>
                      {hoverCell.x.toFixed(1)} {timeUnit}, {hoverCell.y.toFixed(2)}×: {hoverCell.vol.toFixed(2)} pL ·{" "}
                      {hoverCell.vel.toFixed(2)} m/s · {hoverCell.rms.toFixed(2)} V
                    </span>
                    {hoverCell.cls && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[11px] font-semibold"
                        style={{
                          color: statusMeta(hoverCell.cls).color,
                          background: statusMeta(hoverCell.cls).bg
                        }}
                      >
                        {statusMeta(hoverCell.cls).label}
                      </span>
                    )}
                  </>
                ) : lang === "zh" ? (
                  "悬停热图读取体积、速度与双指标状态"
                ) : (
                  "Hover map to inspect volume, velocity & pass/fail"
                )}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
