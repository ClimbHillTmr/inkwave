import { useEffect, useRef, useState } from "react";
import type { InkWaveDocument, PhysicsConfig, Sweep1DPoint, Sweep2DResult } from "@inkwave/core";
import { DICT, type Lang } from "../i18n/dict.js";
import type { WorkerResponse } from "../workers/sim.worker.js";

interface Props {
  doc: InkWaveDocument;
  physics: PhysicsConfig;
  lang: Lang;
}

/** Perceptually uniform multi-stop scientific colormaps (Marine-Viridis / Slate-Amber-Crimson) */
function sampleColormap(norm: number, mode: "vol" | "rms"): [number, number, number] {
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

export function SweepPanel({ doc, physics, lang }: Props) {
  const t = DICT[lang];
  const isShared = doc.mode === "shared-wall";
  const [timingMin, setTimingMin] = useState(isShared ? 150 : 0.6);
  const [timingMax, setTimingMax] = useState(isShared ? 280 : 4.4);
  const [voltMin, setVoltMin] = useState(0.7);
  const [voltMax, setVoltMax] = useState(1.3);
  const [metric, setMetric] = useState<"vol" | "rms">("vol");
  const [running, setRunning] = useState(false);
  const [sweep1D, setSweep1D] = useState<Sweep1DPoint[] | null>(null);
  const [sweep2D, setSweep2D] = useState<Sweep2DResult | null>(null);
  const [hoverCell, setHoverCell] = useState<{
    ix: number;
    iy: number;
    x: number;
    y: number;
    vol: number;
    rms: number;
  } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    setTimingMin(isShared ? 150 : 0.6);
    setTimingMax(isShared ? 280 : 4.4);
  }, [isShared]);

  useEffect(() => {
    const w = new Worker(new URL("../workers/sim.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = w;
    w.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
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

  const gridRange = (() => {
    if (!sweep2D) return { min: 0, max: 1 };
    const grid = metric === "vol" ? sweep2D.dropVolGrid : sweep2D.residualRmsGrid;
    let mn = Infinity;
    let mx = -Infinity;
    for (const row of grid) {
      for (const v of row) {
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
    }
    return { min: Number.isFinite(mn) ? mn : 0, max: Number.isFinite(mx) ? mx : 1 };
  })();

  useEffect(() => {
    if (!sweep2D || !canvasRef.current) return;
    const cv = canvasRef.current;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const ny = sweep2D.yValues.length;
    const nx = sweep2D.xValues.length;
    const w = cv.width;
    const h = cv.height;
    const cellW = w / nx;
    const cellH = h / ny;
    const grid = metric === "vol" ? sweep2D.dropVolGrid : sweep2D.residualRmsGrid;
    const span = Math.max(1e-6, gridRange.max - gridRange.min);

    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const val = grid[iy][ix];
        const norm = (val - gridRange.min) / span;
        const [r, g, b] = sampleColormap(norm, metric);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(ix * cellW, (ny - 1 - iy) * cellH, Math.ceil(cellW), Math.ceil(cellH));
      }
    }

    // Interactive crosshair highlight on hovered cell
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
      ctx.lineWidth = 1.6;
      ctx.strokeRect(
        hoverCell.ix * cellW + 0.5,
        (ny - 1 - hoverCell.iy) * cellH + 0.5,
        Math.max(2, cellW - 1),
        Math.max(2, cellH - 1)
      );
      ctx.restore();
    }
  }, [sweep2D, metric, gridRange.min, gridRange.max, hoverCell]);

  const runSweep = () => {
    if (!workerRef.current) return;
    setRunning(true);
    setErr(null);
    const id = ++reqIdRef.current;
    workerRef.current.postMessage({
      id,
      type: "sweep",
      doc,
      physics,
      timingMin,
      timingMax,
      voltScaleMin: voltMin,
      voltScaleMax: voltMax
    });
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
      rms: sweep2D.residualRmsGrid[iy][ix]
    });
  };

  const colorbarGradient =
    metric === "vol"
      ? "linear-gradient(90deg, rgb(14,34,48), rgb(20,88,108), rgb(42,168,152), rgb(148,214,134), rgb(246,224,94))"
      : "linear-gradient(90deg, rgb(22,34,48), rgb(66,74,114), rgb(166,76,112), rgb(232,124,68), rgb(251,211,102))";

  return (
    <div className="space-y-4">
      <div className="iw-card p-4 flex flex-wrap items-end gap-3 text-xs">
        <label className="space-y-1">
          <div className="text-[var(--muted)]">
            {isShared
              ? lang === "zh" ? "SClk 最小 (ns)" : "SClk min (ns)"
              : lang === "zh" ? "驻留最小 (µs)" : "Dwell min (µs)"}
          </div>
          <input
            type="number"
            className="iw-input w-24 font-mono-code"
            value={timingMin}
            onChange={(e) => setTimingMin(Number(e.target.value))}
          />
        </label>
        <label className="space-y-1">
          <div className="text-[var(--muted)]">
            {isShared
              ? lang === "zh" ? "SClk 最大 (ns)" : "SClk max (ns)"
              : lang === "zh" ? "驻留最大 (µs)" : "Dwell max (µs)"}
          </div>
          <input
            type="number"
            className="iw-input w-24 font-mono-code"
            value={timingMax}
            onChange={(e) => setTimingMax(Number(e.target.value))}
          />
        </label>
        <label className="space-y-1">
          <div className="text-[var(--muted)]">{lang === "zh" ? "电压倍率最小" : "Volt Scale min"}</div>
          <input
            type="number"
            step="0.05"
            className="iw-input w-24 font-mono-code"
            value={voltMin}
            onChange={(e) => setVoltMin(Number(e.target.value))}
          />
        </label>
        <label className="space-y-1">
          <div className="text-[var(--muted)]">{lang === "zh" ? "电压倍率最大" : "Volt Scale max"}</div>
          <input
            type="number"
            step="0.05"
            className="iw-input w-24 font-mono-code"
            value={voltMax}
            onChange={(e) => setVoltMax(Number(e.target.value))}
          />
        </label>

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

      {sweep1D && sweep2D && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* 1D Resonance Slice with Gridlines, Area Fill & Peak Marker */}
          <div className="iw-card p-3.5 space-y-2">
            <div className="text-xs font-semibold text-[var(--ink)]">
              {lang === "zh"
                ? `1D 扫描曲线：${sweep2D.xLabel} → ${metric === "vol" ? "预测墨滴体积 (pL)" : "残余震荡 (V-eq)"}`
                : `1D Slice: ${sweep2D.xLabel} → ${metric === "vol" ? "Drop Volume (pL)" : "Residual RMS (V-eq)"}`}
            </div>
            <svg viewBox="0 0 420 225" className="w-full h-auto">
              <defs>
                <linearGradient id="iw-sweep-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
                </linearGradient>
              </defs>
              <rect x="48" y="14" width="356" height="170" rx="4" fill="var(--surface-subtle)" stroke="var(--line)" />
              {(() => {
                const xs = sweep1D.map((p) => p.paramValue);
                const ys = sweep1D.map((p) => (metric === "vol" ? p.drop_vol_pl : p.residual_rms_v_eq));
                const x0 = Math.min(...xs);
                const x1 = Math.max(...xs);
                const y1 = Math.max(0.5, ...ys) * 1.15;
                const px = (x: number) => 48 + ((x - x0) / Math.max(1e-6, x1 - x0)) * 356;
                const py = (y: number) => 184 - (y / y1) * 170;
                const d = ys
                  .map((val, i) => `${i === 0 ? "M" : "L"} ${px(xs[i]).toFixed(1)} ${py(val).toFixed(1)}`)
                  .join(" ");
                const dArea = `${d} L ${px(xs[xs.length - 1]).toFixed(1)} 184 L ${px(xs[0]).toFixed(1)} 184 Z`;
                let peakIdx = 0;
                for (let i = 1; i < ys.length; i++) {
                  if (ys[i] > ys[peakIdx]) peakIdx = i;
                }
                const peakX = px(xs[peakIdx]);
                const peakY = py(ys[peakIdx]);
                return (
                  <>
                    {[0.25, 0.5, 0.75].map((frac) => (
                      <line
                        key={frac}
                        x1="48"
                        y1={184 - frac * 170}
                        x2="404"
                        y2={184 - frac * 170}
                        stroke="var(--line)"
                        strokeDasharray="3 3"
                      />
                    ))}
                    <path d={dArea} fill="url(#iw-sweep-fill)" />
                    <path d={d} fill="none" stroke="var(--accent)" strokeWidth="2.2" strokeLinejoin="round" />
                    <circle cx={peakX} cy={peakY} r="4" fill="var(--outflow-accent)" stroke="var(--surface)" strokeWidth="1.5" />
                    <text
                      x={Math.min(365, Math.max(85, peakX))}
                      y={Math.max(26, peakY - 8)}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="600"
                      fontFamily="var(--mono)"
                      fill="var(--ink)"
                    >
                      peak {ys[peakIdx].toFixed(2)} @ {xs[peakIdx].toFixed(2)}
                    </text>
                    <text x="48" y="204" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">
                      {x0.toFixed(1)}
                    </text>
                    <text x="226" y="204" textAnchor="middle" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">
                      {((x0 + x1) / 2).toFixed(1)}
                    </text>
                    <text x="404" y="204" textAnchor="end" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">
                      {x1.toFixed(1)}
                    </text>
                    <text x="42" y="22" textAnchor="end" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">
                      {y1.toFixed(1)}
                    </text>
                    <text x="42" y="186" textAnchor="end" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">
                      0
                    </text>
                  </>
                );
              })()}
            </svg>
          </div>

          {/* 2D Heatmap with Perceptually Uniform Colormap, Axes & Crosshair Readout */}
          <div className="iw-card p-3.5 space-y-2">
            <div className="flex justify-between text-xs font-semibold text-[var(--ink)]">
              <span>
                {lang === "zh"
                  ? `2D 参数热图：${sweep2D.xLabel} × ${sweep2D.yLabel}`
                  : `2D Heatmap: ${sweep2D.xLabel} × ${sweep2D.yLabel}`}
              </span>
              <span className="font-mono-code tabular-nums text-[11px] text-[var(--muted)]">
                [{gridRange.min.toFixed(2)}, {gridRange.max.toFixed(2)}] {metric === "vol" ? "pL" : "V"}
              </span>
            </div>

            <div className="flex items-stretch gap-2">
              <div className="flex flex-col justify-between text-[10px] font-mono-code tabular-nums text-[var(--muted)] py-0.5 text-right w-9">
                <span>{sweep2D.yValues[sweep2D.yValues.length - 1].toFixed(2)}×</span>
                <span>{((sweep2D.yValues[0] + sweep2D.yValues[sweep2D.yValues.length - 1]) / 2).toFixed(2)}×</span>
                <span>{sweep2D.yValues[0].toFixed(2)}×</span>
              </div>
              <div className="flex-1 space-y-1">
                <canvas
                  ref={canvasRef}
                  width={360}
                  height={180}
                  onMouseMove={handleCanvasHover}
                  onMouseLeave={() => setHoverCell(null)}
                  className="w-full h-44 rounded-md border border-[var(--line)] cursor-crosshair block"
                />
                <div className="flex justify-between text-[10px] font-mono-code tabular-nums text-[var(--muted)]">
                  <span>{sweep2D.xValues[0].toFixed(1)}</span>
                  <span>{((sweep2D.xValues[0] + sweep2D.xValues[sweep2D.xValues.length - 1]) / 2).toFixed(1)}</span>
                  <span>{sweep2D.xValues[sweep2D.xValues.length - 1].toFixed(1)}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-code tabular-nums text-[var(--muted)]">
              <div className="flex items-center gap-1.5">
                <span>{gridRange.min.toFixed(2)}</span>
                <div
                  className="w-32 h-2.5 rounded-sm border border-[var(--line)]"
                  style={{ background: colorbarGradient }}
                />
                <span>{gridRange.max.toFixed(2)}</span>
              </div>
              {hoverCell && (
                <span className="text-[var(--ink)] font-medium">
                  x={hoverCell.x.toFixed(1)}, y={hoverCell.y.toFixed(2)}× → {hoverCell.vol.toFixed(2)} pL · RMS {hoverCell.rms.toFixed(2)} V
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
