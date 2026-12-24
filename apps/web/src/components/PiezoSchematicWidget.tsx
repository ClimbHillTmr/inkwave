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

  const bend = vNorm * 9.5; // >0 bends outward (draw), <0 bends inward (push)
  const isEjecting = qNow > 0.2;
  const meniscusDx = isEjecting ? 15 : Math.max(-7, Math.min(9, pNorm * 10));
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
    <div className="iw-card px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-2.5 min-w-0">
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className="m-0 font-semibold iw-text-body text-[var(--ink)]">
            {lang === "zh" ? "压电微腔与弯月面实时剖面" : "Piezo chamber & meniscus cutaway"}
          </h3>
          <span className="iw-text-sm text-[var(--muted)]">· {stateLabel}</span>
        </div>

        <div className="flex flex-wrap gap-5 iw-text-sm tabular-nums">
          <div>
            <div className="text-[var(--muted)]">{lang === "zh" ? "采样时刻" : "Sample time"}</div>
            <div className="font-semibold text-[var(--ink)]">{tQuery.toFixed(2)} µs</div>
          </div>
          <div>
            <div className="text-[var(--muted)]">{lang === "zh" ? "驱动电压" : "Drive voltage"}</div>
            <div className="font-semibold text-[var(--accent)]">{vNow.toFixed(1)} V</div>
          </div>
          <div>
            <div className="text-[var(--muted)]">{lang === "zh" ? "腔内声压" : "Cavity pressure"}</div>
            <div className="font-semibold text-[var(--pressure-accent)]">
              {pNow >= 0 ? "+" : ""}
              {pNow.toFixed(1)} V-eq
            </div>
          </div>
        </div>
      </div>

      {/* Unboxed Subtractive Hardware Cutaway with Leader-Dots & Sentence-Case Labels */}
      <svg
        width="312"
        height="104"
        viewBox="0 0 312 104"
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
          d="M 18 40 L 46 40 L 46 68 L 18 68"
          fill={chamberFill}
          stroke="var(--line-strong)"
          strokeWidth="1.2"
        />

        {/* Top & Bottom PZT Actuator Stack (bends dynamically with V) */}
        <path
          d={`M 50 24 Q 112 ${24 - bend} 174 24 L 174 17 Q 112 ${17 - bend} 50 17 Z`}
          fill="var(--accent)"
          fillOpacity={0.22 + Math.abs(vNorm) * 0.42}
          stroke="var(--accent)"
          strokeWidth="1.2"
        />
        <path
          d={`M 50 84 Q 112 ${84 + bend} 174 84 L 174 91 Q 112 ${91 + bend} 50 91 Z`}
          fill="var(--accent)"
          fillOpacity={0.22 + Math.abs(vNorm) * 0.42}
          stroke="var(--accent)"
          strokeWidth="1.2"
        />

        {/* Ink Acoustic Cavity */}
        <path
          d={`M 46 26 Q 112 ${26 - bend} 178 26 L 200 42 L 200 66 L 178 82 Q 112 ${82 + bend} 46 82 Z`}
          fill={chamberFill}
          stroke="var(--ink-secondary)"
          strokeWidth="1.5"
        />

        {/* Spatial Acoustic Pressure Wavefronts inside Cavity */}
        {Math.abs(pNorm) > 0.1 && (
          <>
            <path
              d="M 126 36 Q 135 54 126 72"
              fill="none"
              stroke={pNorm > 0 ? "var(--pressure-accent)" : "var(--accent)"}
              strokeWidth="1.3"
              strokeOpacity="0.55"
              strokeDasharray="2.5 2.5"
            />
            <path
              d="M 148 33 Q 158 54 148 75"
              fill="none"
              stroke={pNorm > 0 ? "var(--pressure-accent)" : "var(--accent)"}
              strokeWidth="1.5"
              strokeOpacity="0.8"
            />
            <path
              d="M 170 36 Q 178 54 170 72"
              fill="none"
              stroke={pNorm > 0 ? "var(--pressure-accent)" : "var(--accent)"}
              strokeWidth="1.5"
              strokeOpacity="0.9"
            />
          </>
        )}

        {/* Silicon Nozzle Plate Cross-Section */}
        <rect x="200" y="20" width="18" height="24" fill="url(#iw-si-hatch)" stroke="var(--line-strong)" strokeWidth="1" />
        <rect x="200" y="64" width="18" height="24" fill="url(#iw-si-hatch)" stroke="var(--line-strong)" strokeWidth="1" />

        {/* Tapered Nozzle Orifice */}
        <path
          d="M 200 44 L 218 47 L 218 61 L 200 64 Z"
          fill={chamberFill}
          stroke="var(--ink-secondary)"
          strokeWidth="1.4"
        />

        {/* Dynamic Capillary Meniscus */}
        <path
          d={`M 218 47 Q ${218 + meniscusDx} 54 218 61`}
          fill="none"
          stroke={isEjecting ? "var(--outflow-accent)" : "var(--signal-stroke)"}
          strokeWidth="2.2"
          strokeLinecap="round"
        />

        {/* Ejecting Ligament & Droplet */}
        {isEjecting && (
          <>
            <line
              x1="224"
              y1="54"
              x2={240 + dropProgress * 14}
              y2="54"
              stroke="var(--outflow-accent)"
              strokeWidth={Math.max(1.2, 2.8 - dropProgress * 1.3)}
              strokeLinecap="round"
              opacity="0.85"
            />
            <circle
              cx={252 + dropProgress * 22}
              cy="54"
              r={3.6 + dropProgress * 2.2}
              fill="var(--outflow-accent)"
            />
          </>
        )}

        {/* Leader-dots & sentence-case callouts (demolab research-visuals cutaway style) */}
        <circle cx="30" cy="40" r="1.8" fill="var(--muted)" />
        <line x1="30" y1="40" x2="30" y2="14" stroke="var(--line-strong)" strokeWidth="1" />
        <text x="30" y="10" textAnchor="middle" fontSize="10.5" fill="var(--muted)">
          {lang === "zh" ? "供墨歧管" : "Manifold"}
        </text>

        <circle cx="112" cy={17 - bend} r="1.8" fill="var(--accent)" />
        <text
          x="112"
          y={Math.max(10, 11 - bend * 0.45)}
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="500"
          fill="var(--ink-secondary)"
          stroke="var(--surface)"
          strokeWidth="3"
          paintOrder="stroke"
        >
          {lang === "zh" ? "PZT 压电层" : "PZT actuator"}
        </text>

        <circle cx="218" cy="47" r="1.8" fill="var(--muted)" />
        <line x1="218" y1="47" x2="246" y2="18" stroke="var(--line-strong)" strokeWidth="1" />
        <text x="249" y="15" textAnchor="start" fontSize="10.5" fill="var(--muted)">
          {lang === "zh" ? "弯月面" : "Meniscus"}
        </text>
      </svg>
    </div>
  );
}
