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
}

export function CalibrationPanel({ doc, lang }: Props) {
  const t = DICT[lang];
  const [csvText, setCsvText] = useState(SYNTHETIC_CALIBRATION_CSV);
  const [engine, setEngine] = useState<PhysicsEngineId>(doc.physics?.engine ?? "bogy-talke-1d");
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CalibrationResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const w = new Worker(new URL("../workers/sim.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = w;
    w.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (msg.type === "calibrateProgress") {
        setProgress(msg.pct);
      } else if (msg.type === "calibrateResult") {
        setResult(msg.result);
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

  const runCal = () => {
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

  return (
    <div className="space-y-4">
      <div className="iw-card p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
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
          <button className="iw-btn iw-btn-primary" onClick={runCal} disabled={running}>
            {running ? `${progress}%` : t.calRun}
          </button>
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
            <div className="iw-card p-3">
              <div className="text-[var(--muted)]">{t.calModelRmse}</div>
              <div className="font-mono-code font-bold text-lg text-[var(--accent)]">
                {result.modelRmse_pl.toFixed(4)} pL
              </div>
              <div className="font-mono-code text-[11px] text-[var(--muted)] mt-1">
                {Object.entries(result.bestParams)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(" · ")}
              </div>
            </div>
            <div className="iw-card p-3">
              <div className="text-[var(--muted)]">{t.calLinearRmse}</div>
              <div className="font-mono-code font-bold text-lg text-[var(--ink)]">
                {result.linearBaselineRmse_pl.toFixed(4)} pL
              </div>
            </div>
            <div className="iw-card p-3">
              <div className="text-[var(--muted)]">{t.calGain}</div>
              <div className="font-mono-code font-bold text-lg text-[var(--sage)]">
                {result.improvementFactor.toFixed(2)}×
              </div>
            </div>
          </div>

          {/* Parity Plot */}
          <div className="iw-card p-3">
            <div className="text-xs font-semibold text-[var(--ink-secondary)] mb-2">
              {lang === "zh"
                ? "一致性对比图：实测 vs 预测墨滴体积 (pL)"
                : "Parity Plot: Measured vs Predicted Drop Volume (pL)"}
            </div>
            <svg viewBox="0 0 420 220" className="w-full max-w-lg h-auto">
              <rect x="44" y="12" width="356" height="176" fill="var(--surface-subtle)" stroke="var(--line)" />
              {(() => {
                const maxV =
                  Math.max(
                    1,
                    ...result.points.map((p) =>
                      Math.max(p.point.drop_vol_pl, p.predicted_pl, p.linear_baseline_pl)
                    )
                  ) * 1.1;
                const px = (v: number) => 44 + (v / maxV) * 356;
                const py = (v: number) => 188 - (v / maxV) * 176;
                return (
                  <>
                    <line
                      x1={px(0)}
                      y1={py(0)}
                      x2={px(maxV)}
                      y2={py(maxV)}
                      stroke="var(--muted)"
                      strokeDasharray="4 3"
                    />
                    {result.points.map((pt, i) => (
                      <g key={i}>
                        <circle
                          cx={px(pt.point.drop_vol_pl)}
                          cy={py(pt.linear_baseline_pl)}
                          r="3.5"
                          fill="none"
                          stroke="var(--neutral-dot)"
                          strokeWidth="1.5"
                        />
                        <circle
                          cx={px(pt.point.drop_vol_pl)}
                          cy={py(pt.predicted_pl)}
                          r="4"
                          fill="var(--accent)"
                        />
                      </g>
                    ))}
                  </>
                );
              })()}
            </svg>
          </div>
        </div>
      )}
    </div>
  );
}
