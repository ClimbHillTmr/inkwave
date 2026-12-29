import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  SYNTHETIC_CALIBRATION_CSV,
  SYNTHETIC_FREQ_SWEEP_CSV,
  evaluateHoathBurstR,
  evaluateHoathSteadyStateR,
  parseInkWaveJson5,
  type BuiltinPreset,
  type CalibrationDatasetPlugin,
  type CalibrationResult,
  type FrequencyCalibrationResult,
  type FrequencyResponsePriorPlugin,
  type InkWaveDocument,
  type PhysicsEngineId
} from "@inkwave/core";
import { DICT, type Lang } from "../i18n/dict.js";
import type { WorkerResponse } from "../workers/sim.worker.js";

interface Props {
  doc: InkWaveDocument;
  datasets: CalibrationDatasetPlugin[];
  freqDatasets?: CalibrationDatasetPlugin[];
  freqPrior?: FrequencyResponsePriorPlugin;
  presets: BuiltinPreset[];
  lang: Lang;
  onApplyParams?: (
    engine: PhysicsEngineId,
    bestParams: Record<string, number>,
    avgScale: number
  ) => void;
  onApplyFreqParams?: (f_h_khz: number, q_factor: number) => void;
}

const BUILTIN_FREQ_DATASET: CalibrationDatasetPlugin = {
  id: "synthetic-gs6-freq-demo",
  name: "GS6-Scale Synthetic Freq Sweep (f_H=140kHz, Q=5)",
  nameZh: "GS6 尺度纯合成频响演示 (f_H=140kHz, Q=5)",
  kind: "frequency-response",
  csv: SYNTHETIC_FREQ_SWEEP_CSV
};

