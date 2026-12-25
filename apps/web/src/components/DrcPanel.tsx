import type { DrcReport, SimulationResult } from "@inkwave/core";
import { DICT, formatDrcMessage, type Lang } from "../i18n/dict.js";

interface Props {
  report: DrcReport;
  sim: SimulationResult;
  lang: Lang;
}

export function DrcMetricsStrip({ report, sim, lang }: Props) {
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

  const offMargin = m.offChannelMargin_v_eq;
  const offPeak = m.offChannelPeak_v_eq;
  const offColor =
    offMargin === null
      ? "var(--muted)"
      : offMargin <= 0
        ? "var(--danger)"
        : offMargin < sim.p_cap_v * 0.15
          ? "var(--warn)"
          : "var(--sage)";

  return (
    <div className="iw-card overflow-hidden shrink-0">
      <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--line)] tabular-nums">
        <div
          className="px-3 py-2 space-y-0.5"
          title={
            sim.subdrop_volumes_pl.length > 0
              ? `Lobes (pL): ${sim.subdrop_volumes_pl.map((v) => v.toFixed(2)).join(" + ")}`
              : undefined
          }
        >
          <div className="iw-text-sm text-[var(--muted)] truncate">{t.dropVol}</div>
          <div className="flex items-baseline justify-between gap-1">
            <span className="iw-text-heading font-bold text-[var(--accent)]">
              {sim.drop_vol_pl.toFixed(2)}{" "}
              <span className="iw-text-sm font-normal text-[var(--muted)]">pL</span>
            </span>
            {sim.subdrop_count > 1 && (
              <span className="iw-text-sm text-[var(--muted)]">
                {sim.subdrop_count}×
              </span>
            )}
          </div>
        </div>

        <div
          className="px-3 py-2 space-y-0.5"
          title={`${t.maxScanSpeed}: ${m.maxScanSpeed_mm_s.toFixed(0)} mm/s @ ${m.targetDpi} DPI`}
        >
          <div className="iw-text-sm text-[var(--muted)] truncate">{t.fMax}</div>
          <div className="flex items-baseline justify-between gap-1">
            <span className="iw-text-heading font-bold text-[var(--ink)]">
              {m.fMax_khz.toFixed(1)}{" "}
              <span className="iw-text-sm font-normal text-[var(--muted)]">kHz</span>
            </span>
            <span className="iw-text-sm text-[var(--muted)] truncate">
              {Math.round(m.maxScanSpeed_mm_s)} mm/s
            </span>
          </div>
        </div>

        <div className="px-3 py-2 space-y-0.5">
          <div className="iw-text-sm text-[var(--muted)] truncate">
            {offPeak !== null ? t.offChannelMargin : t.peakSlew}
          </div>
          {offPeak !== null && offMargin !== null ? (
            <div className="flex items-baseline justify-between gap-1">
              <span className="iw-text-heading font-bold" style={{ color: offColor }}>
                {offMargin >= 0 ? "+" : ""}
                {offMargin.toFixed(1)}{" "}
                <span className="iw-text-sm font-normal text-[var(--muted)]">V</span>
              </span>
              <span className="iw-text-sm text-[var(--muted)]">p={offPeak.toFixed(1)}</span>
            </div>
          ) : (
            <div className="iw-text-heading font-bold text-[var(--ink)]">
              {m.peakSlew_v_per_us > 999
                ? ">999"
                : m.peakSlew_v_per_us.toFixed(1)}{" "}
              <span className="iw-text-sm font-normal text-[var(--muted)]">V/µs</span>
            </div>
          )}
        </div>

        <div className="px-3 py-2 space-y-0.5">
          <div className="iw-text-sm text-[var(--muted)] truncate">{t.capPower}</div>
          <div className="iw-text-heading font-bold text-[var(--ink)]">
            {m.capacitivePower_mw.toFixed(1)}{" "}
            <span className="iw-text-sm font-normal text-[var(--muted)]">mW</span>
          </div>
        </div>

        <div className="px-3 py-2 space-y-0.5 col-span-2 sm:col-span-1">
          <div className="iw-text-sm text-[var(--muted)] truncate">{t.residualRms}</div>
          <div className="flex items-baseline justify-between gap-1.5">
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
  );
}

export function DrcIssuesCard({
  report,
  lang
}: {
  report: DrcReport;
  lang: Lang;
}) {
  const t = DICT[lang];

  return (
    <div className="iw-card px-3.5 py-2.5 space-y-1.5 tabular-nums shrink-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 font-semibold iw-text-body text-[var(--ink)]">{t.drcChecks}</h3>
        <span className="iw-text-sm text-[var(--muted)]">
          {lang === "zh"
            ? `${report.errorCount} 错误 · ${report.warnCount} 提示`
            : `${report.errorCount} errors · ${report.warnCount} warnings`}
        </span>
      </div>

      {report.issues.length === 0 ? (
        <div className="iw-text-sm text-[var(--sage)] font-medium">{t.drcClean}</div>
      ) : (
        <div className="divide-y divide-[var(--line)] border-t border-[var(--line)] pt-1 max-h-[68px] overflow-y-auto pr-1">
          {report.issues.map((iss, i) => {
            const isErr = iss.severity === "error";
            const isInfo = iss.severity === "info";
            return (
              <div
                key={i}
                className="py-1 iw-text-sm flex items-baseline gap-2"
                style={{
                  color: isErr ? "var(--danger)" : isInfo ? "var(--accent)" : "var(--warn)"
                }}
              >
                <span className="font-semibold shrink-0">
                  {isErr
                    ? lang === "zh"
                      ? "错误"
                      : "Error"
                    : isInfo
                      ? lang === "zh"
                        ? "说明"
                        : "Info"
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
  );
}

export function DrcPanel({ report, sim, lang }: Props) {
  return (
    <div className="space-y-2.5">
      <DrcMetricsStrip report={report} sim={sim} lang={lang} />
      <DrcIssuesCard report={report} lang={lang} />
    </div>
  );
}
