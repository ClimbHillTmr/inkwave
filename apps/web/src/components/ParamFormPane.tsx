import { useMemo, useState } from "react";
import {
  DEFAULT_HEAD_PROFILES,
  DEFAULT_NCE_PARAMS,
  DEFAULT_SPICE_LADDER_PARAMS,
  PROVENANCE_LEVEL_META,
  encodeBitTrackString,
  evaluateCrosstalkSuperposition,
  parseBitTrack,
  resolveCrosstalkModelFromOverride,
  simulateNozzleJettingOneWay,
  type BogyTalkeParams,
  type CrosstalkNeighborActivity,
  type CrosstalkOverridePlugin,
  type HeadProfile,
  type HeadProfileParamKey,
  type InkWaveDocument,
  type InkWavePluginPack,
  type LemParams,
  type NceViscothermalParams,
  type ParameterProvenance,
  type PhaseLabel,
  type PhysicsEngineId,
  type ProvenanceLevel,
  type PwlSegment,
  type SharedWallAlignment,
  type SimulationResult,
  type SpiceLadderParams
} from "@inkwave/core";
import { DICT, type Lang } from "../i18n/dict.js";
import { parseAndValidatePluginPackText } from "../pluginLoader.js";

interface Props {
  doc: InkWaveDocument;
  onUpdateDoc: (next: InkWaveDocument) => void;
  profiles: HeadProfile[];
  onImportProfile: (profile: HeadProfile) => void;
  onImportPluginPack?: (pack: InkWavePluginPack) => void;
  grayscaleLevel?: string;
  onChangeGrayscaleLevel: (lvl: string) => void;
  crosstalkOverride?: CrosstalkOverridePlugin;
  sim?: SimulationResult;
  maxScanSpeed_mm_s?: number;
  lang: Lang;
}

type CrosstalkPresetMode = "none" | "single-phase" | "both-phase" | "adjacent";

function provenanceColor(level: ProvenanceLevel | "missing"): { color: string; bg: string } {
  switch (level) {
    case "official_spec":
    case "measured":
      return { color: "var(--sage)", bg: "var(--sage-soft)" };
    case "literature":
      return { color: "var(--accent)", bg: "var(--accent-soft)" };
    case "textbook":
      return { color: "var(--ink-secondary)", bg: "var(--surface-subtle)" };
    case "assumption":
      return { color: "var(--warn)", bg: "var(--warn-soft)" };
    default:
      return { color: "var(--danger)", bg: "var(--danger-soft)" };
  }
}

function provenanceShortLabel(level: ProvenanceLevel | "missing", lang: Lang): string {
  const t = DICT[lang];
  if (level === "missing") return lang === "zh" ? "缺来源" : "Unset";
  switch (level) {
    case "official_spec":
      return t.provOfficial;
    case "literature":
      return t.provLiterature;
    case "measured":
      return t.provMeasured;
    case "textbook":
      return t.provTextbook;
    case "assumption":
      return t.provAssumption;
  }
}

function ProvenanceBadge({
  prov,
  modified,
  lang
}: {
  prov?: ParameterProvenance;
  modified?: boolean;
  lang: Lang;
}) {
  const t = DICT[lang];
  const level: ProvenanceLevel | "missing" = prov?.level ?? "missing";
  const palette = provenanceColor(level);
  const meta = prov ? PROVENANCE_LEVEL_META[prov.level] : undefined;
  const label = provenanceShortLabel(level, lang);
  const tooltipParts = [
    meta ? (lang === "zh" ? meta.labelZh : meta.labelEn) : label,
    prov?.source,
    prov?.date ? `(${prov.date})` : undefined,
    prov?.notes,
    modified ? t.provModified : undefined
  ].filter(Boolean);

  return (
    <span className="inline-flex items-center gap-1">
      <span
        className="text-[10px] leading-tight px-1.5 py-0.5 rounded font-medium border border-transparent"
        style={{ color: palette.color, background: palette.bg }}
        title={tooltipParts.join(" · ")}
      >
        {label}
      </span>
      {modified && (
        <span
          className="text-[10px] leading-tight px-1 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
          title={t.provModified}
        >
          {lang === "zh" ? "改" : "mod"}
        </span>
      )}
    </span>
  );
}

function detectCrosstalkPreset(
  neighbors: CrosstalkNeighborActivity[] | undefined,
  phaseCount: number
): CrosstalkPresetMode {
  if (!neighbors || neighbors.length === 0) return "none";
  const active = neighbors.filter((n) => n.activity > 0);
  const hasNegP = active.some((n) => n.deltaNozzle === -phaseCount && (n.deltaCycle ?? 0) === 0);
  const hasPosP = active.some((n) => n.deltaNozzle === phaseCount && (n.deltaCycle ?? 0) === 0);
  if (hasNegP && hasPosP) return "both-phase";
  if (hasNegP || hasPosP) return "single-phase";
  const hasAdj = active.some((n) => Math.abs(n.deltaNozzle) === 1 && (n.deltaCycle ?? 0) === 0);
  if (hasAdj) return "adjacent";
  return "none";
}

function buildCrosstalkNeighbors(
  mode: CrosstalkPresetMode,
  phaseCount: number
): CrosstalkNeighborActivity[] {
  if (mode === "single-phase") {
    return [{ deltaNozzle: phaseCount, deltaCycle: 0, activity: 1 }];
  }
  if (mode === "both-phase") {
    return [
      { deltaNozzle: -phaseCount, deltaCycle: 0, activity: 1 },
      { deltaNozzle: phaseCount, deltaCycle: 0, activity: 1 }
    ];
  }
  if (mode === "adjacent") {
    return [
      { deltaNozzle: -1, deltaCycle: 0, activity: 1 },
      { deltaNozzle: 1, deltaCycle: 0, activity: 1 }
    ];
  }
  return [];
}

