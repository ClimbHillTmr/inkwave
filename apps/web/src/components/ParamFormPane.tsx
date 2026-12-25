import { useState } from "react";
import {
  DEFAULT_HEAD_PROFILES,
  encodeBitTrackString,
  parseBitTrack,
  type BogyTalkeParams,
  type HeadProfile,
  type InkWaveDocument,
  type InkWavePluginPack,
  type LemParams,
  type PhaseLabel,
  type PhysicsEngineId,
  type PwlSegment,
  type SharedWallAlignment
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
  lang: Lang;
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
  lang
}: Props) {
  const t = DICT[lang];
  const [importFeedback, setImportFeedback] = useState<{ kind: "error" | "ok"; msg: string } | null>(
    null
  );
  const activeEngine: PhysicsEngineId = doc.physics?.engine ?? "bogy-talke-1d";
  const selectedProfile =
    profiles.find((p) => p.id === doc.headProfileId) ?? DEFAULT_HEAD_PROFILES[0];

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
      const complete: HeadProfile = {
        ...DEFAULT_HEAD_PROFILES[0],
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
            </select>
          </div>
        </div>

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

      {/* Section 3: Full 6-Parameter Physics Controls */}
      <div className="p-3.5 space-y-2.5 tabular-nums">
        <div className="font-semibold text-[var(--ink)]">
          {activeEngine === "bogy-talke-1d"
            ? lang === "zh"
              ? "Bogy-Talke 一维声学参数（全部 6 项）"
              : "Bogy-Talke 1D acoustic parameters (all 6)"
            : lang === "zh"
              ? "Helmholtz 集总模型参数（全部 6 项）"
              : "Helmholtz LEM parameters (all 6)"}
        </div>
        {activeEngine === "bogy-talke-1d" ? (
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
            <label className="space-y-0.5">
              <div className="flex justify-between text-[var(--muted)]">
                <span>T<sub>a</sub> (µs)</span>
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
              <div className="flex justify-between text-[var(--muted)]">
                <span>r<sub>ref</sub></span>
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
              <div className="flex justify-between text-[var(--muted)]">
                <span>P<sub>cap</sub> (V-eq)</span>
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
              <div className="flex justify-between text-[var(--muted)]">
                <span>τ<sub>n</sub> (µs)</span>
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
              <div className="flex justify-between text-[var(--muted)]">
                <span>τ<sub>r</sub> (µs)</span>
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
              <div className="flex justify-between text-[var(--muted)]">
                <span>k<sub>vol</sub> (pL/V·µs)</span>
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
              <div className="flex justify-between text-[var(--muted)]">
                <span>f<sub>res</sub> (kHz)</span>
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
              <div className="flex justify-between text-[var(--muted)]">
                <span>{lang === "zh" ? "阻尼比 ζ" : "Damping ζ"}</span>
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
              <div className="flex justify-between text-[var(--muted)]">
                <span>{lang === "zh" ? "耦合增益 g" : "Gain g"}</span>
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
              <div className="flex justify-between text-[var(--muted)]">
                <span>P<sub>cap</sub> (V-eq)</span>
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
              <div className="flex justify-between text-[var(--muted)]">
                <span>τ<sub>n</sub> (µs)</span>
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
              <div className="flex justify-between text-[var(--muted)]">
                <span>k<sub>vol</sub> (pL/V·µs)</span>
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
      </div>
    </div>
  );
}
