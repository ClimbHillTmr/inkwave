import { useMemo, useState } from "react";
import { computeFluidicsWindow, type FluidicsInput } from "@inkwave/core";
import { DICT, type Lang } from "../i18n/dict.js";

interface Props {
  lang: Lang;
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
    id: "low-visc-resist",
    labelEn: "Low-Viscosity UV Resist (2.4 cP, 28 mN/m)",
    labelZh: "低黏光刻/压印胶（2.4 cP, 28 mN/m）",
    input: {
      viscosity_cp: 2.4,
      surfaceTension_mn_m: 28.0,
      density_kg_m3: 1020,
      nozzleDiameter_um: 30,
      cavityLength_mm: 2.8,
      acousticSpeed_m_s: 1200,
      jetVelocity_m_s: 5.5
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

export function FluidicsPanel({ lang, onApplyTaUs }: Props) {
  const t = DICT[lang];
  const [viscosity, setViscosity] = useState(10.0);
  const [surfaceTension, setSurfaceTension] = useState(32.0);
  const [density, setDensity] = useState(1050);
  const [nozzleDia, setNozzleDia] = useState(25);
  const [cavityLen, setCavityLen] = useState(2.64);
  const [soundSpeed, setSoundSpeed] = useState(1200);
  const [jetVel, setJetVel] = useState(6.0);
  const [appliedTa, setAppliedTa] = useState(false);

  const computed = useMemo(() => {
    try {
      const res = computeFluidicsWindow({
        viscosity_cp: viscosity,
        surfaceTension_mn_m: surfaceTension,
        density_kg_m3: density,
        nozzleDiameter_um: nozzleDia,
        cavityLength_mm: cavityLen > 0 ? cavityLen : undefined,
        acousticSpeed_m_s: soundSpeed > 0 ? soundSpeed : undefined,
        jetVelocity_m_s: jetVel > 0 ? jetVel : undefined
      });
      return { ok: true as const, res };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }, [viscosity, surfaceTension, density, nozzleDia, cavityLen, soundSpeed, jetVel]);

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

  const zLogPos = (z: number) => {
    const minLog = Math.log10(0.4);
    const maxLog = Math.log10(30);
    const clamped = Math.max(0.4, Math.min(30, z));
    return ((Math.log10(clamped) - minLog) / (maxLog - minLog)) * 100;
  };

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 tabular-nums">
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
                <div className="p-3.5 space-y-0.5">
                  <div className="iw-text-sm text-[var(--muted)]">
                    {lang === "zh" ? "拉普拉斯毛细限 P_cap" : "Laplace P_cap (4σ/D)"}
                  </div>
                  <div className="iw-text-heading font-bold text-[var(--ink)]">
                    {computed.res.laplace_p_cap_mbar.toFixed(1)}{" "}
                    <span className="iw-text-sm font-normal text-[var(--muted)]">mbar</span>
                  </div>
                  <div className="iw-text-sm text-[var(--muted)]">
                    {lang === "zh" ? "建议负压 " : "Meniscus "}
                    {computed.res.recommended_meniscus_mbar[0]} to{" "}
                    {computed.res.recommended_meniscus_mbar[1]} mbar
                  </div>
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
                  ? "纯教科书无量纲分析（Oh = η/√(ρσD)，P_cap = 4σ/D，T_a = L/c_eff），用于波形设计初值估算与卫星滴风险预判。"
                  : "Analytical textbook dimensionless model (Oh = η/sqrt(ρσD), P_cap = 4σ/D, T_a = L/c_eff) for initial waveform sizing and satellite-risk screening."}
              </p>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
