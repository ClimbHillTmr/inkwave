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
      ? `rgba(245, 176, 65, ${(0.12 + Math.min(0.32, pNorm * 0.3)).toFixed(2)})`
      : pNorm < -0.08
        ? `rgba(56, 217, 192, ${(0.12 + Math.min(0.28, -pNorm * 0.28)).toFixed(2)})`
        : "var(--accent-soft)";

  const stateLabel = isEjecting
    ? lang === "zh"
      ? "喷射出流"
      : "Ejecting"
    : vNorm > 0.2
      ? lang === "zh"
        ? "外弯吸墨"
        : "Outward Draw"
      : vNorm < -0.2
        ? lang === "zh"
          ? "内夹推挤"
          : "Inward Push"
        : lang === "zh"
          ? "静息平衡"
          : "Quiescent";

  const stateDotColor = isEjecting
    ? "var(--outflow-accent)"
    : Math.abs(vNorm) > 0.2
      ? "var(--accent)"
      : "var(--muted)";

  return (
    <div className="iw-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-2 min-w-0">
        <div className="flex items-center gap-2">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: stateDotColor }}
          />
          <span className="text-[13px] font-semibold text-[var(--ink)]">
            {lang === "zh" ? "压电微腔与弯月面剖面映射" : "Piezo Chamber & Meniscus Cutaway"}
          </span>
          <span className="text-xs font-medium text-[var(--muted)]">· {stateLabel}</span>
        </div>

        <div className="grid grid-cols-3 gap-3 text-[11.5px] font-mono-code tabular-nums">
          <div>
            <div className="text-[10.5px] font-sans text-[var(--muted)]">
              {lang === "zh" ? "采样时刻" : "Sample t"}
            </div>
            <div className="text-[var(--ink)] font-semibold">{tQuery.toFixed(2)} µs</div>
          </div>
          <div>
            <div className="text-[10.5px] font-sans text-[var(--muted)]">
              {lang === "zh" ? "驱动电压" : "Drive V"}
            </div>
            <div className="text-[var(--accent)] font-semibold">{vNow.toFixed(1)} V</div>
          </div>
          <div>
            <div className="text-[10.5px] font-sans text-[var(--muted)]">
              {lang === "zh" ? "腔内声压" : "Acoustic p"}
            </div>
            <div className="text-[var(--pressure-accent)] font-semibold">
              {pNow >= 0 ? "+" : ""}
              {pNow.toFixed(1)} V-eq
            </div>
          </div>
        </div>
      </div>

      {/* Hardware Cutaway Cross-Section SVG */}
      <svg
        width="244"
        height="96"
        viewBox="0 0 244 96"
        className="shrink-0 rounded-md bg-[var(--surface-subtle)] border border-[var(--line)]"
        aria-label={lang === "zh" ? "压电腔壁剖面图" : "Piezo printhead cutaway"}
      >
        <defs>
          <pattern id="iw-si-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--line-strong)" strokeWidth="1" strokeOpacity="0.45" />
          </pattern>
        </defs>

        {/* Supply manifold inlet */}
        <rect x="6" y="34" width="22" height="28" fill={chamberFill} stroke="var(--line-strong)" strokeWidth="1" />
        <text x="17" y="51" textAnchor="middle" fontSize="8" fill="var(--muted)" fontFamily="var(--mono)">
          IN
        </text>

        {/* Top & Bottom PZT Actuator Stack (bends with V) */}
        <path
          d={`M 32 18 Q 84 ${18 - bend} 136 18 L 136 11 Q 84 ${11 - bend} 32 11 Z`}
          fill="var(--accent)"
          fillOpacity={0.22 + Math.abs(vNorm) * 0.45}
          stroke="var(--accent)"
          strokeWidth="1.2"
        />
        <path
          d={`M 32 78 Q 84 ${78 + bend} 136 78 L 136 85 Q 84 ${85 + bend} 32 85 Z`}
          fill="var(--accent)"
          fillOpacity={0.22 + Math.abs(vNorm) * 0.45}
          stroke="var(--accent)"
          strokeWidth="1.2"
        />

        {/* PZT Label */}
        <text x="84" y="10" textAnchor="middle" fontSize="8" fill="var(--muted)" fontFamily="var(--mono)">
          PZT
        </text>

        {/* Ink Chamber Cavity */}
        <path
          d={`M 28 20 Q 84 ${20 - bend} 140 20 L 160 36 L 160 60 L 140 76 Q 84 ${76 + bend} 28 76 Z`}
          fill={chamberFill}
          stroke="var(--ink-secondary)"
          strokeWidth="1.6"
        />

        {/* Acoustic Pressure Wave Arc inside Chamber */}
        {Math.abs(pNorm) > 0.12 && (
          <>
            <path
              d="M 104 32 Q 112 48 104 64"
              fill="none"
              stroke={pNorm > 0 ? "var(--pressure-accent)" : "var(--accent)"}
              strokeWidth="1.4"
              strokeOpacity="0.65"
              strokeDasharray="2 2"
            />
            <path
              d="M 122 28 Q 131 48 122 68"
              fill="none"
              stroke={pNorm > 0 ? "var(--pressure-accent)" : "var(--accent)"}
              strokeWidth="1.6"
              strokeOpacity="0.85"
            />
          </>
        )}

        {/* Nozzle Silicon Plate (hatched) */}
        <rect x="160" y="14" width="18" height="24" fill="url(#iw-si-hatch)" stroke="var(--line-strong)" strokeWidth="1" />
        <rect x="160" y="58" width="18" height="24" fill="url(#iw-si-hatch)" stroke="var(--line-strong)" strokeWidth="1" />

        {/* Tapered Nozzle Orifice */}
        <path
          d="M 160 38 L 178 41 L 178 55 L 160 58 Z"
          fill={chamberFill}
          stroke="var(--ink-secondary)"
          strokeWidth="1.4"
        />

        {/* Dynamic Meniscus */}
        <path
          d={`M 178 41 Q ${178 + meniscusDx} 48 178 55`}
          fill="none"
          stroke={isEjecting ? "var(--outflow-accent)" : "var(--signal-stroke)"}
          strokeWidth="2.2"
          strokeLinecap="round"
        />

        {/* Ejecting Ligament & Droplet */}
        {isEjecting && (
          <>
            <line
              x1="184"
              y1="48"
              x2={198 + dropProgress * 12}
              y2="48"
              stroke="var(--outflow-accent)"
              strokeWidth={Math.max(1.2, 2.8 - dropProgress * 1.3)}
              strokeLinecap="round"
              opacity="0.85"
            />
            <circle
              cx={208 + dropProgress * 18}
              cy="48"
              r={3.5 + dropProgress * 2.2}
              fill="var(--outflow-accent)"
            />
          </>
        )}

        {/* Nozzle Label */}
        <text x="169" y="92" textAnchor="middle" fontSize="8" fill="var(--muted)" fontFamily="var(--mono)">
          NOZZLE
        </text>
      </svg>
    </div>
  );
}