export function CalibrationPanel({
  doc,
  datasets,
  freqDatasets = [],
  freqPrior,
  presets,
  lang,
  onApplyParams,
  onApplyFreqParams
}: Props) {
  const t = DICT[lang];
  const [calMode, setCalMode] = useState<"time" | "freq">("time");

  // Time-domain 4D state
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>(
    datasets[0]?.id ?? "synthetic-demo-12pt"
  );
  const [csvText, setCsvText] = useState(datasets[0]?.csv ?? SYNTHETIC_CALIBRATION_CSV);
  const [engine, setEngine] = useState<PhysicsEngineId>(doc.physics?.engine ?? "bogy-talke-1d");
  const [fitTauN, setFitTauN] = useState(true);
  const [result, setResult] = useState<CalibrationResult | null>(null);

  // Frequency-response (Hoath 2015 f_H / Q) state
  const allFreqDatasets = useMemo(
    () => [BUILTIN_FREQ_DATASET, ...freqDatasets],
    [freqDatasets]
  );
  const [selectedFreqDsId, setSelectedFreqDsId] = useState<string>(BUILTIN_FREQ_DATASET.id);
  const [freqCsvText, setFreqCsvText] = useState<string>(SYNTHETIC_FREQ_SWEEP_CSV);
  const [freqFitMode, setFreqFitMode] = useState<"strict" | "coupled">("strict");
  const [freqNPulses, setFreqNPulses] = useState<string>("steady");
  const [freqResult, setFreqResult] = useState<FrequencyCalibrationResult | null>(null);

  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [appliedFlash, setAppliedFlash] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);

  // Build optional waveform_id lookup map from all registered presets (enables multi-topology fitting!)
  const waveformsById = useMemo(() => {
    const map: Record<string, InkWaveDocument> = {};
    for (const preset of presets) {
      const parsed = parseInkWaveJson5(preset.json5);
      if (parsed.ok && parsed.doc) {
        map[preset.id] = parsed.doc;
      }
    }
    return map;
  }, [presets]);

  const initWorker = useCallback(() => {
    const w = new Worker(new URL("../workers/sim.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = w;
    w.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (msg.id !== reqIdRef.current) return;
      if (msg.type === "calibrateProgress") {
        setProgress(msg.pct);
      } else if (msg.type === "calibrateResult") {
        setResult(msg.result);
        setHoverIdx(null);
        setRunning(false);
      } else if (msg.type === "calibrateFreqResult") {
        setFreqResult(msg.result);
        setHoverIdx(null);
        setRunning(false);
      } else if (msg.type === "error") {
        setErr(msg.message);
        setRunning(false);
      }
    };
  }, []);

  const dispatchCalibration = useCallback(
    (
      targetDoc: InkWaveDocument,
      targetCsv: string,
      targetEngine: PhysicsEngineId,
      targetFitTauN: boolean
    ) => {
      if (!workerRef.current) initWorker();
      if (!workerRef.current) return;
      setRunning(true);
      setErr(null);
      setProgress(0);
      workerRef.current.postMessage({
        id: ++reqIdRef.current,
        type: "calibrate",
        doc: targetDoc,
        csvText: targetCsv,
        engine: targetEngine,
        fitTauN: targetFitTauN,
        waveformsById
      });
    },
    [initWorker, waveformsById]
  );

  const dispatchFreqCalibration = useCallback(
    (targetCsv: string, mode: "strict" | "coupled", nPulsesSpec: string) => {
      if (!workerRef.current) initWorker();
      if (!workerRef.current) return;
      setRunning(true);
      setErr(null);
      setProgress(0);
      const parsedN = nPulsesSpec === "steady" ? undefined : Number(nPulsesSpec);
      workerRef.current.postMessage({
        id: ++reqIdRef.current,
        type: "calibrateFreq",
        csvText: targetCsv,
        mode,
        dampedFrequency: true,
        nPulses: parsedN && Number.isFinite(parsedN) ? parsedN : undefined,
        fHBounds_khz: freqPrior?.fitBounds?.f_h_khz,
        qBounds: freqPrior?.fitBounds?.q_factor
      });
    },
    [initWorker, freqPrior]
  );

  useEffect(() => {
    initWorker();
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, [initWorker]);

  // Keep engine synced & refresh calibration cleanly when active document changes
  useEffect(() => {
    const nextEngine = doc.physics?.engine ?? "bogy-talke-1d";
    setEngine(nextEngine);
    if (calMode === "time") {
      dispatchCalibration(doc, csvText, nextEngine, fitTauN);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  // Auto-run frequency calibration the first time user switches to freq mode
  useEffect(() => {
    if (calMode === "freq" && !freqResult && !running) {
      dispatchFreqCalibration(freqCsvText, freqFitMode, freqNPulses);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calMode]);

  const handleSelectDataset = (id: string) => {
    setSelectedDatasetId(id);
    const found = datasets.find((d) => d.id === id);
    if (found) {
      setCsvText(found.csv);
      dispatchCalibration(doc, found.csv, engine, fitTauN);
    }
  };

  const handleSelectFreqDataset = (id: string) => {
    setSelectedFreqDsId(id);
    const found = allFreqDatasets.find((d) => d.id === id);
    if (found) {
      setFreqCsvText(found.csv);
      dispatchFreqCalibration(found.csv, freqFitMode, freqNPulses);
    }
  };

  const runCal = () => {
    if (calMode === "time") {
      dispatchCalibration(doc, csvText, engine, fitTauN);
    } else {
      dispatchFreqCalibration(freqCsvText, freqFitMode, freqNPulses);
    }
  };

  const cancelCal = () => {
    reqIdRef.current++;
    workerRef.current?.terminate();
    workerRef.current = null;
    setRunning(false);
    setProgress(0);
    initWorker();
  };

  const handleApply = () => {
    if (calMode === "time") {
      if (!result || !onApplyParams) return;
      const scales = Object.values(result.groupScales);
      const avgScale = scales.length > 0 ? scales.reduce((a, b) => a + b, 0) / scales.length : 0.18;
      onApplyParams(result.engine, result.bestParams, Number(avgScale.toFixed(4)));
    } else {
      if (!freqResult || !onApplyFreqParams) return;
      onApplyFreqParams(freqResult.params.f_h_khz, freqResult.params.q_factor);
    }
    setAppliedFlash(true);
    setTimeout(() => setAppliedFlash(false), 1600);
  };

  const hoveredPoint = calMode === "time" && result && hoverIdx !== null ? result.points[hoverIdx] : null;
  const hoveredFreqPoint =
    calMode === "freq" && freqResult && hoverIdx !== null ? freqResult.points[hoverIdx] : null;

  // Dense analytical curve for Hoath (2015) response plot
  const freqFittedCurve = useMemo(() => {
    if (!freqResult || freqResult.points.length === 0) return [];
    const freqs = freqResult.points.map((p) => p.point.freq_khz);
    const minF = Math.max(1, Math.min(...freqs) * 0.9);
    const maxF = Math.max(...freqs) * 1.05;
    const { f_h_khz, q_factor, y0, alpha, mode, dampedFrequency } = freqResult.params;
    const parsedN = freqNPulses === "steady" ? undefined : Number(freqNPulses);
    const pts: Array<{ f: number; y: number }> = [];
    const nSteps = 120;
    for (let i = 0; i <= nSteps; i++) {
      const f = minF + ((maxF - minF) * i) / nSteps;
      const rVal =
        parsedN && Number.isFinite(parsedN)
          ? evaluateHoathBurstR(f, parsedN, f_h_khz, q_factor, dampedFrequency)
          : evaluateHoathSteadyStateR(f, f_h_khz, q_factor, dampedFrequency);
      const y = mode === "strict" ? y0 * rVal : y0 * (1 + (alpha ?? 1) * (rVal - 1));
      pts.push({ f, y });
    }
    return pts;
  }, [freqResult, freqNPulses]);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5 tabular-nums">
      {/* Top Row: Side-by-Side CSV Source & KPI Benchmark */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 shrink-0">
        <div className="lg:col-span-6 iw-card p-3 space-y-2 iw-text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="iw-segmented">
              <button
                className="iw-seg-btn !py-0.5 !px-2"
                data-active={calMode === "time"}
                onClick={() => {
                  setHoverIdx(null);
                  setErr(null);
                  setCalMode("time");
                }}
              >
                {t.calModeTime}
              </button>
              <button
                className="iw-seg-btn !py-0.5 !px-2"
                data-active={calMode === "freq"}
                onClick={() => {
                  setHoverIdx(null);
                  setErr(null);
                  setCalMode("freq");
                }}
              >
                {t.calModeFreq}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {running && (
                <button className="iw-btn" onClick={cancelCal}>
                  {t.cancel}
                </button>
              )}
              <button className="iw-btn iw-btn-primary tabular-nums" onClick={runCal} disabled={running}>
                {running ? `${progress}%` : t.calRun}
              </button>
            </div>
          </div>

          {calMode === "time" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {datasets.length > 1 ? (
                <select
                  className="iw-input max-w-[190px] truncate"
                  aria-label={t.calDataset}
                  value={selectedDatasetId}
                  onChange={(e) => handleSelectDataset(e.target.value)}
                >
                  {datasets.map((ds) => (
                    <option key={ds.id} value={ds.id}>
                      {lang === "zh" && ds.nameZh ? ds.nameZh : ds.name}
                    </option>
                  ))}
                </select>
              ) : (
                <button className="iw-btn" onClick={() => setCsvText(SYNTHETIC_CALIBRATION_CSV)}>
                  {t.calLoadDemo}
                </button>
              )}

              <label className="iw-btn cursor-pointer">
                {lang === "zh" ? "上传 CSV" : "Upload CSV"}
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
                <option value="bogy-talke-1d">Bogy-Talke 1D</option>
                <option value="lem-helmholtz">Helmholtz LEM</option>
              </select>

              <label className="inline-flex items-center gap-1 text-[var(--muted)] cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-[var(--accent)]"
                  checked={fitTauN}
                  onChange={(e) => setFitTauN(e.target.checked)}
                />
                <span>{t.calFitTauN}</span>
              </label>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                className="iw-input max-w-[220px] truncate"
                aria-label={t.calDataset}
                value={selectedFreqDsId}
                onChange={(e) => handleSelectFreqDataset(e.target.value)}
              >
                {allFreqDatasets.map((ds) => (
                  <option key={ds.id} value={ds.id}>
                    {lang === "zh" && ds.nameZh ? ds.nameZh : ds.name}
                  </option>
                ))}
              </select>

              <label className="iw-btn cursor-pointer">
                {lang === "zh" ? "上传 CSV" : "Upload CSV"}
                <input
                  type="file"
                  accept=".csv,.txt"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setFreqCsvText(await f.text());
                  }}
                />
              </label>

              <select
                className="iw-input"
                aria-label={t.calFreqFitMode}
                value={freqFitMode}
                onChange={(e) => setFreqFitMode(e.target.value as "strict" | "coupled")}
              >
                <option value="strict">{t.calFreqStrict}</option>
                <option value="coupled">{t.calFreqCoupled}</option>
              </select>

              <select
                className="iw-input"
                aria-label={t.calFreqPulses}
                value={freqNPulses}
                onChange={(e) => setFreqNPulses(e.target.value)}
              >
                <option value="steady">{t.calFreqSteady}</option>
                <option value="2">N=2</option>
                <option value="4">N=4</option>
                <option value="8">N=8</option>
                <option value="16">N=16</option>
              </select>
            </div>
          )}

          <textarea
            className="iw-input w-full h-[64px] font-mono-code iw-text-sm block resize-none"
            value={calMode === "time" ? csvText : freqCsvText}
            onChange={(e) =>
              calMode === "time" ? setCsvText(e.target.value) : setFreqCsvText(e.target.value)
            }
          />
          {calMode === "freq" && (
            <div className="text-[11px] text-[var(--muted)]">
              {lang === "zh"
                ? "内置示例为 GS6 尺度纯合成频响（f_H=140 kHz, Q=5.0），非实测真机数据；Hoath (2015) 假设脉宽 ≈ OPW。"
                : "Built-in demo is a purely synthetic GS6-scale sweep (f_H=140 kHz, Q=5.0), not measured hardware data; Hoath (2015) assumes pulse width ≈ OPW."}
              {freqPrior && (
                <span className="ml-1.5 text-[var(--sage)] font-medium">
                  · {lang === "zh" ? `已应用插件先验 (${freqPrior.id})` : `Plugin prior active (${freqPrior.id})`}
                </span>
              )}
            </div>
          )}
          {err && <div className="text-[var(--danger)]">{err}</div>}
        </div>

        <div className="lg:col-span-6 iw-card overflow-hidden flex items-stretch">
          {calMode === "time" ? (
            result ? (
              <div className="w-full grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--line)]">
                <div className="p-3.5 flex flex-col justify-center space-y-0.5">
                  <div className="iw-text-sm text-[var(--muted)]">{t.calModelRmse}</div>
                  <div className="iw-text-heading font-bold text-[var(--accent)]">
                    {result.modelRmse_pl.toFixed(4)} pL
                  </div>
                  <div className="iw-text-sm text-[var(--muted)] pt-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
                    {Object.entries(result.bestParams).map(([k, v], idx) => (
                      <span key={k}>
                        {idx > 0 && <span className="mr-2">·</span>}
                        {k === "t_a_us" ? (
                          <>T<sub>a</sub>={v}µs</>
                        ) : k === "r_ref" ? (
                          <>r<sub>ref</sub>={v}</>
                        ) : k === "p_cap_v" ? (
                          <>P<sub>cap</sub>={v}V</>
                        ) : k === "tau_n_us" ? (
                          <>τ<sub>n</sub>={v}µs</>
                        ) : k === "f_res_khz" ? (
                          <>f<sub>res</sub>={v}kHz</>
                        ) : k === "zeta" ? (
                          <>ζ={v}</>
                        ) : (
                          <>{k}={v}</>
                        )}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="p-3.5 flex flex-col justify-center space-y-0.5">
                  <div className="iw-text-sm text-[var(--muted)]">{t.calLinearRmse}</div>
                  <div className="iw-text-heading font-bold text-[var(--ink)]">
                    {result.linearBaselineRmse_pl.toFixed(4)} pL
                  </div>
                </div>

                <div className="p-3.5 flex flex-col justify-center gap-2">
                  <div>
                    <div className="iw-text-sm text-[var(--muted)]">{t.calGain}</div>
                    <div className="iw-text-heading font-bold text-[var(--sage)]">
                      {result.improvementFactor.toFixed(2)}×
                    </div>
                  </div>
                  {onApplyParams && (
                    <button className="iw-btn w-fit" onClick={handleApply}>
                      {appliedFlash ? (lang === "zh" ? "已应用" : "Applied") : t.applyFitted}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="w-full p-4 flex items-center justify-center iw-text-sm text-[var(--muted)]">
                {running
                  ? lang === "zh"
                    ? `正在拟合声学参数 (${progress}%)...`
                    : `Fitting acoustic parameters (${progress}%)...`
                  : lang === "zh"
                    ? "点击左侧拟合按钮计算模型误差与增益"
                    : "Run calibration to benchmark physics model against linear baseline"}
              </div>
            )
          ) : freqResult ? (
            <div className="w-full grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--line)]">
              <div className="p-3.5 flex flex-col justify-center space-y-0.5">
                <div className="iw-text-sm text-[var(--muted)]">
                  f<sub>H</sub> / OPW = 1/(2f<sub>H</sub>)
                </div>
                <div className="iw-text-heading font-bold text-[var(--accent)]">
                  {freqResult.params.f_h_khz.toFixed(1)} kHz
                </div>
                <div className="iw-text-sm text-[var(--muted)]">
                  OPW = {freqResult.params.opw_us.toFixed(3)} µs
                </div>
              </div>

              <div className="p-3.5 flex flex-col justify-center space-y-0.5">
                <div className="iw-text-sm text-[var(--muted)]">
                  Q / ζ = 1/(2Q)
                </div>
                <div className="iw-text-heading font-bold text-[var(--ink)]">
                  Q = {freqResult.params.q_factor.toFixed(2)}
                </div>
                <div className="iw-text-sm text-[var(--muted)]">
                  ζ = {freqResult.params.zeta_equiv.toFixed(4)} · B = {freqResult.params.bandwidth_khz.toFixed(1)} kHz
                </div>
              </div>

              <div className="p-3.5 flex flex-col justify-center gap-2">
                <div>
                  <div className="iw-text-sm text-[var(--muted)]">RMSE / R²</div>
                  <div className="iw-text-heading font-bold text-[var(--sage)]">
                    {freqResult.rmse.toFixed(4)}{" "}
                    <span className="iw-text-sm font-normal text-[var(--muted)]">
                      (R² {freqResult.rSquared.toFixed(3)})
                    </span>
                  </div>
                </div>
                {onApplyFreqParams && (
                  <button className="iw-btn w-fit" onClick={handleApply}>
                    {appliedFlash ? (lang === "zh" ? "已应用" : "Applied") : t.applyFitted}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="w-full p-4 flex items-center justify-center iw-text-sm text-[var(--muted)]">
              {running
                ? lang === "zh"
                  ? `正在拟合 Hoath (2015) f_H / Q (${progress}%)...`
                  : `Fitting Hoath (2015) f_H / Q (${progress}%)...`
                : lang === "zh"
                  ? "点击拟合按钮辨识 f_H、OPW 与品质因数 Q"
                  : "Run fit to identify Helmholtz f_H, OPW, and Q factor"}
            </div>
          )}
        </div>
      </div>

      {calMode === "freq" && freqResult && freqResult.warnings.length > 0 && (
        <div className="iw-card px-3.5 py-1.5 iw-text-sm text-[var(--warn)] shrink-0">
          {freqResult.warnings.join(" · ")}
        </div>
      )}

      {/* Bottom Row: Time-Domain Parity/Residuals OR Freq-Response Curve/Residuals */}
      {calMode === "time" && result && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="iw-card p-3.5 flex flex-col min-h-0">
            <div className="flex justify-between items-baseline shrink-0 mb-1">
              <h3 className="m-0 iw-text-body font-semibold text-[var(--ink)]">
                {lang === "zh"
                  ? "一致性对比：实测与预测体积 (pL)"
                  : "Parity plot: measured vs predicted (pL)"}
              </h3>
              <span className="iw-text-sm text-[var(--muted)]">● Model · ○ Linear</span>
            </div>

            <div className="flex-1 min-h-0 flex items-center justify-center">
              <svg
                viewBox="0 0 440 230"
                className="w-full h-full max-h-full"
                onMouseLeave={() => setHoverIdx(null)}
              >
                {(() => {
                  const maxV =
                    Math.max(
                      1,
                      ...result.points.map((p) =>
                        Math.max(p.point.drop_vol_pl, p.predicted_pl, p.linear_baseline_pl)
                      )
                    ) * 1.1;
                  const px = (v: number) => 46 + (v / maxV) * 372;
                  const py = (v: number) => 192 - (v / maxV) * 176;
                  return (
                    <>
                      {[0.25, 0.5, 0.75, 1].map((f) => (
                        <line key={f} x1="46" y1={192 - f * 176} x2="418" y2={192 - f * 176} stroke="var(--line)" strokeWidth="1" />
                      ))}
                      <line x1="46" y1="192" x2="418" y2="192" stroke="var(--line-strong)" strokeWidth="1" />
                      <line
                        x1={px(0)}
                        y1={py(0)}
                        x2={px(maxV)}
                        y2={py(maxV)}
                        stroke="var(--muted)"
                        strokeDasharray="4 3"
                      />
                      <text
                        x="412"
                        y="42"
                        textAnchor="end"
                        fontSize="11"
                        fill="var(--muted)"
                        stroke="var(--surface)"
                        strokeWidth="3"
                        paintOrder="stroke"
                      >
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
                      <text x="46" y="210" fontSize="11" fill="var(--muted)">
                        0
                      </text>
                      <text x="232" y="222" textAnchor="middle" fontSize="11" fill="var(--muted)">
                        {lang === "zh" ? "实测体积 (pL)" : "Measured volume (pL)"}
                      </text>
                      <text x="418" y="210" textAnchor="end" fontSize="11" fill="var(--muted)">
                        {maxV.toFixed(1)} pL
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>

            <div className="pt-1.5 mt-1 border-t border-[var(--line)] iw-text-sm text-[var(--muted)] flex flex-wrap justify-between gap-2 shrink-0">
              {hoveredPoint && hoverIdx !== null ? (
                <>
                  <span className="font-semibold text-[var(--ink)]">
                    #{hoverIdx + 1}: {hoveredPoint.point.drop_vol_pl.toFixed(3)} pL
                  </span>
                  <span>
                    <span className="text-[var(--accent)] font-medium">
                      Model {hoveredPoint.predicted_pl.toFixed(3)}
                    </span>
                    {" · "}
                    <span>Linear {hoveredPoint.linear_baseline_pl.toFixed(3)}</span>
                  </span>
                </>
              ) : (
                <span>
                  {lang === "zh"
                    ? "悬停数据点可联动查看双图单点预测值与残差"
                    : "Hover any sample point for linked parity and residual values"}
                </span>
              )}
            </div>
          </div>

          <div className="iw-card p-3.5 flex flex-col min-h-0">
            <div className="flex justify-between items-baseline shrink-0 mb-1">
              <h3 className="m-0 iw-text-body font-semibold text-[var(--ink)]">
                {t.residualPlot}
              </h3>
              {hoveredPoint && hoverIdx !== null && (
                <span className="iw-text-sm font-medium text-[var(--pressure-accent)]">
                  #{hoverIdx + 1}: {hoveredPoint.residual_pl >= 0 ? "+" : ""}
                  {hoveredPoint.residual_pl.toFixed(3)} pL
                </span>
              )}
            </div>

            <div className="flex-1 min-h-0 flex items-center justify-center">
              <svg
                viewBox="0 0 440 230"
                className="w-full h-full max-h-full"
                onMouseLeave={() => setHoverIdx(null)}
              >
                {(() => {
                  const maxAbs = Math.max(
                    0.2,
                    ...result.points.map((p) => Math.abs(p.residual_pl))
                  ) * 1.2;
                  const n = Math.max(2, result.points.length);
                  const px = (i: number) => 58 + (i / (n - 1)) * 348;
                  const py = (r: number) => 104 - (r / maxAbs) * 82;
                  return (
                    <>
                      <line x1="46" y1="22" x2="418" y2="22" stroke="var(--line)" strokeWidth="1" />
                      <line x1="46" y1="63" x2="418" y2="63" stroke="var(--line)" strokeWidth="1" />
                      <line x1="46" y1="145" x2="418" y2="145" stroke="var(--line)" strokeWidth="1" />
                      <line x1="46" y1="186" x2="418" y2="186" stroke="var(--line-strong)" strokeWidth="1" />
                      <line x1="46" y1="104" x2="418" y2="104" stroke="var(--muted)" strokeDasharray="4 3" />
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
                              y1="104"
                              x2={px(i)}
                              y2={py(pt.residual_pl)}
                              stroke={isHov ? "var(--outflow-accent)" : "var(--accent)"}
                              strokeWidth={isHov ? 2.4 : 1.5}
                              opacity={isHov ? 1 : 0.7}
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
                      <text x="40" y="26" textAnchor="end" fontSize="11" fill="var(--muted)">
                        +{maxAbs.toFixed(2)}
                      </text>
                      <text x="40" y="108" textAnchor="end" fontSize="11" fill="var(--muted)">
                        0
                      </text>
                      <text x="40" y="190" textAnchor="end" fontSize="11" fill="var(--muted)">
                        -{maxAbs.toFixed(2)}
                      </text>
                      <text x="58" y="210" fontSize="11" fill="var(--muted)">
                        #1
                      </text>
                      <text x="232" y="222" textAnchor="middle" fontSize="11" fill="var(--muted)">
                        {lang === "zh" ? "样本序号" : "Sample index"}
                      </text>
                      <text x="406" y="210" textAnchor="end" fontSize="11" fill="var(--muted)">
                        #{n}
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>

            <div className="pt-1.5 mt-1 border-t border-[var(--line)] iw-text-sm text-[var(--muted)] shrink-0">
              {lang === "zh"
                ? `共 ${result.points.length} 组实验点 · 零均值残差参考线 y = 0`
                : `${result.points.length} calibration samples · zero-error baseline y = 0`}
            </div>
          </div>
        </div>
      )}

      {calMode === "freq" && freqResult && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="iw-card p-3.5 flex flex-col min-h-0">
            <div className="flex justify-between items-baseline shrink-0 mb-1">
              <h3 className="m-0 iw-text-body font-semibold text-[var(--ink)]">
                {t.calFreqPlotTitle}
              </h3>
              <span className="iw-text-sm text-[var(--muted)]">— Fit · ● Data</span>
            </div>

            <div className="flex-1 min-h-0 flex items-center justify-center">
              <svg
                viewBox="0 0 440 230"
                className="w-full h-full max-h-full"
                onMouseLeave={() => setHoverIdx(null)}
              >
                {(() => {
                  const freqs = freqResult.points.map((p) => p.point.freq_khz);
                  const minF = Math.min(...freqs) * 0.9;
                  const maxF = Math.max(...freqs) * 1.05;
                  const allY = [
                    ...freqResult.points.map((p) => p.point.response),
                    ...freqFittedCurve.map((c) => c.y)
                  ];
                  const minY = Math.min(...allY) * 0.92;
                  const maxY = Math.max(...allY) * 1.08;
                  const spanY = Math.max(1e-4, maxY - minY);
                  const px = (f: number) => 48 + ((f - minF) / Math.max(1e-4, maxF - minF)) * 370;
                  const py = (y: number) => 192 - ((y - minY) / spanY) * 172;
                  const curveD = freqFittedCurve
                    .map((c, i) => `${i === 0 ? "M" : "L"} ${px(c.f).toFixed(1)} ${py(c.y).toFixed(1)}`)
                    .join(" ");
                  const subHarmonics = [2, 3, 4]
                    .map((m) => ({ m, f: freqResult.params.f_h_khz / m }))
                    .filter((h) => h.f >= minF && h.f <= maxF);

                  return (
                    <>
                      {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
                        <line
                          key={frac}
                          x1="48"
                          y1={192 - frac * 172}
                          x2="418"
                          y2={192 - frac * 172}
                          stroke={frac === 0 ? "var(--line-strong)" : "var(--line)"}
                          strokeWidth="1"
                        />
                      ))}
                      {subHarmonics.map((h) => (
                        <g key={h.m}>
                          <line
                            x1={px(h.f)}
                            y1="20"
                            x2={px(h.f)}
                            y2="192"
                            stroke="var(--sage)"
                            strokeWidth="1"
                            strokeDasharray="3 3"
                          />
                          <text x={px(h.f) + 3} y="31" fontSize="10" fill="var(--sage)">
                            f_H/{h.m}
                          </text>
                        </g>
                      ))}
                      <path d={curveD} fill="none" stroke="var(--accent)" strokeWidth="2.1" />
                      {freqResult.points.map((pt, i) => {
                        const isHov = hoverIdx === i;
                        return (
                          <circle
                            key={i}
                            cx={px(pt.point.freq_khz)}
                            cy={py(pt.point.response)}
                            r={isHov ? 5.5 : 3.8}
                            fill={isHov ? "var(--outflow-accent)" : "var(--ink)"}
                            stroke="var(--surface)"
                            strokeWidth="1.2"
                            className="cursor-pointer"
                            onMouseEnter={() => setHoverIdx(i)}
                          />
                        );
                      })}
                      <text x="42" y="24" textAnchor="end" fontSize="10" fill="var(--muted)">
                        {maxY.toFixed(1)}
                      </text>
                      <text x="42" y="195" textAnchor="end" fontSize="10" fill="var(--muted)">
                        {minY.toFixed(1)}
                      </text>
                      <text x="48" y="210" fontSize="11" fill="var(--muted)">
                        {minF.toFixed(0)} kHz
                      </text>
                      <text x="233" y="222" textAnchor="middle" fontSize="11" fill="var(--muted)">
                        {lang === "zh" ? "喷射频率 f (kHz)" : "Jetting frequency f (kHz)"}
                      </text>
                      <text x="418" y="210" textAnchor="end" fontSize="11" fill="var(--muted)">
                        {maxF.toFixed(0)} kHz
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>

            <div className="pt-1.5 mt-1 border-t border-[var(--line)] iw-text-sm text-[var(--muted)] flex flex-wrap justify-between gap-2 shrink-0">
              {hoveredFreqPoint && hoverIdx !== null ? (
                <>
                  <span className="font-semibold text-[var(--ink)]">
                    f = {hoveredFreqPoint.point.freq_khz} kHz: {hoveredFreqPoint.point.response.toFixed(3)}
                  </span>
                  <span>
                    <span className="text-[var(--accent)] font-medium">
                      Fit {hoveredFreqPoint.predicted.toFixed(3)}
                    </span>
                    {" · "}R={hoveredFreqPoint.rFactor.toFixed(3)}
                  </span>
                </>
              ) : (
                <span>
                  {lang === "zh"
                    ? "悬停频率点查看 Hoath R(f) 增益与预测值"
                    : "Hover any frequency point to inspect Hoath R(f) and fit"}
                </span>
              )}
            </div>
          </div>

          <div className="iw-card p-3.5 flex flex-col min-h-0">
            <div className="flex justify-between items-baseline shrink-0 mb-1">
              <h3 className="m-0 iw-text-body font-semibold text-[var(--ink)]">
                {t.calFreqResidualTitle}
              </h3>
              {hoveredFreqPoint && hoverIdx !== null && (
                <span className="iw-text-sm font-medium text-[var(--pressure-accent)]">
                  {hoveredFreqPoint.point.freq_khz} kHz: {hoveredFreqPoint.residual >= 0 ? "+" : ""}
                  {hoveredFreqPoint.residual.toFixed(4)}
                </span>
              )}
            </div>

            <div className="flex-1 min-h-0 flex items-center justify-center">
              <svg
                viewBox="0 0 440 230"
                className="w-full h-full max-h-full"
                onMouseLeave={() => setHoverIdx(null)}
              >
                {(() => {
                  const freqs = freqResult.points.map((p) => p.point.freq_khz);
                  const minF = Math.min(...freqs);
                  const maxF = Math.max(...freqs);
                  const maxAbs = Math.max(
                    0.05,
                    ...freqResult.points.map((p) => Math.abs(p.residual))
                  ) * 1.25;
                  const px = (f: number) => 52 + ((f - minF) / Math.max(1e-4, maxF - minF)) * 356;
                  const py = (r: number) => 104 - (r / maxAbs) * 82;
                  return (
                    <>
                      <line x1="46" y1="22" x2="418" y2="22" stroke="var(--line)" strokeWidth="1" />
                      <line x1="46" y1="186" x2="418" y2="186" stroke="var(--line-strong)" strokeWidth="1" />
                      <line x1="46" y1="104" x2="418" y2="104" stroke="var(--muted)" strokeDasharray="4 3" />
                      {freqResult.points.map((pt, i) => {
                        const isHov = hoverIdx === i;
                        return (
                          <g
                            key={i}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoverIdx(i)}
                          >
                            <line
                              x1={px(pt.point.freq_khz)}
                              y1="104"
                              x2={px(pt.point.freq_khz)}
                              y2={py(pt.residual)}
                              stroke={isHov ? "var(--outflow-accent)" : "var(--accent)"}
                              strokeWidth={isHov ? 2.4 : 1.5}
                            />
                            <circle
                              cx={px(pt.point.freq_khz)}
                              cy={py(pt.residual)}
                              r={isHov ? 5.5 : 3.8}
                              fill={isHov ? "var(--outflow-accent)" : "var(--accent)"}
                              stroke="var(--surface)"
                              strokeWidth="1"
                            />
                          </g>
                        );
                      })}
                      <text x="40" y="26" textAnchor="end" fontSize="10" fill="var(--muted)">
                        +{maxAbs.toFixed(2)}
                      </text>
                      <text x="40" y="108" textAnchor="end" fontSize="10" fill="var(--muted)">
                        0
                      </text>
                      <text x="40" y="190" textAnchor="end" fontSize="10" fill="var(--muted)">
                        -{maxAbs.toFixed(2)}
                      </text>
                      <text x="52" y="210" fontSize="11" fill="var(--muted)">
                        {minF.toFixed(0)} kHz
                      </text>
                      <text x="232" y="222" textAnchor="middle" fontSize="11" fill="var(--muted)">
                        {lang === "zh" ? "喷射频率 f (kHz)" : "Jetting frequency f (kHz)"}
                      </text>
                      <text x="408" y="210" textAnchor="end" fontSize="11" fill="var(--muted)">
                        {maxF.toFixed(0)} kHz
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>

            <div className="pt-1.5 mt-1 border-t border-[var(--line)] iw-text-sm text-[var(--muted)] shrink-0">
              {lang === "zh"
                ? `共 ${freqResult.points.length} 组频点 · 增益 ${freqResult.improvementFactor.toFixed(2)}× vs 常数基线`
                : `${freqResult.points.length} frequency points · ${freqResult.improvementFactor.toFixed(2)}× RMSE reduction vs flat baseline`}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
