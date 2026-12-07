import {
  DEFAULT_HEAD_PROFILES,
  encodeBitTrackString,
  parseBitTrack,
  type HeadProfile,
  type InkWaveDocument,
  type PhaseLabel,
  type PhysicsEngineId,
  type PwlSegment
} from "@inkwave/core";
import { DICT, type Lang } from "../i18n/dict.js";

interface Props {
  doc: InkWaveDocument;
  onUpdateDoc: (next: InkWaveDocument) => void;
  profiles: HeadProfile[];
  onImportProfile: (profile: HeadProfile) => void;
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
  grayscaleLevel,
  onChangeGrayscaleLevel,
  lang
}: Props) {
  const t = DICT[lang];
  const activeEngine: PhysicsEngineId = doc.physics?.engine ?? "bogy-talke-1d";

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
      const parsed = JSON.parse(txt) as HeadProfile;
      if (!parsed.id || !parsed.name || typeof parsed.vMax_v !== "number") return;
      onImportProfile(parsed);
      onUpdateDoc({ ...doc, headProfileId: parsed.id });
    } catch {
      // ignore invalid file
    }
  };

  return (
    <div className="space-y-4 text-xs overflow-y-auto pr-1 max-h-[640px]">
      {/* Profile & Physics Engine */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
        <div>
          <label className="block font-semibold text-[var(--muted)] mb-1">{t.headProfile}</label>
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
          <label className="block font-semibold text-[var(--muted)] mb-1">{t.physicsEngine}</label>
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
            <option value="bogy-talke-1d">Bogy–Talke 1D Acoustic</option>
            <option value="lem-helmholtz">Helmholtz LEM (RLC RK4)</option>
          </select>
        </div>

        <div className="sm:col-span-2 flex items-center justify-between pt-1">
          <label className="iw-btn text-[11px]">
            {t.importProfile}
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleProfileUpload(f);
              }}
            />
          </label>

          {doc.grayscale && doc.grayscale.levels.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-[var(--muted)] font-semibold">{t.grayscaleLevel}:</span>
              {doc.grayscale.levels.map((lvl) => {
                const active = (grayscaleLevel ?? doc.grayscale?.selectedLevel) === lvl.level;
                return (
                  <button
                    key={lvl.level}
                    className={`px-2 py-0.5 rounded font-mono-code border text-[11px] ${
                      active
                        ? "bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]"
                        : "bg-[var(--surface)] border-[var(--line)] text-[var(--ink-secondary)]"
                    }`}
                    onClick={() => onChangeGrayscaleLevel(lvl.level)}
                  >
                    {lvl.level}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Mode A: PWL Table */}
      {doc.mode === "pwl" && doc.pwl && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--ink-secondary)]">PWL Segments</span>
            <button className="iw-btn text-[11px]" onClick={addSegment}>
              {t.addSegment}
            </button>
          </div>
          <div className="overflow-x-auto border border-[var(--line)] rounded-lg">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[var(--surface-subtle)] text-[var(--muted)]">
                <tr>
                  <th className="p-1.5">#</th>
                  <th className="p-1.5">Kind</th>
                  <th className="p-1.5">Dur (µs)</th>
                  <th className="p-1.5">To (V)</th>
                  <th className="p-1.5">Phase</th>
                  <th className="p-1.5"></th>
                </tr>
              </thead>
              <tbody>
                {doc.pwl.segments.map((seg, idx) => (
                  <tr key={idx} className="border-t border-[var(--line)]">
                    <td className="p-1.5 font-mono-code text-[var(--muted)]">{idx}</td>
                    <td className="p-1">
                      <select
                        className="iw-input py-0.5 px-1"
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
                    <td className="p-1">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        className="iw-input w-16 py-0.5 px-1 font-mono-code"
                        value={seg.dur_us ?? 0.5}
                        onChange={(e) =>
                          updateSegment(idx, {
                            dur_us: Math.max(0, Number(e.target.value)),
                            slew_v_per_us: undefined
                          })
                        }
                      />
                    </td>
                    <td className="p-1">
                      <input
                        type="number"
                        step="0.5"
                        className="iw-input w-16 py-0.5 px-1 font-mono-code"
                        value={seg.to_v}
                        onChange={(e) => updateSegment(idx, { to_v: Number(e.target.value) })}
                      />
                    </td>
                    <td className="p-1">
                      <select
                        className="iw-input py-0.5 px-1"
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
                    <td className="p-1 text-right">
                      <button
                        className="text-[var(--muted)] hover:text-[var(--danger)] px-1"
                        onClick={() => deleteSegment(idx)}
                        title="Delete"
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

      {/* Mode B: Shared-Wall Sliders + Bit Matrix */}
      {doc.mode === "shared-wall" && doc.sharedWall && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
            <label className="space-y-1">
              <div className="flex justify-between font-semibold text-[var(--muted)]">
                <span>{t.sclkPeriod}</span>
                <span className="font-mono-code text-[var(--ink)]">{doc.sharedWall.sclk_ns} ns</span>
              </div>
              <input
                type="range"
                min={140}
                max={320}
                step={5}
                className="w-full"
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
              <div className="flex justify-between font-semibold text-[var(--muted)]">
                <span>{t.driveVoltage}</span>
                <span className="font-mono-code text-[var(--ink)]">
                  {doc.sharedWall.drive_v.toFixed(1)} V
                </span>
              </div>
              <input
                type="range"
                min={8}
                max={30}
                step={0.25}
                className="w-full"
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

          <div className="p-2.5 rounded-lg border border-[var(--line)] overflow-x-auto">
            <div className="text-[11px] font-semibold text-[var(--muted)] mb-2">
              Shared-Wall 3-Track Bit Matrix (Click cells to toggle 0 / 1)
            </div>
            {(["activeOn", "inactive", "activeOff"] as const).map((trKey) => {
              const bits = parseBitTrack(doc.sharedWall!.tracks[trKey]);
              const label =
                trKey === "activeOn" ? "b1 ON" : trKey === "inactive" ? "b2 INACT" : "b0 OFF";
              return (
                <div key={trKey} className="flex items-center gap-1 mb-1">
                  <span className="w-16 shrink-0 font-mono-code text-[10.5px] text-[var(--muted)]">
                    {label}
                  </span>
                  <div className="flex gap-0.5">
                    {bits.map((b, i) => (
                      <button
                        key={i}
                        onClick={() => toggleBit(trKey, i)}
                        title={`Sample ${i}: ${b}`}
                        className={`w-4 h-5 rounded-sm font-mono-code text-[10px] border ${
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

      {/* Physics Parameters Quick Tuning */}
      <div className="p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] space-y-2">
        <div className="font-semibold text-[var(--ink-secondary)]">
          {activeEngine === "bogy-talke-1d"
            ? "Bogy–Talke 1D Acoustic Parameters"
            : "Helmholtz LEM Parameters"}
        </div>
        {activeEngine === "bogy-talke-1d" ? (
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-0.5">
              <div className="flex justify-between text-[var(--muted)]">
                <span>T_a (µs)</span>
                <span className="font-mono-code">
                  {(doc.physics?.bogyTalke?.t_a_us ?? 2.2).toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={1.0}
                max={6.0}
                step={0.05}
                className="w-full"
                value={doc.physics?.bogyTalke?.t_a_us ?? 2.2}
                onChange={(e) =>
                  onUpdateDoc({
                    ...doc,
                    physics: {
                      engine: "bogy-talke-1d",
                      ...doc.physics,
                      bogyTalke: {
                        t_a_us: Number(e.target.value),
                        r_ref: doc.physics?.bogyTalke?.r_ref ?? 0.72,
                        p_cap_v: doc.physics?.bogyTalke?.p_cap_v ?? 15,
                        tau_n_us: doc.physics?.bogyTalke?.tau_n_us ?? 0.45,
                        tau_r_us: doc.physics?.bogyTalke?.tau_r_us ?? 0.12,
                        volume_scale_pl_per_v_us:
                          doc.physics?.bogyTalke?.volume_scale_pl_per_v_us ?? 0.18
                      }
                    }
                  })
                }
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex justify-between text-[var(--muted)]">
                <span>P_cap (V-eq)</span>
                <span className="font-mono-code">
                  {(doc.physics?.bogyTalke?.p_cap_v ?? 15).toFixed(1)}
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={30}
                step={0.5}
                className="w-full"
                value={doc.physics?.bogyTalke?.p_cap_v ?? 15}
                onChange={(e) =>
                  onUpdateDoc({
                    ...doc,
                    physics: {
                      engine: "bogy-talke-1d",
                      ...doc.physics,
                      bogyTalke: {
                        t_a_us: doc.physics?.bogyTalke?.t_a_us ?? 2.2,
                        r_ref: doc.physics?.bogyTalke?.r_ref ?? 0.72,
                        p_cap_v: Number(e.target.value),
                        tau_n_us: doc.physics?.bogyTalke?.tau_n_us ?? 0.45,
                        tau_r_us: doc.physics?.bogyTalke?.tau_r_us ?? 0.12,
                        volume_scale_pl_per_v_us:
                          doc.physics?.bogyTalke?.volume_scale_pl_per_v_us ?? 0.18
                      }
                    }
                  })
                }
              />
            </label>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-0.5">
              <div className="flex justify-between text-[var(--muted)]">
                <span>f_res (kHz)</span>
                <span className="font-mono-code">{doc.physics?.lem?.f_res_khz ?? 180}</span>
              </div>
              <input
                type="range"
                min={50}
                max={350}
                step={5}
                className="w-full"
                value={doc.physics?.lem?.f_res_khz ?? 180}
                onChange={(e) =>
                  onUpdateDoc({
                    ...doc,
                    physics: {
                      engine: "lem-helmholtz",
                      ...doc.physics,
                      lem: {
                        f_res_khz: Number(e.target.value),
                        zeta: doc.physics?.lem?.zeta ?? 0.18,
                        gain: doc.physics?.lem?.gain ?? 1.6,
                        p_cap_v: doc.physics?.lem?.p_cap_v ?? 15,
                        tau_n_us: doc.physics?.lem?.tau_n_us ?? 0.45,
                        volume_scale_pl_per_v_us:
                          doc.physics?.lem?.volume_scale_pl_per_v_us ?? 0.18
                      }
                    }
                  })
                }
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex justify-between text-[var(--muted)]">
                <span>Damping ζ</span>
                <span className="font-mono-code">
                  {(doc.physics?.lem?.zeta ?? 0.18).toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.04}
                max={0.6}
                step={0.02}
                className="w-full"
                value={doc.physics?.lem?.zeta ?? 0.18}
                onChange={(e) =>
                  onUpdateDoc({
                    ...doc,
                    physics: {
                      engine: "lem-helmholtz",
                      ...doc.physics,
                      lem: {
                        f_res_khz: doc.physics?.lem?.f_res_khz ?? 180,
                        zeta: Number(e.target.value),
                        gain: doc.physics?.lem?.gain ?? 1.6,
                        p_cap_v: doc.physics?.lem?.p_cap_v ?? 15,
                        tau_n_us: doc.physics?.lem?.tau_n_us ?? 0.45,
                        volume_scale_pl_per_v_us:
                          doc.physics?.lem?.volume_scale_pl_per_v_us ?? 0.18
                      }
                    }
                  })
                }
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
