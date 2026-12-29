import { useMemo, useState } from "react";
import {
  computeFluidicsWindow,
  evaluateMeniscusLatency,
  generateMeniscusRecoveryCurve,
  resolveMeniscusLatencyModel,
  type FluidicsInput,
  type FluidicsWindowOverridePlugin,
  type HeadProfile,
  type InkWaveDocument,
  type MeniscusLatencyOverridePlugin,
  type MeniscusRiskTier,
  type SimulationResult
} from "@inkwave/core";
import { DICT, type Lang } from "../i18n/dict.js";

interface Props {
  lang: Lang;
  doc?: InkWaveDocument;
  profile?: HeadProfile;
  sim?: SimulationResult;
  fluidicsOverride?: FluidicsWindowOverridePlugin;
  latencyOverride?: MeniscusLatencyOverridePlugin;
  onApplyTaUs?: (taUs: number) => void;
}

interface FluidPreset {
  id: string;
  labelEn: string;
  labelZh: string;
  input: FluidicsInput;
}

const SYNTHETIC_FLUID_PRESETS: FluidPreset[] = [
  {
    id: "standard-ink",
    labelEn: "Standard Printable Ink (10 cP, 32 mN/m)",
    labelZh: "经典可喷墨水（10 cP, 32 mN/m）",
    input: {
      viscosity_cp: 10.0,
      surfaceTension_mn_m: 32.0,
      density_kg_m3: 1050,
      nozzleDiameter_um: 25,
      cavityLength_mm: 2.64,
      acousticSpeed_m_s: 1200,
      jetVelocity_m_s: 6.0
    }
  },
  {
    id: "low-visc-solvent",
    labelEn: "Low-Viscosity Model Fluid (2.0 cP, 30 mN/m)",
    labelZh: "低黏高 Z 模型流体（2.0 cP, 30 mN/m）",
    input: {
      viscosity_cp: 2.0,
      surfaceTension_mn_m: 30.0,
      density_kg_m3: 1000,
      nozzleDiameter_um: 35,
      cavityLength_mm: 3.0,
      acousticSpeed_m_s: 1200,
      jetVelocity_m_s: 6.0
    }
  },
  {
    id: "high-visc-slurry",
    labelEn: "High-Viscosity Slurry (28 cP, 35 mN/m)",
    labelZh: "高黏功能浆料（28 cP, 35 mN/m）",
    input: {
      viscosity_cp: 28.0,
      surfaceTension_mn_m: 35.0,
      density_kg_m3: 1250,
      nozzleDiameter_um: 35,
      cavityLength_mm: 4.8,
      acousticSpeed_m_s: 1200,
      jetVelocity_m_s: 4.5
    }
  }
];

function extractActiveDriveVoltage(doc?: InkWaveDocument): number {
  if (!doc) return 24;
  if (doc.mode === "shared-wall" && doc.sharedWall) {
    return doc.sharedWall.drive_v;
  }
  if (doc.pwl && doc.pwl.segments.length > 0) {
    const base = doc.pwl.baseline_v ?? 0;
    const peak = Math.max(...doc.pwl.segments.map((s) => Math.abs(s.to_v - base)));
    return peak > 0 ? Number(peak.toFixed(2)) : 24;
  }
  return 24;
}

const LOG_IDLE_CURVE_US = Array.from({ length: 42 }, (_, i) =>
  Math.pow(10, 1 + (i / 41) * (Math.log10(50_000) - 1))
);

