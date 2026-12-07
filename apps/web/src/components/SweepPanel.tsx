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
  const [running, setRunning] = useState(false);
  const [sweep1D, setSweep1D] = useState<Sweep1DPoint[] | null>(null);
  const [sweep2D, setSweep2D] = useState<Sweep2DResult | null>(null);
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
    const span = Math.max(1e-6, sweep2D.maxVol_pl - sweep2D.minVol_pl);

    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const val = sweep2D.dropVolGrid[iy][ix];
        const norm = (val - sweep2D.minVol_pl) / span;
        // Shoreline -> Deep teal -> Amber-sand palette
        const r = Math.round(220 - norm * 188);
        const g = Math.round(235 - norm * 144);
        const b = Math.round(239 - norm * 130);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(ix * cellW, (ny - 1 - iy) * cellH, Math.ceil(cellW), Math.ceil(cellH));
      }
    }
  }, [sweep2D]);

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
              {lang === "zh" ? `1D 扫描曲线：${sweep2D.xLabel} → 预测墨滴体积 (pL)` : `1D Slice: ${sweep2D.xLabel} → Drop Volume (pL)`}
            </div>
            <svg viewBox="0 0 420 220" className="w-full h-auto">
              <rect x="44" y="12" width="360" height="172" fill="var(--surface-subtle)" stroke="var(--line)" />
              {(() => {
                const xs = sweep1D.map((p) => p.paramValue);
                const ys = sweep1D.map((p) => p.drop_vol_pl);
                const x0 = Math.min(...xs);
                const x1 = Math.max(...xs);
                const y1 = Math.max(0.5, ...ys) * 1.15;
                const px = (x: number) => 44 + ((x - x0) / Math.max(1e-6, x1 - x0)) * 360;
                const py = (y: number) => 184 - (y / y1) * 172;
                const d = sweep1D
                  .map((p, i) => `${i === 0 ? "M" : "L"} ${px(p.paramValue).toFixed(1)} ${py(p.drop_vol_pl).toFixed(1)}`)
                  .join(" ");
                return (
                  <>
                    <path d={d} fill="none" stroke="var(--accent)" strokeWidth="2.2" />
                    <text x="44" y="204" fontSize="10" fill="var(--muted)" fontFamily="monospace">
                      {x0.toFixed(1)}
                    </text>
                    <text x="404" y="204" textAnchor="end" fontSize="10" fill="var(--muted)" fontFamily="monospace">
                      {x1.toFixed(1)}
                    </text>
                    <text x="38" y="20" textAnchor="end" fontSize="10" fill="var(--muted)" fontFamily="monospace">
                      {y1.toFixed(1)} pL
                    </text>
                  </>
                );
              })()}
            </svg>
          </div>

          {/* 2D Heatmap */}
          <div className="iw-card p-3 space-y-2">
            <div className="flex justify-between text-xs font-semibold text-[var(--ink-secondary)]">
              <span>
                {lang === "zh"
                  ? `2D 参数热图：${sweep2D.xLabel} × ${sweep2D.yLabel}`
                  : `2D Heatmap: ${sweep2D.xLabel} × ${sweep2D.yLabel}`}
              </span>
              <span className="font-mono-code text-[11px] text-[var(--muted)]">
                [{sweep2D.minVol_pl.toFixed(2)}, {sweep2D.maxVol_pl.toFixed(2)}] pL
              </span>
            </div>
            <canvas ref={canvasRef} width={360} height={180} className="w-full h-44 rounded border border-[var(--line)]" />
          </div>
        </div>
      )}
    </div>
  );
}
