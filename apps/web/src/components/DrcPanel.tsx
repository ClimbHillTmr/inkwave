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

  const gradeLabel =
    m.residualGrade === "low"
      ? lang === "zh"
        ? "低"
        : "Low"
      : m.residualGrade === "moderate"
        ? lang === "zh"
          ? "中"
          : "Moderate"
        : m.residualGrade === "high"
          ? lang === "zh"
            ? "高"
            : "High"
          : "";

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
      {/* Hairline-divided Telemetry Strip (plain sans-serif tabular-nums, zero fake status dots) */}
      <div className="iw-card overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--line)] tabular-nums">
          <div className="px-3.5 py-3 space-y-0.5">
            <div className="iw-text-sm text-[var(--muted)]">{t.dropVol}</div>
            <div className="iw-text-heading font-bold text-[var(--accent)]">
              {sim.drop_vol_pl.toFixed(2)}{" "}
              <span className="iw-text-sm font-normal text-[var(--muted)]">pL</span>
            </div>
          </div>

          <div className="px-3.5 py-3 space-y-0.5">
            <div className="iw-text-sm text-[var(--muted)]">{t.fMax}</div>
            <div className="iw-text-heading font-bold text-[var(--ink)]">
              {m.fMax_khz.toFixed(1)}{" "}
              <span className="iw-text-sm font-normal text-[var(--muted)]">kHz</span>
            </div>
          </div>

          <div className="px-3.5 py-3 space-y-0.5">
            <div className="iw-text-sm text-[var(--muted)]">{t.peakSlew}</div>
            <div className="iw-text-heading font-bold text-[var(--ink)]">
              {m.peakSlew_v_per_us.toFixed(1)}{" "}
              <span className="iw-text-sm font-normal text-[var(--muted)]">V/µs</span>
            </div>
          </div>

          <div className="px-3.5 py-3 space-y-0.5">
            <div className="iw-text-sm text-[var(--muted)]">{t.capPower}</div>
            <div className="iw-text-heading font-bold text-[var(--ink)]">
              {m.capacitivePower_mw.toFixed(1)}{" "}
              <span className="iw-text-sm font-normal text-[var(--muted)]">mW</span>
            </div>
          </div>

          <div className="px-3.5 py-3 space-y-0.5 col-span-2 sm:col-span-1">
            <div className="iw-text-sm text-[var(--muted)]">{t.residualRms}</div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="iw-text-heading font-bold text-[var(--ink)]">
                {sim.residual_rms_v_eq.toFixed(2)}{" "}
                <span className="iw-text-sm font-normal text-[var(--muted)]">V</span>
              </span>
              {gradeLabel && (
                <span className="iw-text-sm font-semibold" style={{ color: gradeColor }}>
                  {gradeLabel}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* DRC Rule Verification List */}
      <div className="iw-card px-4 py-3 space-y-2 tabular-nums">
        <div className="flex items-center justify-between">
          <h3 className="m-0 font-semibold iw-text-body text-[var(--ink)]">{t.drcChecks}</h3>
          <span className="iw-text-sm text-[var(--muted)]">
            {lang === "zh"
              ? `${report.errorCount} 项错误 · ${report.warnCount} 项提示`
              : `${report.errorCount} errors · ${report.warnCount} warnings`}
          </span>
        </div>

        {report.issues.length === 0 ? (
          <div className="iw-text-sm text-[var(--sage)] font-medium">
            {t.drcClean}
          </div>
        ) : (
          <div className="divide-y divide-[var(--line)] border-t border-[var(--line)] pt-1">
            {report.issues.map((iss, i) => {
              const isErr = iss.severity === "error";
              return (
                <div
                  key={i}
                  className="py-1.5 iw-text-sm flex items-baseline gap-2.5"
                  style={{ color: isErr ? "var(--danger)" : "var(--warn)" }}
                >
                  <span className="font-semibold shrink-0">
                    {isErr
                      ? lang === "zh"
                        ? "错误"
                        : "Error"
                      : lang === "zh"
                        ? "提示"
                        : "Warning"}
                  </span>
                  <span className="text-[var(--ink)]">
                    {formatDrcMessage(lang, iss.messageKey, iss.params)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