export function FluidicsPanel({
  lang,
  doc,
  profile,
  sim,
  fluidicsOverride,
  latencyOverride,
  onApplyTaUs
}: Props) {
  const t = DICT[lang];
  const [subMode, setSubMode] = useState<"capillary" | "latency">("capillary");

  // Capillary & Z-window state
  const [viscosity, setViscosity] = useState(10.0);
  const [surfaceTension, setSurfaceTension] = useState(32.0);
  const [density, setDensity] = useState(1050);
  const [nozzleDia, setNozzleDia] = useState(profile?.nozzleDiameter_um ?? 25);
  const [cavityLen, setCavityLen] = useState(2.64);
  const [soundSpeed, setSoundSpeed] = useState(1200);
  const [jetVel, setJetVel] = useState(6.0);
  const [appliedTa, setAppliedTa] = useState(false);

  // First-drop latency state (Ravasio 2016 + Hoath 2018)
  const [driveAmpV, setDriveAmpV] = useState<number>(() => extractActiveDriveVoltage(doc));
  const [idleTimeMs, setIdleTimeMs] = useState<number>(0.25); // 250 µs default (inside capillary-acoustic window)
  const [standoffMm, setStandoffMm] = useState<number>(1.0);
  const [tickleActive, setTickleActive] = useState<boolean>(() =>
    Boolean(doc?.grayscale?.levels.some((l) => l.isTickle))
  );

  const computed = useMemo(() => {
    try {
      const baseInput: FluidicsInput = {
        viscosity_cp: viscosity,
        surfaceTension_mn_m: surfaceTension,
        density_kg_m3: density,
        nozzleDiameter_um: nozzleDia,
        cavityLength_mm: cavityLen > 0 ? cavityLen : undefined,
        acousticSpeed_m_s: soundSpeed > 0 ? soundSpeed : undefined,
        jetVelocity_m_s: jetVel > 0 ? jetVel : undefined,
        meniscusOverride: fluidicsOverride
      };
      const res = computeFluidicsWindow(baseInput);
      const heuristicRef = fluidicsOverride
        ? computeFluidicsWindow({ ...baseInput, meniscusOverride: undefined })
            .recommended_meniscus_mbar
        : null;
      return { ok: true as const, res, heuristicRef };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }, [viscosity, surfaceTension, density, nozzleDia, cavityLen, soundSpeed, jetVel, fluidicsOverride]);

  const latencyModel = useMemo(
    () => resolveMeniscusLatencyModel(latencyOverride),
    [latencyOverride]
  );

  const latencyComputed = useMemo(() => {
    try {
      const baseInput = {
        driveVoltage_v: driveAmpV,
        nozzleDiameter_um: nozzleDia,
        viscosity_cp: viscosity,
        surfaceTension_mn_m: surfaceTension,
        baselineVelocity_m_s: sim && sim.drop_vel_m_s > 0 ? sim.drop_vel_m_s : jetVel > 0 ? jetVel : 6.0,
        standoff_mm: standoffMm,
        tickleActive,
        model: latencyModel
      };
      const res = evaluateMeniscusLatency(
        { ...baseInput, idleTime_us: Math.max(0, idleTimeMs * 1000) },
        profile
      );
      const curve = generateMeniscusRecoveryCurve(baseInput, LOG_IDLE_CURVE_US, profile);
      return { ok: true as const, res, curve };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }, [driveAmpV, idleTimeMs, nozzleDia, viscosity, surfaceTension, sim, jetVel, standoffMm, tickleActive, latencyModel, profile]);

  const applyPreset = (preset: FluidPreset) => {
    setViscosity(preset.input.viscosity_cp);
    setSurfaceTension(preset.input.surfaceTension_mn_m);
    setDensity(preset.input.density_kg_m3);
    setNozzleDia(preset.input.nozzleDiameter_um);
    setCavityLen(preset.input.cavityLength_mm ?? 2.64);
    setSoundSpeed(preset.input.acousticSpeed_m_s ?? 1200);
    setJetVel(preset.input.jetVelocity_m_s ?? 6.0);
  };

  const regimeMeta = (regime: string) => {
    switch (regime) {
      case "printable-window":
        return {
          color: "var(--sage)",
          bg: "var(--sage-soft)",
          label: lang === "zh" ? "经典稳定喷射窗 (2 ≤ Z ≤ 10)" : "Printable window (2 ≤ Z ≤ 10)"
        };
      case "high-z-marginal":
        return {
          color: "var(--warn)",
          bg: "var(--warn-soft)",
          label: lang === "zh" ? "低黏临界区 (10 < Z ≤ 14)" : "High-Z marginal (10 < Z ≤ 14)"
        };
      case "satellite-prone":
        return {
          color: "var(--danger)",
          bg: "var(--danger-soft)",
          label: lang === "zh" ? "高卫星滴风险区 (Z > 14)" : "Satellite-prone (Z > 14)"
        };
      case "marginal-viscous":
        return {
          color: "var(--warn)",
          bg: "var(--warn-soft)",
          label: lang === "zh" ? "高黏临界区 (1 ≤ Z < 2)" : "Marginal viscous (1 ≤ Z < 2)"
        };
      default:
        return {
          color: "var(--danger)",
          bg: "var(--danger-soft)",
          label: lang === "zh" ? "黏性过阻尼抑制区 (Z < 1)" : "Viscous-damped (Z < 1)"
        };
    }
  };

  const riskMeta = (tier: MeniscusRiskTier) => {
    switch (tier) {
      case "low":
        return { color: "var(--sage)", bg: "var(--sage-soft)", label: lang === "zh" ? "低风险" : "Low risk" };
      case "moderate":
        return { color: "var(--warn)", bg: "var(--warn-soft)", label: lang === "zh" ? "中等偏差" : "Moderate" };
      case "high":
        return { color: "var(--danger)", bg: "var(--danger-soft)", label: lang === "zh" ? "高首滴风险" : "High risk" };
      default:
        return {
          color: "var(--danger)",
          bg: "var(--danger-soft)",
          label: lang === "zh" ? "超出适用域" : "Out of domain"
        };
    }
  };

  const zLogPos = (z: number) => {
    const minLog = Math.log10(0.4);
    const maxLog = Math.log10(30);
    const clamped = Math.max(0.4, Math.min(30, z));
    return ((Math.log10(clamped) - minLog) / (maxLog - minLog)) * 100;
  };

  const logIdleSliderVal = Math.log10(Math.max(0.01, Math.min(10_000, idleTimeMs)));

  const formatTimeUs = (us: number): string => {
    if (us >= 1_000_000) return `${(us / 1_000_000).toFixed(2)} s`;
    if (us >= 1000) return `${(us / 1000).toFixed(2)} ms`;
    return `${us.toFixed(1)} µs`;
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5 tabular-nums">
      {/* Sub-mode Segmented Toggle */}
      <div className="iw-card px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 iw-text-sm">
        <div className="iw-segmented">
          <button
            className="iw-seg-btn"
            data-active={subMode === "capillary"}
            onClick={() => setSubMode("capillary")}
          >
            {t.fluidicsSubCapillary}
          </button>
          <button
            className="iw-seg-btn"
            data-active={subMode === "latency"}
            onClick={() => setSubMode("latency")}
          >
            {t.fluidicsSubLatency}
          </button>
        </div>
        <span className="text-[var(--muted)]">
          {subMode === "capillary"
            ? "Fromm (1984) · Reis-Derby (2000)"
            : "Ravasio (2016) · Hoath (2018)"}
        </span>
      </div>

      {subMode === "capillary" ? (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Left: Ink, Nozzle & Acoustic Cavity Inputs */}
          <section className="lg:col-span-5 iw-card p-4 flex flex-col gap-3.5 overflow-y-auto">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="m-0 iw-text-heading font-bold text-[var(--ink)]">{t.fluidicsTitle}</h3>
              <span className="iw-text-sm text-[var(--muted)]">Fromm · Reis-Derby</span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SYNTHETIC_FLUID_PRESETS.map((p) => (
                <button key={p.id} className="iw-btn" onClick={() => applyPreset(p)}>
                  {lang === "zh" ? p.labelZh : p.labelEn}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 iw-text-sm">
              <label className="space-y-1">
                <span className="block text-[var(--muted)] font-medium">
                  {lang === "zh" ? "动力黏度 η (cP / mPa·s)" : "Viscosity η (cP)"}
                </span>
                <input
                  type="number"
                  step="0.2"
                  min="0.1"
                  className="iw-input w-full"
                  value={viscosity}
                  onChange={(e) => setViscosity(Number(e.target.value))}
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[var(--muted)] font-medium">
                  {lang === "zh" ? "表面张力 σ (mN/m)" : "Surface tension σ (mN/m)"}
                </span>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  className="iw-input w-full"
                  value={surfaceTension}
                  onChange={(e) => setSurfaceTension(Number(e.target.value))}
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[var(--muted)] font-medium">
                  {lang === "zh" ? "墨水密度 ρ (kg/m³)" : "Density ρ (kg/m³)"}
                </span>
                <input
                  type="number"
                  step="10"
                  min="100"
                  className="iw-input w-full"
                  value={density}
                  onChange={(e) => setDensity(Number(e.target.value))}
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[var(--muted)] font-medium">
                  {lang === "zh" ? "喷孔直径 D (µm)" : "Nozzle diameter D (µm)"}
                </span>
                <input
                  type="number"
                  step="1"
                  min="2"
                  className="iw-input w-full"
                  value={nozzleDia}
                  onChange={(e) => setNozzleDia(Number(e.target.value))}
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[var(--muted)] font-medium">
                  {lang === "zh" ? "声学腔长 L (mm)" : "Cavity length L (mm)"}
                </span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  className="iw-input w-full"
                  value={cavityLen}
                  onChange={(e) => setCavityLen(Number(e.target.value))}
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[var(--muted)] font-medium">
                  {lang === "zh" ? "有效声速 c_eff (m/s)" : "Sound speed c_eff (m/s)"}
                </span>
                <input
                  type="number"
                  step="25"
                  min="100"
                  className="iw-input w-full"
                  value={soundSpeed}
                  onChange={(e) => setSoundSpeed(Number(e.target.value))}
                />
              </label>
              <label className="space-y-1 col-span-2">
                <span className="block text-[var(--muted)] font-medium">
                  {lang === "zh" ? "目标液滴喷射速度 v (m/s，可选)" : "Target jet velocity v (m/s, optional)"}
                </span>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  className="iw-input w-full"
                  value={jetVel}
                  onChange={(e) => setJetVel(Number(e.target.value))}
                />
              </label>
            </div>

            {!computed.ok && <div className="iw-text-sm text-[var(--danger)]">{computed.error}</div>}
          </section>

          {/* Right: Dimensionless KPIs, Z-Regime Map & Diagnostics */}
          <section className="lg:col-span-7 flex flex-col gap-3 min-h-0">
            {computed.ok && (
              <>
                <div className="iw-card overflow-hidden shrink-0">
                  <div className="grid grid-cols-2 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--line)]">
                    <div className="p-3.5 space-y-0.5">
                      <div className="iw-text-sm text-[var(--muted)]">Ohnesorge (Oh) / Z = 1/Oh</div>
                      <div className="iw-text-heading font-bold text-[var(--accent)]">
                        Z = {computed.res.z_number.toFixed(2)}{" "}
                        <span className="iw-text-sm font-normal text-[var(--muted)]">
                          (Oh {computed.res.ohnesorge_oh.toFixed(3)})
                        </span>
                      </div>
                    </div>
                    <div className="p-3.5 space-y-1">
                      <div className="iw-text-sm text-[var(--muted)]">
                        {lang === "zh" ? "拉普拉斯毛细限 P_cap" : "Laplace P_cap (4σ/D)"}
                      </div>
                      <div className="iw-text-heading font-bold text-[var(--ink)]">
                        {computed.res.laplace_p_cap_mbar.toFixed(1)}{" "}
                        <span className="iw-text-sm font-normal text-[var(--muted)]">mbar</span>
                      </div>
                      <div className="iw-text-sm text-[var(--ink-secondary)]">
                        {lang === "zh" ? "负压窗 " : "Meniscus "}
                        <strong>
                          {computed.res.recommended_meniscus_mbar[0]} to{" "}
                          {computed.res.recommended_meniscus_mbar[1]} mbar
                        </strong>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {computed.res.meniscus_window_source === "override" ? (
                          <span
                            className="text-[11px] px-1.5 py-0.5 rounded font-medium bg-[var(--sage-soft)] text-[var(--sage)]"
                            title={`${computed.res.meniscus_window_provenance.source} (${computed.res.meniscus_window_provenance.date})`}
                          >
                            {t.fluidicsPluginBadge}
                          </span>
                        ) : (
                          <span
                            className="text-[11px] px-1.5 py-0.5 rounded font-medium bg-[var(--warn-soft)] text-[var(--warn)]"
                            title={`${computed.res.meniscus_window_provenance.source} (${computed.res.meniscus_window_provenance.date})`}
                          >
                            {t.fluidicsHeuristicBadge}
                          </span>
                        )}
                      </div>
                      {computed.heuristicRef && (
                        <div className="text-[11px] text-[var(--muted)]">
                          {lang === "zh" ? "默认启发参考: " : "Heuristic ref: "}
                          {computed.heuristicRef[0]} to {computed.heuristicRef[1]} mbar
                        </div>
                      )}
                    </div>
                    <div className="p-3.5 space-y-1 col-span-2 sm:col-span-1">
                      <div className="iw-text-sm text-[var(--muted)]">
                        {lang === "zh" ? "声学单程渡越 T_a (L/c)" : "Acoustic transit T_a (L/c)"}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="iw-text-heading font-bold text-[var(--ink)]">
                          {computed.res.acoustic_period_ta_us !== undefined
                            ? `${computed.res.acoustic_period_ta_us.toFixed(2)} µs`
                            : "—"}
                        </span>
                        {onApplyTaUs && computed.res.acoustic_period_ta_us !== undefined && (
                          <button
                            className="iw-btn !py-0.5 !px-2"
                            onClick={() => {
                              onApplyTaUs(computed.res.acoustic_period_ta_us!);
                              setAppliedTa(true);
                              setTimeout(() => setAppliedTa(false), 1500);
                            }}
                          >
                            {appliedTa
                              ? lang === "zh"
                                ? "已同步"
                                : "Applied"
                              : lang === "zh"
                                ? "同步至 T_a"
                                : "Sync T_a"}
                          </button>
                        )}
                      </div>
                      {computed.res.weber_we !== undefined && computed.res.reynolds_re !== undefined && (
                        <div className="iw-text-sm text-[var(--muted)]">
                          We {computed.res.weber_we.toFixed(1)} · Re {computed.res.reynolds_re.toFixed(1)}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Z-Number Log-Scale Regime Strip */}
                <div className="iw-card p-4 space-y-3 shrink-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold iw-text-body text-[var(--ink)]">
                      {lang === "zh" ? "无量纲可喷射流区 (Z = 1/Oh)" : "Dimensionless jetting regime (Z = 1/Oh)"}
                    </span>
                    <span
                      className="px-2.5 py-0.5 rounded-full iw-text-sm font-semibold"
                      style={{
                        color: regimeMeta(computed.res.regime).color,
                        background: regimeMeta(computed.res.regime).bg
                      }}
                    >
                      {regimeMeta(computed.res.regime).label}
                    </span>
                  </div>

                  <div className="relative pt-3 pb-5">
                    <div className="h-3 rounded-full overflow-hidden flex border border-[var(--line)]">
                      <div style={{ width: `${zLogPos(1)}%`, background: "var(--danger-soft)" }} />
                      <div
                        style={{
                          width: `${zLogPos(2) - zLogPos(1)}%`,
                          background: "var(--warn-soft)"
                        }}
                      />
                      <div
                        style={{
                          width: `${zLogPos(10) - zLogPos(2)}%`,
                          background: "var(--sage-soft)"
                        }}
                      />
                      <div
                        style={{
                          width: `${zLogPos(14) - zLogPos(10)}%`,
                          background: "var(--warn-soft)"
                        }}
                      />
                      <div
                        style={{
                          width: `${100 - zLogPos(14)}%`,
                          background: "var(--danger-soft)"
                        }}
                      />
                    </div>
                    <div
                      className="absolute top-1.5 w-3.5 h-6 -ml-[7px] rounded-sm border-2 border-[var(--surface)] shadow"
                      style={{
                        left: `${zLogPos(computed.res.z_number)}%`,
                        background: "var(--accent)"
                      }}
                      title={`Z = ${computed.res.z_number.toFixed(2)}`}
                    />
                    <div className="relative mt-1.5 h-4 iw-text-sm text-[var(--muted)]">
                      {[1, 2, 10, 14].map((mark) => (
                        <span
                          key={mark}
                          className="absolute -translate-x-1/2"
                          style={{ left: `${zLogPos(mark)}%` }}
                        >
                          Z={mark}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Advisory & Warnings */}
                <div className="iw-card p-4 flex-1 min-h-0 overflow-y-auto space-y-2 iw-text-sm">
                  <h4 className="m-0 font-semibold iw-text-body text-[var(--ink)]">
                    {lang === "zh" ? "流体物理与波形建议" : "Fluidics & waveform advisories"}
                  </h4>
                  {computed.res.warnings.length === 0 ? (
                    <div className="text-[var(--sage)] font-medium">
                      {lang === "zh"
                        ? "当前墨水参数位于经典 Reis-Derby 稳定喷射窗口内（2 ≤ Z ≤ 10），拉普拉斯毛细余量充足。"
                        : "Fluid lies inside the classic Reis-Derby printable window (2 <= Z <= 10) with healthy capillary margin."}
                    </div>
                  ) : (
                    <ul className="m-0 pl-4 space-y-1.5 text-[var(--ink-secondary)]">
                      {computed.res.warnings.map((w, i) => (
                        <li key={i} className="text-[var(--warn)]">
                          <span className="text-[var(--ink)]">{w}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="m-0 pt-2 border-t border-[var(--line)] text-[var(--muted)]">
                    {lang === "zh"
                      ? "无量纲数（Oh = η/√(ρσD)，P_cap = 4σ/D，T_a = L/c_eff）基于教科书解析公式；默认负压范围 [-22%, -12%]·P_cap 为无文献依据的工程经验启发值，请通过插件包注入真机实测窗口。"
                      : "Dimensionless numbers (Oh = η/sqrt(ρσD), P_cap = 4σ/D, T_a = L/c_eff) are analytical textbook formulas; the default [-22%, -12%]·P_cap meniscus band is an uncited empirical heuristic — inject measured windows via plugin pack."}
                  </p>
                </div>
              </>
            )}
          </section>
        </div>
      ) : (
        /* First-Drop Latency Advisor Sub-View (Ravasio 2016 + Hoath 2018) */
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3">
          <section className="lg:col-span-5 iw-card p-4 flex flex-col gap-3.5 overflow-y-auto iw-text-sm">
            <div className="flex items-start justify-between gap-2">
              <h3 className="m-0 iw-text-heading font-bold text-[var(--ink)]">{t.latencyTitle}</h3>
              <span
                className="text-[11px] px-1.5 py-0.5 rounded font-medium shrink-0"
                style={{
                  color: latencyModel.provenance.level === "measured" ? "var(--sage)" : "var(--warn)",
                  background:
                    latencyModel.provenance.level === "measured"
                      ? "var(--sage-soft)"
                      : "var(--warn-soft)"
                }}
                title={`${latencyModel.provenance.source} (${latencyModel.provenance.date})`}
              >
                {latencyModel.provenance.level === "measured"
                  ? t.fluidicsPluginBadge
                  : t.provAssumption}
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[var(--muted)] font-medium">{t.latencyDriveAmp}</label>
                {doc && (
                  <button
                    className="iw-btn !py-0.5 !px-2"
                    onClick={() => setDriveAmpV(extractActiveDriveVoltage(doc))}
                  >
                    {t.latencySyncWave}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={8}
                  max={45}
                  step={0.5}
                  className="flex-1 accent-[var(--accent)]"
                  value={driveAmpV}
                  onChange={(e) => setDriveAmpV(Number(e.target.value))}
                />
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  className="iw-input w-20"
                  value={driveAmpV}
                  onChange={(e) => setDriveAmpV(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[var(--muted)] font-medium">
                  {t.latencyIdleTime} ({formatTimeUs(idleTimeMs * 1000)})
                </label>
                <div className="flex flex-wrap gap-1">
                  {[
                    { label: "0.1ms", ms: 0.1 },
                    { label: "1ms", ms: 1 },
                    { label: "50ms", ms: 50 },
                    { label: "1s", ms: 1000 },
                    { label: "10s", ms: 10000 }
                  ].map((chip) => (
                    <button
                      key={chip.label}
                      className={`iw-btn !py-0.5 !px-1.5 text-[11px] ${
                        Math.abs(idleTimeMs - chip.ms) < 1e-6
                          ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]"
                          : ""
                      }`}
                      onClick={() => setIdleTimeMs(chip.ms)}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="range"
                min={-2}
                max={4}
                step={0.05}
                className="w-full accent-[var(--accent)]"
                value={logIdleSliderVal}
                onChange={(e) => setIdleTimeMs(Number(Math.pow(10, Number(e.target.value)).toPrecision(3)))}
              />
              <div className="flex items-center gap-2">
                <span className="text-[var(--muted)]">ms:</span>
                <input
                  type="number"
                  step="0.1"
                  min="0.001"
                  className="iw-input flex-1"
                  value={idleTimeMs}
                  onChange={(e) => setIdleTimeMs(Math.max(0.001, Number(e.target.value)))}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="block text-[var(--muted)] font-medium">
                  {lang === "zh" ? "喷射高度 H (mm)" : "Standoff H (mm)"}
                </span>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  className="iw-input w-full"
                  value={standoffMm}
                  onChange={(e) => setStandoffMm(Math.max(0.05, Number(e.target.value)))}
                />
              </label>
              <label className="flex items-center gap-2 pt-5 cursor-pointer text-[var(--ink-secondary)]">
                <input
                  type="checkbox"
                  className="accent-[var(--accent)]"
                  checked={tickleActive}
                  onChange={(e) => setTickleActive(e.target.checked)}
                />
                <span>{lang === "zh" ? "启用非喷射微震 (Tickle)" : "Meniscus tickle active"}</span>
              </label>
            </div>

            <div className="pt-2 border-t border-[var(--line)] text-[11px] text-[var(--muted)] space-y-1">
              <div>
                {lang === "zh"
                  ? `耦合流体上下文：η=${viscosity} cP · σ=${surfaceTension} mN/m · D=${nozzleDia} µm`
                  : `Coupled fluidics: η=${viscosity} cP · σ=${surfaceTension} mN/m · D=${nozzleDia} µm`}
              </div>
              <div>{latencyModel.applicability.description}</div>
            </div>
          </section>

          <section className="lg:col-span-7 flex flex-col gap-3 min-h-0">
            {latencyComputed.ok ? (
              <>
                {/* Out-of-domain / Assumption Banner */}
                {(!latencyComputed.res.withinApplicabilityDomain ||
                  latencyComputed.res.provenance.level === "assumption") && (
                  <div
                    className="iw-card px-3.5 py-2 iw-text-sm flex flex-wrap items-center justify-between gap-2 shrink-0"
                    style={{
                      background: !latencyComputed.res.withinApplicabilityDomain
                        ? "var(--danger-soft)"
                        : "var(--warn-soft)",
                      color: !latencyComputed.res.withinApplicabilityDomain
                        ? "var(--danger)"
                        : "var(--warn)"
                    }}
                  >
                    <span className="font-semibold">
                      {!latencyComputed.res.withinApplicabilityDomain
                        ? t.latencyOutOfDomain
                        : lang === "zh"
                          ? "模型系数为工程假设占位值（1.5× 预测区间加宽）；请通过插件包注入高帧率标定参数。"
                          : "Using uncalibrated assumption placeholders (1.5× widened intervals); inject measured coefficients via plugin pack."}
                    </span>
                    <span
                      className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                      style={{
                        color: riskMeta(latencyComputed.res.riskTier).color,
                        background: "var(--surface)"
                      }}
                    >
                      {riskMeta(latencyComputed.res.riskTier).label}
                    </span>
                  </div>
                )}

                {/* 3-Column KPI Strip */}
                <div className="iw-card overflow-hidden shrink-0">
                  <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--line)]">
                    <div className="p-3.5 space-y-0.5">
                      <div className="iw-text-sm text-[var(--muted)]">
                        {lang === "zh" ? "首滴体积偏差区间 (ΔV%)" : "First-drop volume band (ΔV%)"}
                      </div>
                      <div className="iw-text-heading font-bold text-[var(--accent)]">
                        [{latencyComputed.res.volumeDeviationIntervalPct[0].toFixed(1)}%,{" "}
                        {latencyComputed.res.volumeDeviationIntervalPct[1].toFixed(1)}%]
                      </div>
                      <div className="iw-text-sm text-[var(--muted)]">
                        {lang === "zh" ? "均值偏置 " : "Mean "}
                        {latencyComputed.res.volumeBiasPct >= 0 ? "+" : ""}
                        {latencyComputed.res.volumeBiasPct.toFixed(1)}%
                      </div>
                    </div>

                    <div className="p-3.5 space-y-0.5">
                      <div className="iw-text-sm text-[var(--muted)]">
                        {lang === "zh" ? "速度偏差 / 到达时差" : "Velocity band / Arrival Δt"}
                      </div>
                      <div className="iw-text-heading font-bold text-[var(--ink)]">
                        [{latencyComputed.res.velocityDeviationIntervalPct[0].toFixed(1)}%,{" "}
                        {latencyComputed.res.velocityDeviationIntervalPct[1].toFixed(1)}%]
                      </div>
                      <div className="iw-text-sm text-[var(--muted)]">
                        Δt<sub>arr</sub> [{latencyComputed.res.arrivalTimeInterval_us[0].toFixed(1)},{" "}
                        {latencyComputed.res.arrivalTimeInterval_us[1].toFixed(1)}] µs
                      </div>
                    </div>

                    <div className="p-3.5 space-y-0.5">
                      <div className="iw-text-sm text-[var(--muted)]">
                        {lang === "zh" ? "毛细恢复 t_rec / 振荡 τ_osc" : "Refill t_rec / Decay τ_osc"}
                      </div>
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="iw-text-heading font-bold text-[var(--ink)]">
                          {formatTimeUs(latencyComputed.res.recoveryTime_us)}
                        </span>
                        <span
                          className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                          style={{
                            color: riskMeta(latencyComputed.res.riskTier).color,
                            background: riskMeta(latencyComputed.res.riskTier).bg
                          }}
                        >
                          {riskMeta(latencyComputed.res.riskTier).label}
                        </span>
                      </div>
                      <div className="iw-text-sm text-[var(--muted)]">
                        z<sub>0</sub>={latencyComputed.res.retractionDepth_um.toFixed(1)} µm · τ<sub>osc</sub>=
                        {latencyComputed.res.tauOsc_us.toFixed(1)} µs
                      </div>
                    </div>
                  </div>
                </div>

                {/* Compact SVG Recovery Curve */}
                <div className="iw-card p-3.5 flex flex-col min-h-[190px]">
                  <div className="flex justify-between items-baseline mb-1 shrink-0">
                    <h4 className="m-0 iw-text-body font-semibold text-[var(--ink)]">
                      {lang === "zh"
                        ? "弯月面恢复曲线与首滴体积预测区间 (10 µs – 50 ms)"
                        : "Meniscus recovery & first-drop volume prediction band (10 µs – 50 ms)"}
                    </h4>
                    <span className="iw-text-sm text-[var(--muted)]">
                      u = {latencyComputed.res.normalizedAmplitude.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex-1 min-h-0 flex items-center justify-center">
                    <svg viewBox="0 0 460 175" className="w-full h-full max-h-[175px]">
                      {(() => {
                        const curve = latencyComputed.curve;
                        const minLog = Math.log10(10);
                        const maxLog = Math.log10(50_000);
                        const maxAbs = Math.max(
                          5,
                          ...curve.map((c) => Math.max(Math.abs(c.volumeLowPct), Math.abs(c.volumeHighPct)))
                        ) * 1.15;
                        const px = (us: number) =>
                          48 + ((Math.log10(Math.max(10, Math.min(50_000, us))) - minLog) / (maxLog - minLog)) * 392;
                        const py = (pct: number) => 84 - (pct / maxAbs) * 66;

                        const upper = curve.map((c) => `${px(c.idleTime_us).toFixed(1)},${py(c.volumeHighPct).toFixed(1)}`);
                        const lower = [...curve]
                          .reverse()
                          .map((c) => `${px(c.idleTime_us).toFixed(1)},${py(c.volumeLowPct).toFixed(1)}`);
                        const bandPath = `M ${upper.join(" L ")} L ${lower.join(" L ")} Z`;
                        const meanPath = curve
                          .map(
                            (c, i) =>
                              `${i === 0 ? "M" : "L"} ${px(c.idleTime_us).toFixed(1)} ${py(c.volumeBiasPct).toFixed(1)}`
                          )
                          .join(" ");
                        const curUs = Math.max(10, Math.min(50_000, idleTimeMs * 1000));
                        const curX = px(curUs);
                        const recX = px(latencyComputed.res.recoveryTime_us);

                        return (
                          <>
                            <line x1="48" y1="18" x2="440" y2="18" stroke="var(--line)" strokeWidth="1" />
                            <line x1="48" y1="84" x2="440" y2="84" stroke="var(--line-strong)" strokeDasharray="4 3" />
                            <line x1="48" y1="150" x2="440" y2="150" stroke="var(--line)" strokeWidth="1" />
                            <path d={bandPath} fill="var(--accent)" fillOpacity="0.16" />
                            <path d={meanPath} fill="none" stroke="var(--accent)" strokeWidth="2" />
                            <line
                              x1={recX}
                              y1="18"
                              x2={recX}
                              y2="150"
                              stroke="var(--sage)"
                              strokeWidth="1.2"
                              strokeDasharray="3 3"
                            />
                            <text x={Math.min(432, recX + 4)} y="29" fontSize="10" fill="var(--sage)">
                              t_rec
                            </text>
                            <line
                              x1={curX}
                              y1="18"
                              x2={curX}
                              y2="150"
                              stroke="var(--outflow-accent)"
                              strokeWidth="1.6"
                            />
                            <text x="42" y="22" textAnchor="end" fontSize="10" fill="var(--muted)">
                              +{maxAbs.toFixed(0)}%
                            </text>
                            <text x="42" y="87" textAnchor="end" fontSize="10" fill="var(--muted)">
                              0%
                            </text>
                            <text x="42" y="153" textAnchor="end" fontSize="10" fill="var(--muted)">
                              -{maxAbs.toFixed(0)}%
                            </text>
                            {[10, 100, 1000, 10000, 50000].map((mark) => (
                              <text
                                key={mark}
                                x={px(mark)}
                                y="167"
                                textAnchor="middle"
                                fontSize="10"
                                fill="var(--muted)"
                              >
                                {mark >= 1000 ? `${mark / 1000}ms` : `${mark}µs`}
                              </text>
                            ))}
                          </>
                        );
                      })()}
                    </svg>
                  </div>
                </div>

                {/* Warnings & Advisories */}
                <div className="iw-card p-3.5 flex-1 min-h-0 overflow-y-auto space-y-1.5 iw-text-sm">
                  <h4 className="m-0 font-semibold iw-text-body text-[var(--ink)]">
                    {lang === "zh" ? "适用域诊断与风险提示" : "Applicability & recovery advisories"}
                  </h4>
                  {latencyComputed.res.warnings.length === 0 ? (
                    <div className="text-[var(--sage)] font-medium">
                      {lang === "zh"
                        ? "当前静息时间位于弯月面毛细-声学适用域内，残余振荡与回填偏差可控。"
                        : "Idle time lies inside the capillary-acoustic domain with well-damped meniscus oscillation."}
                    </div>
                  ) : (
                    <ul className="m-0 pl-4 space-y-1">
                      {latencyComputed.res.warnings.map((w, i) => (
                        <li key={i} className="text-[var(--warn)]">
                          <span className="text-[var(--ink)]">{w}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            ) : (
              <div className="iw-card p-4 iw-text-sm text-[var(--danger)]">{latencyComputed.error}</div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
