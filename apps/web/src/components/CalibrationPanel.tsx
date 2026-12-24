import { useEffect, useRef, useState } from "react";
import {
  SYNTHETIC_CALIBRATION_CSV,
  type CalibrationResult,
  type InkWaveDocument,
  type PhysicsEngineId
} from "@inkwave/core";
import { DICT, type Lang } from "../i18n/dict.js";
import type { WorkerResponse } from "../workers/sim.worker.js";

interface Props {
  doc: InkWaveDocument;
  lang: Lang;
  onApplyParams?: (
    engine: PhysicsEngineId,
    bestParams: Record<string, number>,
    avgScale: number
  ) => void;
}

export function CalibrationPanel({ doc, lang, onApplyParams }: Props) {
  const t = DICT[lang];
  const [csvText, setCsvText] = useState(SYNTHETIC_CALIBRATION_CSV);
  const [engine, setEngine] = useState<PhysicsEngineId>(doc.physics?.engine ?? "bogy-talke-1d");
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CalibrationResult | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [appliedFlash, setAppliedFlash] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);

  const initWorker = () => {
    const w = new Worker(new URL("../workers/sim.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = w;
    w.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (msg.type === "calibrateProgress") {
        setProgress(msg.pct);
      } else if (msg.type === "calibrateResult") {
        setResult(msg.result);
        setHoverIdx(null);
        setRunning(false);
      } else if (msg.type === "error") {
        setErr(msg.message);
        setRunning(false);
      }
    };
  };

  useEffect(() => {
    initWorker();
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const runCal = () => {
    if (!workerRef.current) initWorker();
    if (!workerRef.current) return;
    setRunning(true);
    setErr(null);
    setProgress(0);
    workerRef.current.postMessage({
      id: ++reqIdRef.current,
      type: "calibrate",
      doc,
      csvText,
      engine
    });
  };

  const cancelCal = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    setRunning(false);
    setProgress(0);
    initWorker();
  };

  const handleApply = () => {
    if (!result || !onApplyParams) return;
    const scales = Object.values(result.groupScales);
    const avgScale = scales.length > 0 ? scales.reduce((a, b) => a + b, 0) / scales.length : 0.18;
    onApplyParams(result.engine, result.bestParams, Number(avgScale.toFixed(4)));
    setAppliedFlash(true);
    setTimeout(() => setAppliedFlash(false), 1600);
  };

  const hoveredPoint = result && hoverIdx !== null ? result.points[hoverIdx] : null;

  return (
    <div className="space-y-4">
      <div className="iw-card p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button className="iw-btn" onClick={() => setCsvText(SYNTHETIC_CALIBRATION_CSV)}>
              {t.calLoadDemo}
            </button>
            <label className="iw-btn">
              {lang === "zh" ? "上传实测 CSV" : "Upload CSV"}
              <input
                type="file"
                accept=".csv,.txt"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setCsvText(await f.text());
                }}
              />
            </label>
            <select
              className="iw-input"
              value={engine}
              onChange={(e) => setEngine(e.target.value as PhysicsEngineId)}
            >
              <option value="bogy-talke-1d">Bogy–Talke 1D</option>
              <option value="lem-helmholtz">Helmholtz LEM</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            {running && (
              <button className="iw-btn" onClick={cancelCal}>
                {t.cancel}
              </button>
            )}
            <button className="iw-btn iw-btn-primary" onClick={runCal} disabled={running}>
              {running ? `${progress}%` : t.calRun}
            </button>
          </div>
        </div>

        <textarea
          className="iw-input w-full h-28 font-mono-code text-[11.5px]"
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
        />
        {err && <div className="text-[var(--danger)]">{err}</div>}
      </div>

      {result && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="iw-card p-3.5">
              <div className="text-[var(--muted)]">{t.calModelRmse}</div>
              <div className="font-mono-code tabular-nums font-bold text-lg text-[var(--accent)]">
                {result.modelRmse_pl.toFixed(4)} pL
              </div>
              <div className="font-mono-code tabular-nums text-[11px] text-[var(--muted)] mt-1">
                {Object.entries(result.bestParams)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(" · ")}
              </div>
            </div>
            <div className="iw-card p-3.5">
              <div className="text-[var(--muted)]">{t.calLinearRmse}</div>
              <div className="font-mono-code tabular-nums font-bold text-lg text-[var(--ink)]">
                {result.linearBaselineRmse_pl.toFixed(4)} pL
              </div>
            </div>
            <div className="iw-card p-3.5 flex items-center justify-between gap-2">
              <div>
                <div className="text-[var(--muted)]">{t.calGain}</div>
                <div className="font-mono-code tabular-nums font-bold text-lg text-[var(--sage)]">
                  {result.improvementFactor.toFixed(2)}×
                </div>
              </div>
              {onApplyParams && (
                <button className="iw-btn iw-btn-primary text-[11px]" onClick={handleApply}>
                  {appliedFlash ? "✓" : t.applyFitted}
                </button>
              )}
            </div>
          </div>

          {hoveredPoint && hoverIdx !== null && (
            <div className="px-3 py-1.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--line)] text-[11.5px] font-mono-code tabular-nums flex flex-wrap gap-4">
              <span className="font-semibold text-[var(--ink)]">Sample #{hoverIdx + 1}</span>
              <span>Measured = {hoveredPoint.point.drop_vol_pl.toFixed(3)} pL</span>
              <span className="text-[var(--accent)]">
                Model = {hoveredPoint.predicted_pl.toFixed(3)} pL
              </span>
              <span className="text-[var(--muted)]">
                Linear = {hoveredPoint.linear_baseline_pl.toFixed(3)} pL
              </span>
              <span className="text-[var(--pressure-accent)]">
                Residual = {hoveredPoint.residual_pl >= 0 ? "+" : ""}
                {hoveredPoint.residual_pl.toFixed(3)} pL
              </span>
            </div>
          )}

          {/* Parity Plot + Residual Plot side-by-side with linked hover highlight */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="iw-card p-3.5">
              <div className="flex justify-between items-center text-xs font-semibold text-[var(--ink)] mb-2">
                <span>
                  {lang === "zh"
                    ? "一致性对比图：实测 vs 预测体积 (pL)"
                    : "Parity Plot: Measured vs Predicted (pL)"}
                </span>
                <span className="text-[10.5px] font-mono-code text-[var(--muted)]">
                  ● Model · ○ Linear
                </span>
              </div>
              <svg viewBox="0 0 420 225" className="w-full h-auto" onMouseLeave={() => setHoverIdx(null)}>
                <rect x="46" y="14" width="354" height="174" rx="4" fill="var(--surface-subtle)" stroke="var(--line)" />
                {(() => {
                  const maxV =
                    Math.max(
                      1,
                      ...result.points.map((p) =>
                        Math.max(p.point.drop_vol_pl, p.predicted_pl, p.linear_baseline_pl)
                      )
                    ) * 1.1;
                  const px = (v: number) => 46 + (v / maxV) * 354;
                  const py = (v: number) => 188 - (v / maxV) * 174;
                  return (
                    <>
                      {[0.25, 0.5, 0.75].map((f) => (
                        <g key={f}>
                          <line x1="46" y1={188 - f * 174} x2="400" y2={188 - f * 174} stroke="var(--line)" strokeDasharray="3 3" />
                          <line x1={46 + f * 354} y1="14" x2={46 + f * 354} y2="188" stroke="var(--line)" strokeDasharray="3 3" />
                        </g>
                      ))}
                      <line
                        x1={px(0)}
                        y1={py(0)}
                        x2={px(maxV)}
                        y2={py(maxV)}
                        stroke="var(--muted)"
                        strokeDasharray="4 3"
                      />
                      <text x="392" y="28" textAnchor="end" fontSize="9.5" fontFamily="var(--mono)" fill="var(--muted)">
                        y = x
                      </text>
                      {result.points.map((pt, i) => {
                        const isHov = hoverIdx === i;
                        return (
                          <g
                            key={i}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoverIdx(i)}
                          >
                            <circle
                              cx={px(pt.point.drop_vol_pl)}
                              cy={py(pt.linear_baseline_pl)}
                              r={isHov ? 4.8 : 3.5}
                              fill="none"
                              stroke="var(--neutral-dot)"
                              strokeWidth={isHov ? 2 : 1.5}
                            />
                            <circle
                              cx={px(pt.point.drop_vol_pl)}
                              cy={py(pt.predicted_pl)}
                              r={isHov ? 5.5 : 4}
                              fill={isHov ? "var(--outflow-accent)" : "var(--accent)"}
                              stroke="var(--surface)"
                              strokeWidth={isHov ? 1.5 : 0.8}
                            />
                          </g>
                        );
                      })}
                      <text x="46" y="206" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">
                        0
                      </text>
                      <text x="223" y="218" textAnchor="middle" fontSize="10" fill="var(--muted)">
                        {lang === "zh" ? "实测体积 Measured (pL)" : "Measured (pL)"}
                      </text>
                      <text x="400" y="206" textAnchor="end" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">
                        {maxV.toFixed(1)} pL
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>

            <div className="iw-card p-3.5">
              <div className="text-xs font-semibold text-[var(--ink)] mb-2">
                {t.residualPlot}
              </div>
              <svg viewBox="0 0 420 225" className="w-full h-auto" onMouseLeave={() => setHoverIdx(null)}>
                <rect x="46" y="14" width="354" height="174" rx="4" fill="var(--surface-subtle)" stroke="var(--line)" />
                {(() => {
                  const maxAbs = Math.max(
                    0.2,
                    ...result.points.map((p) => Math.abs(p.residual_pl))
                  ) * 1.2;
                  const n = Math.max(2, result.points.length);
                  const px = (i: number) => 58 + (i / (n - 1)) * 330;
                  const py = (r: number) => 101 - (r / maxAbs) * 80;
                  return (
                    <>
                      <line x1="46" y1="61" x2="400" y2="61" stroke="var(--line)" strokeDasharray="3 3" />
                      <line x1="46" y1="141" x2="400" y2="141" stroke="var(--line)" strokeDasharray="3 3" />
                      <line x1="46" y1="101" x2="400" y2="101" stroke="var(--muted)" strokeDasharray="4 3" />
                      {result.points.map((pt, i) => {
                        const isHov = hoverIdx === i;
                        return (
                          <g
                            key={i}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoverIdx(i)}
                          >
                            <line
                              x1={px(i)}
                              y1="101"
                              x2={px(i)}
                              y2={py(pt.residual_pl)}
                              stroke={isHov ? "var(--outflow-accent)" : "var(--accent)"}
                              strokeWidth={isHov ? 2.4 : 1.5}
                              opacity={isHov ? 1 : 0.65}
                            />
                            <circle
                              cx={px(i)}
                              cy={py(pt.residual_pl)}
                              r={isHov ? 5.5 : 4}
                              fill={isHov ? "var(--outflow-accent)" : "var(--accent)"}
                              stroke="var(--surface)"
                              strokeWidth={isHov ? 1.5 : 0.8}
                            />
                          </g>
                        );
                      })}
                      <text x="42" y="24" textAnchor="end" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">
                        +{maxAbs.toFixed(2)}
                      </text>
                      <text x="42" y="104" textAnchor="end" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">
                        0
                      </text>
                      <text x="42" y="185" textAnchor="end" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">
                        -{maxAbs.toFixed(2)}
                      </text>
                      <text x="58" y="206" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">
                        #1
                      </text>
                      <text x="223" y="218" textAnchor="middle" fontSize="10" fill="var(--muted)">
                        {lang === "zh" ? "样本序号 Sample Index" : "Sample Index"}
                      </text>
                      <text x="388" y="206" textAnchor="end" fontSize="10" fill="var(--muted)" fontFamily="var(--mono)">
                        #{n}
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