const PHASES: PhaseLabel[] = [
  "idle",
  "draw",
  "dwell",
  "release",
  "eject",
  "reinforce",
  "crosscut",
  "cancel"
];

export function ParamFormPane({
  doc,
  onUpdateDoc,
  profiles,
  onImportProfile,
  onImportPluginPack,
  grayscaleLevel,
  onChangeGrayscaleLevel,
  crosstalkOverride,
  sim,
  maxScanSpeed_mm_s,
  lang
}: Props) {
  const t = DICT[lang];
  const [importFeedback, setImportFeedback] = useState<{ kind: "error" | "ok"; msg: string } | null>(
    null
  );
  const activeEngine: PhysicsEngineId = doc.physics?.engine ?? "bogy-talke-1d";
  const selectedProfile =
    profiles.find((p) => p.id === doc.headProfileId) ?? DEFAULT_HEAD_PROFILES[0];

  const resolveParamProv = (key: HeadProfileParamKey): ParameterProvenance | undefined =>
    selectedProfile.provenance?.[key] ?? selectedProfile.provenanceDefault;

  const profileProvSummary = useMemo(() => {
    const entries = Object.entries(selectedProfile.provenance ?? {}).filter(
      (kv): kv is [string, ParameterProvenance] => kv[1] !== undefined
    );
    let assumption = 0;
    let textbook = 0;
    let verified = 0;
    for (const [, p] of entries) {
      if (p.level === "assumption") assumption++;
      else if (p.level === "textbook") textbook++;
      else verified++;
    }
    const dominantLevel: ProvenanceLevel | "missing" =
      entries.length === 0
        ? selectedProfile.provenanceDefault?.level ?? "missing"
        : assumption > 0
          ? "assumption"
          : textbook > 0
            ? "textbook"
            : entries[0][1].level;
    return { entries, assumption, textbook, verified, dominantLevel };
  }, [selectedProfile]);

  const btParams: BogyTalkeParams = {
    t_a_us: doc.physics?.bogyTalke?.t_a_us ?? selectedProfile.defaultPhysics.bogyTalke?.t_a_us ?? 2.2,
    r_ref: doc.physics?.bogyTalke?.r_ref ?? selectedProfile.defaultPhysics.bogyTalke?.r_ref ?? 0.72,
    p_cap_v:
      doc.physics?.bogyTalke?.p_cap_v ?? selectedProfile.defaultPhysics.bogyTalke?.p_cap_v ?? 15,
    tau_n_us:
      doc.physics?.bogyTalke?.tau_n_us ?? selectedProfile.defaultPhysics.bogyTalke?.tau_n_us ?? 0.45,
    tau_r_us:
      doc.physics?.bogyTalke?.tau_r_us ?? selectedProfile.defaultPhysics.bogyTalke?.tau_r_us ?? 0.12,
    volume_scale_pl_per_v_us:
      doc.physics?.bogyTalke?.volume_scale_pl_per_v_us ??
      selectedProfile.defaultPhysics.bogyTalke?.volume_scale_pl_per_v_us ??
      0.18
  };

  const lemParams: LemParams = {
    f_res_khz:
      doc.physics?.lem?.f_res_khz ?? selectedProfile.defaultPhysics.lem?.f_res_khz ?? 180,
    zeta: doc.physics?.lem?.zeta ?? selectedProfile.defaultPhysics.lem?.zeta ?? 0.18,
    gain: doc.physics?.lem?.gain ?? selectedProfile.defaultPhysics.lem?.gain ?? 1.6,
    p_cap_v: doc.physics?.lem?.p_cap_v ?? selectedProfile.defaultPhysics.lem?.p_cap_v ?? 15,
    tau_n_us: doc.physics?.lem?.tau_n_us ?? selectedProfile.defaultPhysics.lem?.tau_n_us ?? 0.45,
    volume_scale_pl_per_v_us:
      doc.physics?.lem?.volume_scale_pl_per_v_us ??
      selectedProfile.defaultPhysics.lem?.volume_scale_pl_per_v_us ??
      0.18
  };

  const isBtMod = (k: keyof BogyTalkeParams) => {
    const defVal = selectedProfile.defaultPhysics.bogyTalke?.[k];
    const curVal = btParams[k];
    return typeof defVal === "number" && typeof curVal === "number" && Math.abs(defVal - curVal) > 1e-6;
  };

  const isLemMod = (k: keyof LemParams) => {
    const defVal = selectedProfile.defaultPhysics.lem?.[k];
    const curVal = lemParams[k];
    return typeof defVal === "number" && typeof curVal === "number" && Math.abs(defVal - curVal) > 1e-6;
  };

  const phaseCount = Math.max(
    1,
    doc.mode === "shared-wall"
      ? doc.sharedWall?.phaseCount ?? selectedProfile.phaseCount
      : selectedProfile.phaseCount
  );
  const crosstalkMode = detectCrosstalkPreset(doc.crosstalk?.neighbors, phaseCount);
  const crosstalkModel = useMemo(
    () => resolveCrosstalkModelFromOverride(crosstalkOverride, phaseCount),
    [crosstalkOverride, phaseCount]
  );
  const crosstalkEval = useMemo(() => {
    const neighbors = doc.crosstalk?.neighbors ?? [];
    if (neighbors.length === 0) return null;
    const baseVel = sim && sim.drop_vel_m_s > 0 ? sim.drop_vel_m_s : 6.0;
    const baseVol =
      sim && sim.drop_vol_pl > 0 ? sim.drop_vol_pl : selectedProfile.nominalDropClass_pl ?? 6.0;
    return evaluateCrosstalkSuperposition({
      baselineVelocity_m_s: baseVel,
      baselineVolume_pl: baseVol,
      neighbors,
      standoff_mm: doc.crosstalk?.standoff_mm ?? 1.0,
      scanSpeed_mm_s: doc.crosstalk?.scanSpeed_mm_s ?? maxScanSpeed_mm_s ?? 500,
      model: crosstalkModel,
      phaseCount
    });
  }, [doc.crosstalk, sim, selectedProfile.nominalDropClass_pl, maxScanSpeed_mm_s, crosstalkModel, phaseCount]);

  const setCrosstalkPreset = (mode: CrosstalkPresetMode) => {
    const next = structuredClone(doc);
    if (mode === "none") {
      delete next.crosstalk;
    } else {
      next.crosstalk = {
        ...next.crosstalk,
        neighbors: buildCrosstalkNeighbors(mode, phaseCount)
      };
    }
    onUpdateDoc(next);
  };

  const updateBt = (patch: Partial<BogyTalkeParams>) => {
    onUpdateDoc({
      ...doc,
      physics: {
        ...doc.physics,
        engine: "bogy-talke-1d",
        bogyTalke: { ...btParams, ...patch }
      }
    });
  };

  const updateLem = (patch: Partial<LemParams>) => {
    onUpdateDoc({
      ...doc,
      physics: {
        ...doc.physics,
        engine: "lem-helmholtz",
        lem: { ...lemParams, ...patch }
      }
    });
  };

  const nceParams: NceViscothermalParams = {
    ...DEFAULT_NCE_PARAMS,
    ...doc.physics?.nceViscothermal
  };

  const spiceParams: SpiceLadderParams = {
    ...DEFAULT_SPICE_LADDER_PARAMS,
    ...doc.physics?.spiceLadder
  };

  const updateNce = (patch: Partial<NceViscothermalParams>) => {
    onUpdateDoc({
      ...doc,
      physics: {
        ...doc.physics,
        engine: "nce-viscothermal-1d",
        nceViscothermal: { ...nceParams, ...patch }
      }
    });
  };

  const updateSpice = (patch: Partial<SpiceLadderParams>) => {
    onUpdateDoc({
      ...doc,
      physics: {
        ...doc.physics,
        engine: "spice-ladder",
        spiceLadder: { ...spiceParams, ...patch }
      }
    });
  };

  const updateSegment = (idx: number, patch: Partial<PwlSegment>) => {
    if (!doc.pwl) return;
    const next = structuredClone(doc);
    next.pwl!.segments[idx] = { ...next.pwl!.segments[idx], ...patch };
    onUpdateDoc(next);
  };

  const addSegment = () => {
    if (!doc.pwl) return;
    const next = structuredClone(doc);
    next.pwl!.segments.push({ kind: "hold", dur_us: 0.5, to_v: 0, phase: "idle" });
    onUpdateDoc(next);
  };

  const deleteSegment = (idx: number) => {
    if (!doc.pwl || doc.pwl.segments.length <= 1) return;
    const next = structuredClone(doc);
    next.pwl!.segments.splice(idx, 1);
    onUpdateDoc(next);
  };

  const toggleBit = (track: "activeOn" | "inactive" | "activeOff", idx: number) => {
    if (!doc.sharedWall) return;
    const next = structuredClone(doc);
    const bits = parseBitTrack(next.sharedWall!.tracks[track]);
    bits[idx] = bits[idx] ? 0 : 1;
    next.sharedWall!.tracks[track] = encodeBitTrackString(bits);
    onUpdateDoc(next);
  };

  const handleProfileUpload = async (file: File) => {
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt) as Partial<HeadProfile>;
      if (
        !parsed ||
        typeof parsed !== "object" ||
        typeof parsed.id !== "string" ||
        !parsed.id.trim() ||
        typeof parsed.name !== "string" ||
        typeof parsed.vMax_v !== "number" ||
        typeof parsed.vMin_v !== "number"
      ) {
        setImportFeedback({
          kind: "error",
          msg:
            lang === "zh"
              ? "无效的喷头档案 JSON：缺少 id / name / vMin_v / vMax_v 字段。"
              : "Invalid HeadProfile JSON: requires id, name, vMin_v, and vMax_v."
        });
        return;
      }
      // Do NOT inherit built-in provenance metadata onto imported custom profiles that omitted it
      const {
        provenance: _omitProv,
        provenanceDefault: _omitProvDefault,
        ...cleanBase
      } = DEFAULT_HEAD_PROFILES[0];
      const complete: HeadProfile = {
        ...cleanBase,
        ...parsed,
        defaultPhysics: parsed.defaultPhysics ?? DEFAULT_HEAD_PROFILES[0].defaultPhysics
      };
      onImportProfile(complete);
      onUpdateDoc({ ...doc, headProfileId: complete.id });
      setImportFeedback({
        kind: "ok",
        msg:
          lang === "zh"
            ? `已导入喷头档案：${complete.name}`
            : `Imported profile: ${complete.name}`
      });
    } catch (err) {
      setImportFeedback({
        kind: "error",
        msg: err instanceof Error ? err.message : "Failed to parse profile JSON"
      });
    }
  };

  const handlePluginPackUpload = async (file: File) => {
    if (!onImportPluginPack) return;
    try {
      const txt = await file.text();
      const check = parseAndValidatePluginPackText(txt);
      if (!check.ok || !check.pack) {
        setImportFeedback({
          kind: "error",
          msg: check.errors.join("; ")
        });
        return;
      }
      onImportPluginPack(check.pack);
      setImportFeedback({
        kind: "ok",
        msg:
          lang === "zh"
            ? `已加载插件包：${check.pack.name}`
            : `Loaded plugin pack: ${check.pack.name}`
      });
    } catch (err) {
      setImportFeedback({
        kind: "error",
        msg: err instanceof Error ? err.message : "Failed to load plugin pack"
      });
    }
  };

  const jettingPreview = useMemo(() => {
    if (!sim) return null;
    const synthCompiled = {
      name: doc.name,
      mode: doc.mode,
      duration_us: 0,
      dt_us: sim.t_us.length > 1 ? sim.t_us[1] - sim.t_us[0] : 0.02,
      t_us: sim.t_us,
      v: new Float64Array(sim.t_us.length),
      breakpoints: [],
      segments: [],
      triggers: [],
      vMin: 0,
      vMax: 0,
      peakSlew_v_per_us: 0,
      sumDeltaV2: 0,
      returnToBaselineError_v: 0,
      baseline_v: 0
    };
    return simulateNozzleJettingOneWay(synthCompiled, sim, {
      ...(selectedProfile.nozzleDiameter_um !== undefined
        ? { nozzleDiameter_um: selectedProfile.nozzleDiameter_um }
        : {})
    });
  }, [sim, doc.name, doc.mode, selectedProfile.nozzleDiameter_um]);

  return (
    <div className="divide-y divide-[var(--line)] iw-text-sm h-full overflow-y-auto">
      {/* Section 1: Profile & Physics Engine */}
      <div className="p-3.5 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-[var(--muted)] mb-1">{t.headProfile}</label>
            <select
              className="iw-input w-full"
              value={doc.headProfileId ?? DEFAULT_HEAD_PROFILES[0].id}
              onChange={(e) => onUpdateDoc({ ...doc, headProfileId: e.target.value })}
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {lang === "zh" && p.nameZh ? p.nameZh : p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium text-[var(--muted)] mb-1">{t.physicsEngine}</label>
            <select
              className="iw-input w-full"
              value={activeEngine}
              onChange={(e) => {
                const eng = e.target.value as PhysicsEngineId;
                onUpdateDoc({
                  ...doc,
                  physics: { ...doc.physics, engine: eng }
                });
              }}
            >
              <option value="bogy-talke-1d">Bogy-Talke 1D acoustic</option>
              <option value="lem-helmholtz">Helmholtz LEM (RLC RK4)</option>
              <option value="nce-viscothermal-1d">Beltman/Wijshoff NCE 1D (viscothermal)</option>
              <option value="spice-ladder">Symmetric Chamber/2 SPICE ladder</option>
            </select>
          </div>
        </div>

        {/* Profile Provenance Summary Pill + Expandable Details */}
        <details className="rounded border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-1.5">
          <summary className="cursor-pointer flex flex-wrap items-center justify-between gap-2 select-none">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ink-secondary)]">
              <span>{lang === "zh" ? "参数来源" : "Provenance"}</span>
              <ProvenanceBadge
                prov={
                  profileProvSummary.dominantLevel !== "missing"
                    ? {
                        level: profileProvSummary.dominantLevel,
                        source: selectedProfile.name,
                        date: profileProvSummary.entries[0]?.[1].date ?? ""
                      }
                    : undefined
                }
                lang={lang}
              />
            </span>
            <span className="text-[11px] text-[var(--muted)] tabular-nums">
              {profileProvSummary.entries.length === 0
                ? lang === "zh"
                  ? "未标注来源元数据"
                  : "No provenance metadata"
                : lang === "zh"
                  ? `已核验 ${profileProvSummary.verified} · 教科书 ${profileProvSummary.textbook} · 假设 ${profileProvSummary.assumption}`
                  : `Verified ${profileProvSummary.verified} · Textbook ${profileProvSummary.textbook} · Assumption ${profileProvSummary.assumption}`}
            </span>
          </summary>
          {profileProvSummary.entries.length > 0 && (
            <div className="mt-2 pt-2 border-t border-[var(--line)] max-h-[120px] overflow-y-auto space-y-1 text-[11px]">
              {profileProvSummary.entries.map(([key, p]) => (
                <div key={key} className="flex items-start justify-between gap-2">
                  <span className="font-mono-code text-[var(--ink-secondary)] shrink-0">
                    {key.replace(/^defaultPhysics\./, "")}
                  </span>
                  <span className="text-[var(--muted)] truncate flex-1" title={`${p.source} (${p.date})${p.notes ? ` · ${p.notes}` : ""}`}>
                    {p.source} · {p.date}
                  </span>
                  <ProvenanceBadge prov={p} lang={lang} />
                </div>
              ))}
            </div>
          )}
        </details>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            className="iw-btn"
            onClick={() =>
              onUpdateDoc({
                ...doc,
                physics: structuredClone(selectedProfile.defaultPhysics)
              })
            }
          >
            {t.applyProfilePhysics}
          </button>

          <label className="iw-btn cursor-pointer">
            {t.importProfile}
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleProfileUpload(f);
                e.target.value = "";
              }}
            />
          </label>

          {onImportPluginPack && (
            <label className="iw-btn cursor-pointer">
              {t.importPluginPack}
              <input
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handlePluginPackUpload(f);
                  e.target.value = "";
                }}
              />
            </label>
          )}
        </div>

        {importFeedback && (
          <div
            className="iw-text-sm font-medium"
            style={{
              color: importFeedback.kind === "error" ? "var(--danger)" : "var(--sage)"
            }}
          >
            {importFeedback.msg}
          </div>
        )}

        {doc.grayscale && doc.grayscale.levels.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="text-[var(--muted)] font-medium">{t.grayscaleLevel}</span>
            <div className="iw-segmented">
              {doc.grayscale.levels.map((lvl) => {
                const active = (grayscaleLevel ?? doc.grayscale?.selectedLevel) === lvl.level;
                return (
                  <button
                    key={lvl.level}
                    className="iw-seg-btn tabular-nums !py-0.5 !px-2"
                    data-active={active}
                    onClick={() => onChangeGrayscaleLevel(lvl.level)}
                  >
                    {lvl.level}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Section 2A: PWL Segments Table */}
      {doc.mode === "pwl" && doc.pwl && (
        <div className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--ink)]">
              {lang === "zh" ? "PWL 连续分段表" : "PWL segments"}
            </span>
            <button className="iw-btn" onClick={addSegment}>
              {t.addSegment}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse tabular-nums">
              <thead className="border-b border-[var(--line)] text-[var(--muted)]">
                <tr>
                  <th className="py-1.5 pr-2 font-medium">#</th>
                  <th className="py-1.5 px-1 font-medium">{lang === "zh" ? "类型" : "Kind"}</th>
                  <th className="py-1.5 px-1 font-medium">{lang === "zh" ? "时长 (µs)" : "Duration (µs)"}</th>
                  <th className="py-1.5 px-1 font-medium">{lang === "zh" ? "目标 (V)" : "Target (V)"}</th>
                  <th className="py-1.5 px-1 font-medium">{lang === "zh" ? "相位" : "Phase"}</th>
                  <th className="py-1.5 pl-1"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {doc.pwl.segments.map((seg, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 pr-2 text-[var(--muted)]">{idx}</td>
                    <td className="py-1 px-1">
                      <select
                        className="iw-input !py-1 !px-1.5"
                        value={seg.kind}
                        onChange={(e) =>
                          updateSegment(idx, { kind: e.target.value as PwlSegment["kind"] })
                        }
                      >
                        <option value="ramp">ramp</option>
                        <option value="hold">hold</option>
                        <option value="step">step</option>
                      </select>
                    </td>
                    <td className="py-1 px-1">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        className="iw-input w-16 !py-1 !px-1.5 tabular-nums"
                        value={seg.dur_us ?? 0.5}
                        onChange={(e) =>
                          updateSegment(idx, {
                            dur_us: Math.max(0, Number(e.target.value)),
                            slew_v_per_us: undefined
                          })
                        }
                      />
                    </td>
                    <td className="py-1 px-1">
                      <input
                        type="number"
                        step="0.5"
                        className="iw-input w-16 !py-1 !px-1.5 tabular-nums"
                        value={seg.to_v}
                        onChange={(e) => updateSegment(idx, { to_v: Number(e.target.value) })}
                      />
                    </td>
                    <td className="py-1 px-1">
                      <select
                        className="iw-input !py-1 !px-1.5"
                        value={seg.phase ?? "idle"}
                        onChange={(e) =>
                          updateSegment(idx, { phase: e.target.value as PhaseLabel })
                        }
                      >
                        {PHASES.map((ph) => (
                          <option key={ph} value={ph}>
                            {ph}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1 pl-1 text-right">
                      <button
                        className="text-[var(--muted)] hover:text-[var(--danger)] px-1.5 py-0.5"
                        onClick={() => deleteSegment(idx)}
                        title="Delete segment"
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Section 2B: Shared-Wall Sliders, LHJ/RJH Alignment & Bit Matrix */}
      {doc.mode === "shared-wall" && doc.sharedWall && (
        <div className="p-3.5 space-y-3">
          <div className="grid grid-cols-2 gap-3 tabular-nums">
            <label className="space-y-1">
              <div className="flex justify-between font-medium text-[var(--muted)]">
                <span>{t.sclkPeriod}</span>
                <span className="text-[var(--ink)] font-semibold">{doc.sharedWall.sclk_ns} ns</span>
              </div>
              <input
                type="range"
                min={120}
                max={340}
                step={5}
                className="w-full accent-[var(--accent)]"
                value={doc.sharedWall.sclk_ns}
                onChange={(e) =>
                  onUpdateDoc({
                    ...doc,
                    sharedWall: { ...doc.sharedWall!, sclk_ns: Number(e.target.value) }
                  })
                }
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between font-medium text-[var(--muted)]">
                <span>{t.driveVoltage}</span>
                <span className="text-[var(--ink)] font-semibold">
                  {doc.sharedWall.drive_v.toFixed(2)} V
                </span>
              </div>
              <input
                type="range"
                min={8}
                max={32}
                step={0.25}
                className="w-full accent-[var(--accent)]"
                value={doc.sharedWall.drive_v}
                onChange={(e) =>
                  onUpdateDoc({
                    ...doc,
                    sharedWall: { ...doc.sharedWall!, drive_v: Number(e.target.value) }
                  })
                }
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-[var(--muted)]">{t.alignmentLabel}</span>
            <div className="iw-segmented">
              {(
                [
                  { id: "right-aligned", label: t.alignmentRjh },
                  { id: "left-aligned", label: t.alignmentLhj }
                ] as Array<{ id: SharedWallAlignment; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  className="iw-seg-btn !py-0.5 !px-2"
                  data-active={(doc.sharedWall!.alignment ?? "right-aligned") === opt.id}
                  onClick={() =>
                    onUpdateDoc({
                      ...doc,
                      sharedWall: { ...doc.sharedWall!, alignment: opt.id }
                    })
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto space-y-1.5">
            <div className="font-medium text-[var(--muted)]">
              {lang === "zh"
                ? "共享壁三轨开关矩阵（点击单元格切换 0 / 1）"
                : "Shared-wall 3-track bit matrix (click cells to toggle 0 or 1)"}
            </div>
            {(["activeOn", "inactive", "activeOff"] as const).map((trKey) => {
              const bits = parseBitTrack(doc.sharedWall!.tracks[trKey]);
              const label =
                trKey === "activeOn" ? "b1 on" : trKey === "inactive" ? "b2 inact" : "b0 off";
              return (
                <div key={trKey} className="flex items-center gap-1.5">
                  <span className="w-16 shrink-0 text-[var(--muted)] font-medium">
                    {label}
                  </span>
                  <div className="flex gap-0.5">
                    {bits.map((b, i) => (
                      <button
                        key={i}
                        onClick={() => toggleBit(trKey, i)}
                        title={`Sample ${i}: ${b}`}
                        className={`w-5 h-6 rounded-sm font-mono-code iw-text-sm border ${
                          b
                            ? "bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]"
                            : "bg-[var(--surface-subtle)] text-[var(--muted)] border-[var(--line)]"
                        }`}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Section 3: Full 6-Parameter Physics Controls + Per-Parameter Provenance */}
      <div className="p-3.5 space-y-2.5 tabular-nums">
        <div className="font-semibold text-[var(--ink)]">
          {activeEngine === "bogy-talke-1d"
            ? lang === "zh"
              ? "Bogy-Talke 一维声学参数（全部 6 项）"
              : "Bogy-Talke 1D acoustic parameters (all 6)"
            : activeEngine === "lem-helmholtz"
              ? lang === "zh"
                ? "Helmholtz 集总模型参数（全部 6 项）"
                : "Helmholtz LEM parameters (all 6)"
              : activeEngine === "nce-viscothermal-1d"
                ? lang === "zh"
                  ? "5 段粘热 NCE 声学参数"
                  : "5-segment viscothermal NCE parameters"
                : lang === "zh"
                  ? "对称 Chamber/2 SPICE 梯形网络参数"
                  : "Symmetric Chamber/2 SPICE ladder parameters"}
        </div>
        {activeEngine === "nce-viscothermal-1d" ? (
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span>η (cP)</span>
                <span className="text-[var(--ink)] font-semibold">{nceParams.viscosity_cp.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={1}
                max={30}
                step={0.5}
                className="w-full accent-[var(--accent)]"
                value={nceParams.viscosity_cp}
                onChange={(e) => updateNce({ viscosity_cp: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span>c<sub>0</sub> (m/s)</span>
                <span className="text-[var(--ink)] font-semibold">{nceParams.c0_m_s.toFixed(0)}</span>
              </div>
              <input
                type="range"
                min={800}
                max={1600}
                step={20}
                className="w-full accent-[var(--accent)]"
                value={nceParams.c0_m_s}
                onChange={(e) => updateNce({ c0_m_s: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span>P<sub>cap</sub> (V-eq)</span>
                <span className="text-[var(--ink)] font-semibold">{nceParams.p_cap_v.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={5}
                max={32}
                step={0.5}
                className="w-full accent-[var(--accent)]"
                value={nceParams.p_cap_v}
                onChange={(e) => updateNce({ p_cap_v: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span>τ<sub>n</sub> (µs)</span>
                <span className="text-[var(--ink)] font-semibold">{nceParams.tau_n_us.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.5}
                step={0.02}
                className="w-full accent-[var(--accent)]"
                value={nceParams.tau_n_us}
                onChange={(e) => updateNce({ tau_n_us: Number(e.target.value) })}
              />
            </label>
          </div>
        ) : activeEngine === "spice-ladder" ? (
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span>g<sub>pzt</sub> (Pa/V)</span>
                <span className="text-[var(--ink)] font-semibold">{spiceParams.piezo_gain_pa_per_v.toFixed(0)}</span>
              </div>
              <input
                type="range"
                min={200}
                max={3500}
                step={50}
                className="w-full accent-[var(--accent)]"
                value={spiceParams.piezo_gain_pa_per_v}
                onChange={(e) => updateSpice({ piezo_gain_pa_per_v: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span>P<sub>cap</sub> (Pa)</span>
                <span className="text-[var(--ink)] font-semibold">{spiceParams.p_cap_pa.toFixed(0)}</span>
              </div>
              <input
                type="range"
                min={1500}
                max={10000}
                step={100}
                className="w-full accent-[var(--accent)]"
                value={spiceParams.p_cap_pa}
                onChange={(e) => updateSpice({ p_cap_pa: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span>C<sub>m</sub> (1e-20)</span>
                <span className="text-[var(--ink)] font-semibold">{(spiceParams.c_m * 1e20).toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={5.0}
                step={0.1}
                className="w-full accent-[var(--accent)]"
                value={spiceParams.c_m * 1e20}
                onChange={(e) => updateSpice({ c_m: Number(e.target.value) * 1e-20 })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span>R<sub>n</sub> (1e12)</span>
                <span className="text-[var(--ink)] font-semibold">{(spiceParams.r_n * 1e-12).toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.4}
                max={6.0}
                step={0.1}
                className="w-full accent-[var(--accent)]"
                value={spiceParams.r_n * 1e-12}
                onChange={(e) => updateSpice({ r_n: Number(e.target.value) * 1e12 })}
              />
            </label>
          </div>
        ) : activeEngine === "bogy-talke-1d" ? (
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>T<sub>a</sub> (µs)</span>
                  <ProvenanceBadge
                    prov={resolveParamProv("defaultPhysics.bogyTalke.t_a_us")}
                    modified={isBtMod("t_a_us")}
                    lang={lang}
                  />
                </span>
                <span className="text-[var(--ink)] font-semibold">{btParams.t_a_us.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.8}
                max={6.0}
                step={0.05}
                className="w-full accent-[var(--accent)]"
                value={btParams.t_a_us}
                onChange={(e) => updateBt({ t_a_us: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>r<sub>ref</sub></span>
                  <ProvenanceBadge
                    prov={resolveParamProv("defaultPhysics.bogyTalke.r_ref")}
                    modified={isBtMod("r_ref")}
                    lang={lang}
                  />
                </span>
                <span className="text-[var(--ink)] font-semibold">{btParams.r_ref.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={0.95}
                step={0.01}
                className="w-full accent-[var(--accent)]"
                value={btParams.r_ref}
                onChange={(e) => updateBt({ r_ref: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>P<sub>cap</sub> (V-eq)</span>
                  <ProvenanceBadge
                    prov={resolveParamProv("defaultPhysics.bogyTalke.p_cap_v")}
                    modified={isBtMod("p_cap_v")}
                    lang={lang}
                  />
                </span>
                <span className="text-[var(--ink)] font-semibold">{btParams.p_cap_v.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={5}
                max={32}
                step={0.5}
                className="w-full accent-[var(--accent)]"
                value={btParams.p_cap_v}
                onChange={(e) => updateBt({ p_cap_v: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>τ<sub>n</sub> (µs)</span>
                  <ProvenanceBadge
                    prov={resolveParamProv("defaultPhysics.bogyTalke.tau_n_us")}
                    modified={isBtMod("tau_n_us")}
                    lang={lang}
                  />
                </span>
                <span className="text-[var(--ink)] font-semibold">{btParams.tau_n_us.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.5}
                step={0.02}
                className="w-full accent-[var(--accent)]"
                value={btParams.tau_n_us}
                onChange={(e) => updateBt({ tau_n_us: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>τ<sub>r</sub> (µs)</span>
                  <ProvenanceBadge
                    prov={resolveParamProv("defaultPhysics.bogyTalke.tau_r_us")}
                    modified={isBtMod("tau_r_us")}
                    lang={lang}
                  />
                </span>
                <span className="text-[var(--ink)] font-semibold">{btParams.tau_r_us.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.02}
                max={0.6}
                step={0.01}
                className="w-full accent-[var(--accent)]"
                value={btParams.tau_r_us}
                onChange={(e) => updateBt({ tau_r_us: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>k<sub>vol</sub></span>
                  <ProvenanceBadge
                    prov={resolveParamProv("defaultPhysics.bogyTalke.volume_scale_pl_per_v_us")}
                    modified={isBtMod("volume_scale_pl_per_v_us")}
                    lang={lang}
                  />
                </span>
                <span className="text-[var(--ink)] font-semibold">
                  {(btParams.volume_scale_pl_per_v_us ?? 0.18).toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.02}
                max={0.6}
                step={0.01}
                className="w-full accent-[var(--accent)]"
                value={btParams.volume_scale_pl_per_v_us ?? 0.18}
                onChange={(e) => updateBt({ volume_scale_pl_per_v_us: Number(e.target.value) })}
              />
            </label>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>f<sub>res</sub> (kHz)</span>
                  <ProvenanceBadge
                    prov={resolveParamProv("defaultPhysics.lem.f_res_khz")}
                    modified={isLemMod("f_res_khz")}
                    lang={lang}
                  />
                </span>
                <span className="text-[var(--ink)] font-semibold">{lemParams.f_res_khz}</span>
              </div>
              <input
                type="range"
                min={40}
                max={380}
                step={5}
                className="w-full accent-[var(--accent)]"
                value={lemParams.f_res_khz}
                onChange={(e) => updateLem({ f_res_khz: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>{lang === "zh" ? "阻尼 ζ" : "Damp ζ"}</span>
                  <ProvenanceBadge
                    prov={resolveParamProv("defaultPhysics.lem.zeta")}
                    modified={isLemMod("zeta")}
                    lang={lang}
                  />
                </span>
                <span className="text-[var(--ink)] font-semibold">{lemParams.zeta.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.04}
                max={0.6}
                step={0.02}
                className="w-full accent-[var(--accent)]"
                value={lemParams.zeta}
                onChange={(e) => updateLem({ zeta: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>{lang === "zh" ? "增益 g" : "Gain g"}</span>
                  <ProvenanceBadge
                    prov={resolveParamProv("defaultPhysics.lem.gain")}
                    modified={isLemMod("gain")}
                    lang={lang}
                  />
                </span>
                <span className="text-[var(--ink)] font-semibold">{lemParams.gain.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={3.0}
                step={0.05}
                className="w-full accent-[var(--accent)]"
                value={lemParams.gain}
                onChange={(e) => updateLem({ gain: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>P<sub>cap</sub> (V-eq)</span>
                  <ProvenanceBadge
                    prov={resolveParamProv("defaultPhysics.lem.p_cap_v")}
                    modified={isLemMod("p_cap_v")}
                    lang={lang}
                  />
                </span>
                <span className="text-[var(--ink)] font-semibold">{lemParams.p_cap_v.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={5}
                max={32}
                step={0.5}
                className="w-full accent-[var(--accent)]"
                value={lemParams.p_cap_v}
                onChange={(e) => updateLem({ p_cap_v: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>τ<sub>n</sub> (µs)</span>
                  <ProvenanceBadge
                    prov={resolveParamProv("defaultPhysics.lem.tau_n_us")}
                    modified={isLemMod("tau_n_us")}
                    lang={lang}
                  />
                </span>
                <span className="text-[var(--ink)] font-semibold">{lemParams.tau_n_us.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.5}
                step={0.02}
                className="w-full accent-[var(--accent)]"
                value={lemParams.tau_n_us}
                onChange={(e) => updateLem({ tau_n_us: Number(e.target.value) })}
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <span>k<sub>vol</sub></span>
                  <ProvenanceBadge
                    prov={resolveParamProv("defaultPhysics.lem.volume_scale_pl_per_v_us")}
                    modified={isLemMod("volume_scale_pl_per_v_us")}
                    lang={lang}
                  />
                </span>
                <span className="text-[var(--ink)] font-semibold">
                  {(lemParams.volume_scale_pl_per_v_us ?? 0.18).toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.02}
                max={0.6}
                step={0.01}
                className="w-full accent-[var(--accent)]"
                value={lemParams.volume_scale_pl_per_v_us ?? 0.18}
                onChange={(e) => updateLem({ volume_scale_pl_per_v_us: Number(e.target.value) })}
              />
            </label>
          </div>
        )}

        {/* One-way Nozzle Jetting Breakup & Satellite Risk Preview */}
        {jettingPreview && (
          <details className="rounded border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-2 space-y-1.5">
            <summary className="cursor-pointer flex flex-wrap items-center justify-between gap-2 select-none">
              <span className="font-semibold text-[var(--ink)]">
                {lang === "zh" ? "单向喷嘴断裂与卫星滴风险" : "One-way nozzle break-off & satellite risk"}
              </span>
              <span
                className="text-[10px] leading-tight px-1.5 py-0.5 rounded font-medium"
                style={{
                  color:
                    jettingPreview.pinchOffStatus === "clean_single_drop"
                      ? "var(--sage)"
                      : jettingPreview.pinchOffStatus === "satellite_breakup"
                        ? "var(--danger)"
                        : "var(--warn)",
                  background: "var(--surface)"
                }}
              >
                {jettingPreview.pinchOffStatus}
              </span>
            </summary>
            <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-[var(--line)] text-[11px] tabular-nums">
              <div>
                <div className="text-[var(--muted)]">{lang === "zh" ? "断裂时间" : "Pinch-off"}</div>
                <div className="font-semibold text-[var(--ink)]">
                  {jettingPreview.pinchOffTime_us !== null
                    ? `${jettingPreview.pinchOffTime_us.toFixed(1)} µs`
                    : "—"}
                </div>
              </div>
              <div>
                <div className="text-[var(--muted)]">{lang === "zh" ? "液丝长径比" : "Aspect L/D"}</div>
                <div className="font-semibold text-[var(--ink)]">
                  {jettingPreview.ligamentAspectRatio.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-[var(--muted)]">{lang === "zh" ? "卫星风险" : "Sat. risk"}</div>
                <div className="font-semibold text-[var(--ink)]">
                  {(jettingPreview.satelliteRiskScore * 100).toFixed(0)}%
                </div>
              </div>
              <div className="col-span-3 text-[var(--muted)]">
                Oh {jettingPreview.oh.toFixed(3)} · Z {jettingPreview.zNumber.toFixed(2)} · Rayleigh crit{" "}
                {jettingPreview.rayleighCriticalRatio.toFixed(2)} · {jettingPreview.couplingMode}
              </div>
            </div>
          </details>
        )}

        {/* Collapsible Crosstalk (Phase-Neighbor · Voit 2011) Sub-block */}
        <details
          className="rounded border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-2 space-y-2"
          open={crosstalkMode !== "none"}
        >
          <summary className="cursor-pointer flex flex-wrap items-center justify-between gap-2 select-none">
            <span className="font-semibold text-[var(--ink)]">{t.crosstalkTitle}</span>
            <ProvenanceBadge prov={crosstalkModel.provenance} lang={lang} />
          </summary>

          <div className="pt-1.5 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="iw-segmented">
                {(
                  [
                    { id: "none", label: t.crosstalkNone },
                    { id: "single-phase", label: t.crosstalkSinglePhase },
                    { id: "both-phase", label: t.crosstalkBothPhase },
                    ...(phaseCount > 1 ? [{ id: "adjacent", label: t.crosstalkAdjacent }] : [])
                  ] as Array<{ id: CrosstalkPresetMode; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    className="iw-seg-btn !py-0.5 !px-2"
                    data-active={crosstalkMode === opt.id}
                    onClick={() => setCrosstalkPreset(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-[var(--muted)]">
                {crosstalkOverride ? t.crosstalkPlugin : t.crosstalkPlaceholder}
              </span>
            </div>

            {crosstalkEval ? (
              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[var(--line)] text-[11px]">
                <div>
                  <div className="text-[var(--muted)]">{lang === "zh" ? "剂量偏差" : "Dose shift"}</div>
                  <div className="font-semibold text-[var(--ink)]">
                    {(crosstalkEval.deltaVolumeRatio * 100).toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[var(--muted)]">{lang === "zh" ? "速度偏差" : "Vel shift"}</div>
                  <div className="font-semibold text-[var(--ink)]">
                    {(crosstalkEval.deltaVelocityRatio * 100).toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[var(--muted)]">{lang === "zh" ? "落点误差" : "Landing Δs"}</div>
                  <div className="font-semibold text-[var(--warn)]">
                    {crosstalkEval.landingError_um >= 0 ? "+" : ""}
                    {crosstalkEval.landingError_um.toFixed(1)} µm
                  </div>
                </div>
                <div className="col-span-3 text-[var(--muted)]">
                  {lang === "zh"
                    ? `主导源: ${crosstalkEval.dominantSource} · Voit (2011) 线性叠加模型（标定后落点预测误差 <4%）。`
                    : `Dominant: ${crosstalkEval.dominantSource} · Voit (2011) linear superposition (<4% landing error when calibrated).`}
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-[var(--muted)]">
                {lang === "zh"
                  ? `选择同相邻居（Δn=±${phaseCount}）评估并发喷射剂量偏差与落点漂移（Voit 2011）。`
                  : `Select active same-phase neighbors (Δn=±${phaseCount}) to evaluate dose shift and landing error (Voit 2011).`}
              </div>
            )}
          </div>
        </details>
      </div>
    </div>
  );
}
