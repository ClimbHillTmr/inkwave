import { useEffect, useRef, useState } from "react";
import type { InkWaveDocument, PhysicsConfig, Sweep1DPoint, Sweep2DResult } from "@inkwave/core";
import { DICT, type Lang } from "../i18n/dict.js";
import type { WorkerResponse } from "../workers/sim.worker.js";

interface Props {
  doc: InkWaveDocument;
  physics: PhysicsConfig;
  lang: Lang;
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
        const r = metric === "vol" ? Math.round(220 - norm * 188) : Math.round(220 + norm * 15);
        const g = metric === "vol" ? Math.round(235 - norm * 144) : Math.round(235 - norm * 141);
        const b = metric === "vol" ? Math.round(239 - norm * 130) : Math.round(239 - norm * 180);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(ix * cellW, (ny - 1 - iy) * cellH, Math.ceil(cellW), Math.ceil(cellH));
      }
    }
  }, [sweep2D, metric, gridRange.min, gridRange.max]);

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
      x: sweep2D.xValues[ix],
      y: sweep2D.yValues[iy],
      vol: sweep2D.dropVolGrid[iy][ix],
      rms: sweep2D.residualRmsGrid[iy][ix]
    });
  };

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

        <div className="flex gap-1">
          <button
            className={`iw-btn ${metric === "vol" ? "iw-btn-primary" : ""}`}
            onClick={() => setMetric("vol")}
          >
            {t.heatmapMetricVol}
          </button>
          <button
            className={`iw-btn ${metric === "rms" ? "iw-btn-primary" : ""}`}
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
          {/* 1D Resonance Slice */}
          <div className="iw-card p-3 space-y-2">
            <div className="text-xs font-semibold text-[var(--ink-secondary)]">
              {lang === "zh"
                ? `1D 扫描曲线：${sweep2D.xLabel} → ${metric === "vol" ? "预测墨滴体积 (pL)" : "残余震荡 (V-eq)"}`
                : `1D Slice: ${sweep2D.xLabel} → ${metric === "vol" ? "Drop Volume (pL)" : "Residual RMS (V-eq)"}`}
            </div>
            <svg viewBox="0 0 420 220" className="w-full h-auto">
              <rect x="48" y="12" width="356" height="172" fill="var(--surface-subtle)" stroke="var(--line)" />
              {(() => {
                const xs = sweep1D.map((p) => p.paramValue);
                const ys = sweep1D.map((p) => (metric === "vol" ? p.drop_vol_pl : p.residual_rms_v_eq));
                const x0 = Math.min(...xs);
                const x1 = Math.max(...xs);
                const y1 = Math.max(0.5, ...ys) * 1.15;
                const px = (x: number) => 48 + ((x - x0) / Math.max(1e-6, x1 - x0)) * 356;
                const py = (y: number) => 184 - (y / y1) * 172;
                const d = ys
                  .map((val, i) => `${i === 0 ? "M" : "L"} ${px(xs[i]).toFixed(1)} ${py(val).toFixed(1)}`)
                  .join(" ");
                return (
                  <>
                    <path d={d} fill="none" stroke="var(--accent)" strokeWidth="2.2" />
                    <text x="48" y="204" fontSize="10" fill="var(--muted)" fontFamily="monospace">
                      {x0.toFixed(1)}
                    </text>
                    <text x="404" y="204" textAnchor="end" fontSize="10" fill="var(--muted)" fontFamily="monospace">
                      {x1.toFixed(1)}
                    </text>
                    <text x="42" y="20" textAnchor="end" fontSize="10" fill="var(--muted)" fontFamily="monospace">
                      {y1.toFixed(1)} {metric === "vol" ? "pL" : "V"}
                    </text>
                  </>
                );
              })()}
            </svg>
          </div>

          {/* 2D Heatmap with Axes, Colorbar & Hover Readout */}
          <div className="iw-card p-3 space-y-2">
            <div className="flex justify-between text-xs font-semibold text-[var(--ink-secondary)]">
              <span>
                {lang === "zh"
                  ? `2D 参数热图：${sweep2D.xLabel} × ${sweep2D.yLabel}`
                  : `2D Heatmap: ${sweep2D.xLabel} × ${sweep2D.yLabel}`}
              </span>
              <span className="font-mono-code text-[11px] text-[var(--muted)]">
                [{gridRange.min.toFixed(2)}, {gridRange.max.toFixed(2)}] {metric === "vol" ? "pL" : "V"}
              </span>
            </div>

            <div className="flex items-stretch gap-2">
              <div className="flex flex-col justify-between text-[10px] font-mono-code text-[var(--muted)] py-0.5 text-right w-9">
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
                  className="w-full h-44 rounded border border-[var(--line)] cursor-crosshair block"
                />
                <div className="flex justify-between text-[10px] font-mono-code text-[var(--muted)]">
                  <span>{sweep2D.xValues[0].toFixed(1)}</span>
                  <span>{((sweep2D.xValues[0] + sweep2D.xValues[sweep2D.xValues.length - 1]) / 2).toFixed(1)}</span>
                  <span>{sweep2D.xValues[sweep2D.xValues.length - 1].toFixed(1)}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] font-mono-code text-[var(--muted)]">
              <div className="flex items-center gap-1.5">
                <span>{gridRange.min.toFixed(2)}</span>
                <div
                  className="w-28 h-2.5 rounded border border-[var(--line)]"
                  style={{
                    background:
                      metric === "vol"
                        ? "linear-gradient(90deg, rgb(220,235,239), rgb(32,91,109))"
                        : "linear-gradient(90deg, rgb(220,235,239), rgb(235,94,59))"
                  }}
                />
                <span>{gridRange.max.toFixed(2)}</span>
              </div>
              {hoverCell && (
                <span className="text-[var(--ink)]">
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
