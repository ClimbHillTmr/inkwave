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

  const vNorm = Math.max(-1, Math.min(1, vNow / Math.max(10, Math.abs(compiled.vMax), Math.abs(compiled.vMin))));
  const bend = vNorm * 11; // >0 bends outward (draw), <0 bends inward (push)
  const meniscusDy = qNow > 0.2 ? 12 : Math.max(-6, Math.min(8, pNow * 0.25));

  const stateLabel =
    qNow > 0.2
      ? lang === "zh"
        ? "喷射出流 (Ejecting)"
        : "Ejecting Droplet"
      : vNorm > 0.2
        ? lang === "zh"
          ? "外弯吸墨 (Draw)"
          : "Outward Pull (Draw)"
        : vNorm < -0.2
          ? lang === "zh"
            ? "内夹推挤 (Push)"
            : "Inward Squeeze (Push)"
          : lang === "zh"
            ? "静息平衡 (Idle)"
            : "Quiescent";

  return (
    <div className="iw-card p-3 flex items-center justify-between gap-4">
      <div className="space-y-1 text-xs">
        <div className="font-semibold text-[var(--ink)]">
          {lang === "zh" ? "压电腔壁与弯月面实时映射" : "Piezo Wall & Meniscus State"}
        </div>
        <div className="font-mono-code text-[11px] text-[var(--muted)]">
          t = {tQuery.toFixed(2)} µs · V = {vNow.toFixed(1)} V · p = {pNow.toFixed(1)} V-eq
        </div>
        <div className="inline-block px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] font-semibold text-[11px]">
          {stateLabel}
        </div>
      </div>

      <svg width="160" height="78" viewBox="0 0 160 78" className="shrink-0">
        {/* Ink chamber */}
        <path
          d={`M 25 14 Q ${65} ${14 - bend} 105 14 L 118 28 L 118 50 L 105 64 Q ${65} ${64 + bend} 25 64 Z`}
          fill="var(--accent-soft)"
          stroke="var(--accent)"
          strokeWidth="2"
        />
        {/* Nozzle orifice */}
        <rect x="118" y="31" width="14" height="16" fill="var(--accent-soft)" stroke="var(--accent)" strokeWidth="1.5" />
        {/* Meniscus */}
        <path
          d={`M 132 31 Q ${132 + meniscusDy} 39 132 47`}
          fill="none"
          stroke="var(--signal-stroke)"
          strokeWidth="2.4"
        />
        {qNow > 0.2 && <circle cx="149" cy="39" r="4" fill="var(--accent)" />}
      </svg>
    </div>
  );
}
