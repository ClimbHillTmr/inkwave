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

  return (
    <div className="space-y-3">
      {/* Telemetry KPI cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
        <div className="iw-card p-2.5">
          <div className="text-[11px] text-[var(--muted)]">{t.dropVol}</div>
          <div className="font-mono-code font-bold text-sm text-[var(--ink)]">
            {sim.drop_vol_pl.toFixed(2)} pL
          </div>
        </div>
        <div className="iw-card p-2.5">
          <div className="text-[11px] text-[var(--muted)]">{t.fMax}</div>
          <div className="font-mono-code font-bold text-sm text-[var(--ink)]">
            {m.fMax_khz.toFixed(1)} kHz
          </div>
        </div>
        <div className="iw-card p-2.5">
          <div className="text-[11px] text-[var(--muted)]">{t.peakSlew}</div>
          <div className="font-mono-code font-bold text-sm text-[var(--ink)]">
            {m.peakSlew_v_per_us.toFixed(1)} V/µs
          </div>
        </div>
        <div className="iw-card p-2.5">
          <div className="text-[11px] text-[var(--muted)]">{t.capPower}</div>
          <div className="font-mono-code font-bold text-sm text-[var(--ink)]">
            {m.capacitivePower_mw.toFixed(1)} mW
          </div>
        </div>
        <div className="iw-card p-2.5">
          <div className="text-[11px] text-[var(--muted)]">{t.residualRms}</div>
          <div className="font-mono-code font-bold text-sm text-[var(--ink)]">
            {sim.residual_rms_v_eq.toFixed(2)} V ({m.residualGrade})
          </div>
        </div>
      </div>

      {/* DRC Issues List */}
      <div className="iw-card p-3 text-xs space-y-1.5">
        <div className="flex items-center justify-between font-semibold">
          <span>{t.drcChecks}</span>
          <span className="font-mono-code text-[11px]">
            {report.errorCount} err · {report.warnCount} warn
          </span>
        </div>
        {report.issues.length === 0 ? (
          <div className="px-2.5 py-1.5 rounded bg-[var(--sage-soft)] text-[var(--sage)] font-medium">
            ✓ {t.drcClean}
          </div>
        ) : (
          <div className="space-y-1">
            {report.issues.map((iss, i) => {
              const isErr = iss.severity === "error";
              return (
                <div
                  key={i}
                  className="px-2.5 py-1.5 rounded font-mono-code text-[11.5px]"
                  style={{
                    background: isErr ? "var(--danger-soft)" : "var(--warn-soft)",
                    color: isErr ? "var(--danger)" : "var(--warn)"
                  }}
                >
                  [{iss.severity.toUpperCase()}] {formatDrcMessage(lang, iss.messageKey, iss.params)}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
