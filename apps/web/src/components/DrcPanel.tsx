import type { DrcReport, SimulationResult } from "@inkwave/core";
import { DICT, formatDrcMessage, type Lang } from "../i18n/dict.js";

interface Props {
  report: DrcReport;
  sim: SimulationResult;
  lang: Lang;
}

export function DrcPanel({ report, sim, lang }: Props) {
  const t = DICT[lang];
  const m = report.metrics;

  const gradeColor =
    m.residualGrade === "low"
      ? "var(--sage)"
      : m.residualGrade === "moderate"
        ? "var(--warn)"
        : m.residualGrade === "high"
          ? "var(--danger)"
          : "var(--muted)";

  return (
    <div className="space-y-3">
      {/* Unified Precision Telemetry Strip */}
      <div className="iw-card overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--line)]">
          <div className="p-3 space-y-0.5">
            <div className="text-[11px] text-[var(--muted)]">{t.dropVol}</div>
            <div className="font-mono-code tabular-nums font-bold text-[15px] text-[var(--accent)]">
              {sim.drop_vol_pl.toFixed(2)} <span className="text-[11px] font-medium text-[var(--muted)]">pL</span>
            </div>
          </div>

          <div className="p-3 space-y-0.5">
            <div className="text-[11px] text-[var(--muted)]">{t.fMax}</div>
            <div className="font-mono-code tabular-nums font-bold text-[15px] text-[var(--ink)]">
              {m.fMax_khz.toFixed(1)} <span className="text-[11px] font-medium text-[var(--muted)]">kHz</span>
            </div>
          </div>

          <div className="p-3 space-y-0.5">
            <div className="text-[11px] text-[var(--muted)]">{t.peakSlew}</div>
            <div className="font-mono-code tabular-nums font-bold text-[15px] text-[var(--ink)]">
              {m.peakSlew_v_per_us.toFixed(1)}{" "}
              <span className="text-[11px] font-medium text-[var(--muted)]">V/µs</span>
            </div>
          </div>

          <div className="p-3 space-y-0.5">
            <div className="text-[11px] text-[var(--muted)]">{t.capPower}</div>
            <div className="font-mono-code tabular-nums font-bold text-[15px] text-[var(--ink)]">
              {m.capacitivePower_mw.toFixed(1)}{" "}
              <span className="text-[11px] font-medium text-[var(--muted)]">mW</span>
            </div>
          </div>

          <div className="p-3 space-y-0.5 col-span-2 sm:col-span-1">
            <div className="text-[11px] text-[var(--muted)]">{t.residualRms}</div>
            <div className="flex items-center gap-1.5 font-mono-code tabular-nums font-bold text-[15px] text-[var(--ink)]">
              <span>{sim.residual_rms_v_eq.toFixed(2)}</span>
              <span className="text-[11px] font-medium text-[var(--muted)]">V</span>
              <span
                className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold"
                style={{ color: gradeColor }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: gradeColor }} />
                {m.residualGrade}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* DRC Issues List */}
      <div className="iw-card p-3.5 text-xs space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[13px] text-[var(--ink)]">{t.drcChecks}</span>
          <span className="font-mono-code tabular-nums text-[11px] text-[var(--muted)]">
            {report.errorCount} err · {report.warnCount} warn
          </span>
        </div>
        {report.issues.length === 0 ? (
          <div className="px-3 py-2 rounded-md bg-[var(--sage-soft)] border border-[var(--sage-border)] text-[var(--sage)] font-medium">
            ✓ {t.drcClean}
          </div>
        ) : (
          <div className="space-y-1.5">
            {report.issues.map((iss, i) => {
              const isErr = iss.severity === "error";
              return (
                <div
                  key={i}
                  className="px-3 py-1.5 rounded-md font-mono-code text-[11.5px] flex items-start gap-2"
                  style={{
                    background: isErr ? "var(--danger-soft)" : "var(--warn-soft)",
                    color: isErr ? "var(--danger)" : "var(--warn)"
                  }}
                >
                  <span className="font-bold shrink-0">{isErr ? "ERR" : "WARN"}</span>
                  <span>{formatDrcMessage(lang, iss.messageKey, iss.params)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
