import type { CompiledWaveform, SimulationResult } from "@inkwave/core";
import type { Lang } from "../i18n/dict.js";

interface Props {
  compiled: CompiledWaveform;
  sim: SimulationResult;
  hoverTimeUs: number | null;
  lang: Lang;
}

export function PiezoSchematicWidget({ compiled, sim, hoverTimeUs, lang }: Props) {
  const tQuery = hoverTimeUs ?? compiled.duration_us * 0.35;
  const idx = Math.min(compiled.v.length - 1, Math.max(0, Math.round(tQuery / compiled.dt_us)));
  const vNow = compiled.v[idx] ?? 0;
  const pIdx = Math.min(sim.p_v_eq.length - 1, idx);
  const pNow = sim.p_v_eq[pIdx] ?? 0;
  const qNow = sim.q_proxy[pIdx] ?? 0;

  const vMaxAbs = Math.max(10, Math.abs(compiled.vMax), Math.abs(compiled.vMin));
  const vNorm = Math.max(-1, Math.min(1, vNow / vMaxAbs));
  const pScale = Math.max(sim.p_cap_v * 1.4, Math.abs(sim.p_peak_v_eq), 10);
  const pNorm = Math.max(-1, Math.min(1, pNow / pScale));

  const bend = vNorm * 8.2;
  const isEjecting = qNow > 0.2;
  const meniscusDx = isEjecting ? 14 : Math.max(-6, Math.min(8, pNorm * 9));
  const dropProgress = isEjecting ? Math.min(1, qNow / Math.max(0.5, sim.q_peak_proxy)) : 0;

  const chamberFill =
    pNorm > 0.08
      ? `rgba(245, 176, 65, ${(0.12 + Math.min(0.28, pNorm * 0.28)).toFixed(2)})`
      : pNorm < -0.08
        ? `rgba(56, 217, 192, ${(0.10 + Math.min(0.24, -pNorm * 0.24)).toFixed(2)})`
        : "var(--accent-soft)";

  const stateLabel = isEjecting
    ? lang === "zh"
      ? "喷射出流"
      : "Droplet ejection"
    : vNorm > 0.2
      ? lang === "zh"
        ? "外弯吸墨"
        : "Outward draw"
      : vNorm < -0.2
        ? lang === "zh"
          ? "内夹推挤"
          : "Inward push"
        : lang === "zh"
          ? "静息平衡"
          : "Quiescent";

  return (
    <div className="iw-card px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
      <div className="space-y-1.5 min-w-0">
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className="m-0 font-semibold iw-text-body text-[var(--ink)]">
            {lang === "zh" ? "压电微腔与弯月面实时剖面" : "Piezo chamber & meniscus cutaway"}
          </h3>
          <span className="iw-text-sm text-[var(--muted)]">· {stateLabel}</span>
        </div>

        <div className="flex flex-wrap gap-4 iw-text-sm tabular-nums">
          <span>
            <span className="text-[var(--muted)]">{lang === "zh" ? "时刻 " : "Time "}</span>
            <strong className="font-semibold text-[var(--ink)]">{tQuery.toFixed(2)} µs</strong>
          </span>
          <span>
            <span className="text-[var(--muted)]">{lang === "zh" ? "电压 " : "Drive "}</span>
            <strong className="font-semibold text-[var(--accent)]">{vNow.toFixed(1)} V</strong>
          </span>
          <span>
            <span className="text-[var(--muted)]">{lang === "zh" ? "声压 " : "Pressure "}</span>
            <strong className="font-semibold text-[var(--pressure-accent)]">
              {pNow >= 0 ? "+" : ""}
              {pNow.toFixed(1)} V-eq
            </strong>
          </span>
        </div>
      </div>

      {/* Compact Unboxed Subtractive Hardware Cutaway */}
      <svg
        width="284"
        height="82"
        viewBox="0 0 284 82"
        className="shrink-0"
        aria-label={lang === "zh" ? "压电腔壁剖面图" : "Piezo printhead cutaway"}
      >
        <defs>
          <pattern id="iw-si-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--line-strong)" strokeWidth="1" strokeOpacity="0.55" />
          </pattern>
        </defs>

        {/* Supply manifold inlet */}
        <path
          d="M 16 33 L 42 33 L 42 57 L 16 57"
          fill={chamberFill}
          stroke="var(--line-strong)"
          strokeWidth="1.2"
        />

        {/* Top & Bottom PZT Actuator Stack */}
        <path
          d={`M 46 21 Q 104 ${21 - bend} 162 21 L 162 15 Q 104 ${15 - bend} 46 15 Z`}
          fill="var(--accent)"
          fillOpacity={0.22 + Math.abs(vNorm) * 0.42}
          stroke="var(--accent)"
          strokeWidth="1.2"
        />
        <path
          d={`M 46 69 Q 104 ${69 + bend} 162 69 L 162 75 Q 104 ${75 + bend} 46 75 Z`}
          fill="var(--accent)"
          fillOpacity={0.22 + Math.abs(vNorm) * 0.42}
          stroke="var(--accent)"
          strokeWidth="1.2"
        />

        {/* Ink Acoustic Cavity */}
        <path
          d={`M 42 23 Q 104 ${23 - bend} 166 23 L 186 36 L 186 54 L 166 67 Q 104 ${67 + bend} 42 67 Z`}
          fill={chamberFill}
          stroke="var(--ink-secondary)"
          strokeWidth="1.4"
        />

        {/* Spatial Acoustic Pressure Wavefronts */}
        {Math.abs(pNorm) > 0.1 && (
          <>
            <path
              d="M 118 31 Q 126 45 118 59"
              fill="none"
              stroke={pNorm > 0 ? "var(--pressure-accent)" : "var(--accent)"}
              strokeWidth="1.3"
              strokeOpacity="0.55"
              strokeDasharray="2.5 2.5"
            />
            <path
              d="M 138 29 Q 147 45 138 61"
              fill="none"
              stroke={pNorm > 0 ? "var(--pressure-accent)" : "var(--accent)"}
              strokeWidth="1.5"
              strokeOpacity="0.8"
            />
            <path
              d="M 158 31 Q 165 45 158 59"
              fill="none"
              stroke={pNorm > 0 ? "var(--pressure-accent)" : "var(--accent)"}
              strokeWidth="1.5"
              strokeOpacity="0.9"
            />
          </>
        )}

        {/* Silicon Nozzle Plate */}
        <rect x="186" y="18" width="16" height="19" fill="url(#iw-si-hatch)" stroke="var(--line-strong)" strokeWidth="1" />
        <rect x="186" y="53" width="16" height="19" fill="url(#iw-si-hatch)" stroke="var(--line-strong)" strokeWidth="1" />

        {/* Tapered Nozzle Orifice */}
        <path
          d="M 186 37 L 202 39.5 L 202 50.5 L 186 53 Z"
          fill={chamberFill}
          stroke="var(--ink-secondary)"
          strokeWidth="1.3"
        />

        {/* Dynamic Capillary Meniscus */}
        <path
          d={`M 202 39.5 Q ${202 + meniscusDx} 45 202 50.5`}
          fill="none"
          stroke={isEjecting ? "var(--outflow-accent)" : "var(--signal-stroke)"}
          strokeWidth="2.1"
          strokeLinecap="round"
        />

        {/* Ejecting Ligament & Droplet */}
        {isEjecting && (
          <>
            <line
              x1="208"
              y1="45"
              x2={222 + dropProgress * 12}
              y2="45"
              stroke="var(--outflow-accent)"
              strokeWidth={Math.max(1.2, 2.6 - dropProgress * 1.2)}
              strokeLinecap="round"
              opacity="0.85"
            />
            <circle
              cx={233 + dropProgress * 20}
              cy="45"
              r={3.4 + dropProgress * 2}
              fill="var(--outflow-accent)"
            />
          </>
        )}

        {/* Leader-dots & sentence-case callouts */}
        <circle cx="28" cy="33" r="1.7" fill="var(--muted)" />
        <line x1="28" y1="33" x2="28" y2="12" stroke="var(--line-strong)" strokeWidth="1" />
        <text x="28" y="9" textAnchor="middle" fontSize="10" fill="var(--muted)">
          {lang === "zh" ? "供墨歧管" : "Manifold"}
        </text>

        <circle cx="104" cy={15 - bend} r="1.7" fill="var(--accent)" />
        <text
          x="104"
          y={Math.max(9, 10 - bend * 0.4)}
          textAnchor="middle"
          fontSize="10"
          fontWeight="500"
          fill="var(--ink-secondary)"
          stroke="var(--surface)"
          strokeWidth="3"
          paintOrder="stroke"
        >
          {lang === "zh" ? "PZT 压电层" : "PZT actuator"}
        </text>

        <circle cx="202" cy="39.5" r="1.7" fill="var(--muted)" />
        <line x1="202" y1="39.5" x2="226" y2="14" stroke="var(--line-strong)" strokeWidth="1" />
        <text x="229" y="13" textAnchor="start" fontSize="10" fill="var(--muted)">
          {lang === "zh" ? "弯月面" : "Meniscus"}
        </text>
      </svg>
    </div>
  );
}
