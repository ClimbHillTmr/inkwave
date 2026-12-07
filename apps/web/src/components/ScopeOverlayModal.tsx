import { useState } from "react";
import {
  SYNTHETIC_SCOPE_CSV,
  alignScopeTrace,
  evaluateScopeAlignment,
  parseOscilloscopeCsv,
  type CompiledWaveform,
  type ScopeAlignment,
  type ScopeTrace
} from "@inkwave/core";
import { DICT, type Lang } from "../i18n/dict.js";

interface Props {
  compiled: CompiledWaveform;
  current: { trace: ScopeTrace; alignment: ScopeAlignment } | null;
  onApply: (next: { trace: ScopeTrace; alignment: ScopeAlignment } | null) => void;
  onClose: () => void;
  lang: Lang;
}

export function ScopeOverlayModal({ compiled, current, onApply, onClose, lang }: Props) {
  const t = DICT[lang];
  const [trace, setTrace] = useState<ScopeTrace | null>(current?.trace ?? null);
  const [alignment, setAlignment] = useState<ScopeAlignment | null>(current?.alignment ?? null);
  const [err, setErr] = useState<string | null>(null);

  const loadCsv = (raw: string, name: string) => {
    try {
      const tr = parseOscilloscopeCsv(raw, name);
      const al = alignScopeTrace(compiled, tr);
      setTrace(tr);
      setAlignment(al);
      setErr(null);
      onApply({ trace: tr, alignment: al });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const updateShift = (dtShift: number, dvOffset: number) => {
    if (!trace) return;
    const al = evaluateScopeAlignment(compiled, trace, dtShift, dvOffset);
    setAlignment(al);
    onApply({ trace, alignment: al });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="iw-card w-full max-w-lg p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--ink)]">{t.scopeOverlay}</h3>
          <button className="iw-btn" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            className="iw-btn iw-btn-primary"
            onClick={() => loadCsv(SYNTHETIC_SCOPE_CSV, "synthetic_scope.csv")}
          >
            {t.scopeLoadDemo}
          </button>
          <label className="iw-btn">
            Upload Scope CSV
            <input
              type="file"
              accept=".csv,.txt"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) loadCsv(await f.text(), f.name);
              }}
            />
          </label>
          {trace && (
            <button
              className="iw-btn"
              onClick={() => {
                onApply(null);
                setTrace(null);
                setAlignment(null);
              }}
            >
              {t.scopeClear}
            </button>
          )}
        </div>

        {err && <div className="text-[var(--danger)]">{err}</div>}

        {trace && alignment && (
          <div className="space-y-3 p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
            <div className="font-mono-code text-[11px] text-[var(--muted)]">
              {trace.sourceName} · {trace.rawRows} pts · units: {trace.detectedTimeUnit} /{" "}
              {trace.detectedVoltageUnit}
            </div>
            <div className="font-mono-code font-bold text-sm text-[var(--accent)]">
              RMSE = {alignment.rmse_v.toFixed(3)} V · Max |err| ={" "}
              {alignment.maxAbsError_v.toFixed(2)} V
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between">
                <span>Δt shift (µs)</span>
                <span className="font-mono-code">{alignment.dt_shift_us.toFixed(3)} µs</span>
              </div>
              <input
                type="range"
                min={-3}
                max={3}
                step={0.02}
                className="w-full"
                value={alignment.dt_shift_us}
                onChange={(e) => updateShift(Number(e.target.value), alignment.dv_offset_v)}
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between">
                <span>ΔV offset (V)</span>
                <span className="font-mono-code">{alignment.dv_offset_v.toFixed(2)} V</span>
              </div>
              <input
                type="range"
                min={-5}
                max={5}
                step={0.05}
                className="w-full"
                value={alignment.dv_offset_v}
                onChange={(e) => updateShift(alignment.dt_shift_us, Number(e.target.value))}
              />
            </label>

            <button
              className="iw-btn"
              onClick={() => {
                const al = alignScopeTrace(compiled, trace);
                setAlignment(al);
                onApply({ trace, alignment: al });
              }}
            >
              {t.scopeAutoAlign}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
