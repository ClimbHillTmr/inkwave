import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BUILTIN_PRESETS,
  DEFAULT_HEAD_PROFILES,
  SYNTHETIC_SCOPE_CSV,
  alignScopeTrace,
  compileWaveform,
  encodeBitTrackString,
  getHeadProfileById,
  parseBitTrack,
  parseInkWaveJson5,
  parseOscilloscopeCsv,
  patchJson5Number,
  runDrc,
  runPhysicsSimulation,
  serializeInkWaveJson5,
  type CompiledWaveform,
  type HeadProfile,
  type InkWaveDocument,
  type PhysicsEngineId,
  type ScopeAlignment,
  type ScopeTrace,
  type SvgSkinId
} from "@inkwave/core";
import {
  Activity,
  Download,
  GitCompare,
  Layers,
  Moon,
  Redo2,
  SlidersHorizontal,
  Sun,
  Undo2
} from "lucide-react";
import { CodeEditorPane } from "./components/CodeEditorPane.js";
import { CalibrationPanel } from "./components/CalibrationPanel.js";
import { DrcPanel } from "./components/DrcPanel.js";
import { ExportModal } from "./components/ExportModal.js";
import { InteractiveCanvas } from "./components/InteractiveCanvas.js";
import { ParamFormPane } from "./components/ParamFormPane.js";
import { PiezoSchematicWidget } from "./components/PiezoSchematicWidget.js";
import { ScopeOverlayModal } from "./components/ScopeOverlayModal.js";
import { SweepPanel } from "./components/SweepPanel.js";
import { DICT, type Lang } from "./i18n/dict.js";
import { decodeStateFromHash } from "./utils/urlShare.js";

function detectInitialLang(): Lang {
  try {
    const saved = localStorage.getItem("inkwave-lang");
    if (saved === "zh" || saved === "en") return saved;
    if (typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("zh")) {
      return "zh";
    }
  } catch {
    // ignore
  }
  return "en";
}

export function App() {
  const initialHashText = useMemo(() => decodeStateFromHash(window.location.hash), []);
  const [rawText, setRawText] = useState<string>(initialHashText ?? BUILTIN_PRESETS[0].json5);
  const [history, setHistory] = useState<string[]>([initialHashText ?? BUILTIN_PRESETS[0].json5]);
  const [histIdx, setHistIdx] = useState<number>(0);

  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const attr = document.documentElement.getAttribute("data-theme");
    return attr === "dark" ? "dark" : "light";
  });
  const [lang, setLang] = useState<Lang>(detectInitialLang);
  const [leftTab, setLeftTab] = useState<"code" | "form">("code");
  const [mainTab, setMainTab] = useState<"workbench" | "sweep" | "calibrate">("workbench");

  const [skinOverride, setSkinOverride] = useState<SvgSkinId | null>(null);
  const [showTriggers, setShowTriggers] = useState(true);
  const [showAcoustic, setShowAcoustic] = useState(true);
  const [showSchematic, setShowSchematic] = useState(true);
  const [showGrayscaleOverlay, setShowGrayscaleOverlay] = useState(true);
  const [hoverTimeUs, setHoverTimeUs] = useState<number | null>(null);

  const [customProfiles, setCustomProfiles] = useState<HeadProfile[]>([]);
  const [grayscaleLevel, setGrayscaleLevel] = useState<string | undefined>(undefined);
  const [ghostOverlay, setGhostOverlay] = useState<CompiledWaveform | null>(null);
  const [scopeOverlay, setScopeOverlay] = useState<{
    trace: ScopeTrace;
    alignment: ScopeAlignment;
  } | null>(null);
  const [showScopeModal, setShowScopeModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);

  const t = DICT[lang];
  const effectiveSkin: SvgSkinId = skinOverride ?? (theme === "dark" ? "dark-slides" : "nature-light");

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("inkwave-theme", theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem("inkwave-lang", lang);
    } catch {
      // ignore
    }
  }, [lang]);

  const commitText = useCallback(
    (next: string) => {
      setRawText(next);
      setHistory((prev) => {
        const sliced = prev.slice(0, histIdx + 1);
        if (sliced[sliced.length - 1] === next) return sliced;
        const updated = [...sliced, next].slice(-50);
        setHistIdx(updated.length - 1);
        return updated;
      });
    },
    [histIdx]
  );

  const canUndo = histIdx > 0;
  const canRedo = histIdx < history.length - 1;

  const undo = useCallback(() => {
    if (!canUndo) return;
    const nextIdx = histIdx - 1;
    setHistIdx(nextIdx);
    setRawText(history[nextIdx]);
  }, [canUndo, histIdx, history]);

  const redo = useCallback(() => {
    if (!canRedo) return;
    const nextIdx = histIdx + 1;
    setHistIdx(nextIdx);
    setRawText(history[nextIdx]);
  }, [canRedo, histIdx, history]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.closest(".cm-editor") || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo]);

  const parsed = useMemo(() => parseInkWaveJson5(rawText), [rawText]);
  const [lastValidDoc, setLastValidDoc] = useState<InkWaveDocument>(() => {
    const first = parseInkWaveJson5(initialHashText ?? BUILTIN_PRESETS[0].json5);
    return first.doc!;
  });

  useEffect(() => {
    if (parsed.ok && parsed.doc) {
      setLastValidDoc(parsed.doc);
    }
  }, [parsed]);

  const activeDoc = parsed.ok && parsed.doc ? parsed.doc : lastValidDoc;
  const allProfiles = useMemo(
    () => [...DEFAULT_HEAD_PROFILES, ...customProfiles],
    [customProfiles]
  );
  const activeProfile = useMemo(
    () => getHeadProfileById(activeDoc.headProfileId, customProfiles),
    [activeDoc.headProfileId, customProfiles]
  );

  const compiled = useMemo(
    () => compileWaveform(activeDoc, { grayscaleLevel }),
    [activeDoc, grayscaleLevel]
  );
  const effectivePhysics = activeDoc.physics ?? activeProfile.defaultPhysics;
  const sim = useMemo(
    () => runPhysicsSimulation(compiled, effectivePhysics),
    [compiled, effectivePhysics]
  );
  const drcReport = useMemo(
    () => runDrc(compiled, activeProfile, sim),
    [compiled, activeProfile, sim]
  );
  const drcErrorSegments = useMemo(
    () =>
      drcReport.issues
        .filter((i) => i.severity === "error" && i.segmentIndex !== undefined)
        .map((i) => i.segmentIndex!),
    [drcReport]
  );

  const handleDragSegment = (segIndex: number, nextDurUs: number, nextToV: number) => {
    if (activeDoc.mode !== "pwl" || !activeDoc.pwl) return;
    const nextDoc = structuredClone(activeDoc);
    const seg = nextDoc.pwl!.segments[segIndex];
    if (!seg) return;
    seg.to_v = nextToV;
    if (seg.kind !== "step") {
      seg.dur_us = nextDurUs;
      delete seg.slew_v_per_us;
    }
    let nextTxt = patchJson5Number(
      rawText,
      { kind: "segment", index: segIndex, field: "to_v", value: nextToV },
      nextDoc
    );
    if (seg.kind !== "step") {
      nextTxt = patchJson5Number(
        nextTxt,
        { kind: "segment", index: segIndex, field: "dur_us", value: nextDurUs },
        nextDoc
      );
    }
    setRawText(nextTxt);
  };

  const handleToggleSharedBit = (
    track: "activeOn" | "inactive" | "activeOff",
    idx: number
  ) => {
    if (activeDoc.mode !== "shared-wall" || !activeDoc.sharedWall) return;
    const next = structuredClone(activeDoc);
    const bits = parseBitTrack(next.sharedWall!.tracks[track]);
    bits[idx] = bits[idx] ? 0 : 1;
    next.sharedWall!.tracks[track] = encodeBitTrackString(bits);
    commitText(serializeInkWaveJson5(next));
  };

  const handleApplyFittedParams = (
    engine: PhysicsEngineId,
    bestParams: Record<string, number>,
    avgScale: number
  ) => {
    const next = structuredClone(activeDoc);
    if (engine === "bogy-talke-1d") {
      next.physics = {
        ...next.physics,
        engine,
        bogyTalke: {
          t_a_us: bestParams.t_a_us ?? 2.2,
          r_ref: bestParams.r_ref ?? 0.72,
          p_cap_v: bestParams.p_cap_v ?? 15,
          tau_n_us: next.physics?.bogyTalke?.tau_n_us ?? 0.45,
          tau_r_us: next.physics?.bogyTalke?.tau_r_us ?? 0.12,
          volume_scale_pl_per_v_us: avgScale
        }
      };
    } else {
      next.physics = {
        ...next.physics,
        engine,
        lem: {
          f_res_khz: bestParams.f_res_khz ?? 180,
          zeta: bestParams.zeta ?? 0.18,
          gain: next.physics?.lem?.gain ?? 1.6,
          p_cap_v: bestParams.p_cap_v ?? 15,
          tau_n_us: next.physics?.lem?.tau_n_us ?? 0.45,
          volume_scale_pl_per_v_us: avgScale
        }
      };
    }
    commitText(serializeInkWaveJson5(next));
    setMainTab("workbench");
  };

  const handleUpdateDocFromForm = (nextDoc: InkWaveDocument) => {
    commitText(serializeInkWaveJson5(nextDoc));
  };

  const loadPreset = (id: string) => {
    const p = BUILTIN_PRESETS.find((item) => item.id === id);
    if (!p) return;
    setGrayscaleLevel(undefined);
    setGhostOverlay(null);
    commitText(p.json5);

    if (id === "scope-overlay-demo") {
      const parsedPreset = parseInkWaveJson5(p.json5);
      if (parsedPreset.ok && parsedPreset.doc) {
        const comp = compileWaveform(parsedPreset.doc);
        const trace = parseOscilloscopeCsv(SYNTHETIC_SCOPE_CSV, "synthetic_scope.csv");
        const alignment = alignScopeTrace(comp, trace);
        setScopeOverlay({ trace, alignment });
      }
    } else {
      setScopeOverlay(null);
    }
  };

  const hasGrayscale = Boolean(activeDoc.grayscale && activeDoc.grayscale.levels.length > 0);
  const stageBg =
    effectiveSkin === "dark-slides" ? "#0B0D11" : "#FFFFFF";

  return (
    <div className="min-h-screen flex flex-col">
      {/* Single-line desktop navigation with clear brand wordmark hierarchy */}
      <header
        className="sticky top-0 z-30 border-b border-[var(--line)] backdrop-blur-md"
        style={{ background: "var(--header-bg)" }}
      >
        <div className="max-w-[1400px] mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <div className="flex items-center gap-2 shrink-0">
              <span className="w-7 h-7 rounded-lg flex items-center justify-center bg-[var(--accent)] text-[var(--accent-ink)]">
                <Activity size={16} strokeWidth={2.2} />
              </span>
              <strong
                className="text-[19px] sm:text-[20px] font-bold text-[var(--ink)]"
                style={{ letterSpacing: "-0.035em" }}
              >
                InkWave
              </strong>
            </div>
            <span className="hidden lg:inline-block pl-3 border-l border-[var(--line)] iw-text-sm text-[var(--muted)] truncate">
              {t.tagline}
            </span>
          </div>

          <div className="flex items-center gap-1.5 min-w-0 justify-end">
            <select
              className="iw-input w-[112px] sm:w-auto sm:max-w-[240px] truncate"
              aria-label={t.presets}
              onChange={(e) => loadPreset(e.target.value)}
              defaultValue={BUILTIN_PRESETS[0].id}
            >
              {BUILTIN_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {lang === "zh" ? p.titleZh : p.title}
                </option>
              ))}
            </select>

            <span className="hidden md:inline-flex">
              <span className="iw-segmented">
                <button className="iw-seg-btn" onClick={undo} disabled={!canUndo} title={t.undo} aria-label={t.undo}>
                  <Undo2 size={14} />
                </button>
                <button className="iw-seg-btn" onClick={redo} disabled={!canRedo} title={t.redo} aria-label={t.redo}>
                  <Redo2 size={14} />
                </button>
              </span>
            </span>

            <button
              className="iw-btn tabular-nums !px-2 sm:!px-2.5 shrink-0"
              onClick={() => setLang(lang === "en" ? "zh" : "en")}
            >
              {lang === "en" ? "中文" : "EN"}
            </button>

            <button
              className="iw-btn !px-2 sm:!px-2.5 shrink-0"
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
              title="Toggle theme"
              aria-label="Toggle theme"
            >
              {theme === "light" ? <Moon size={14} /> : <Sun size={14} />}
            </button>

            <button
              className="iw-btn iw-btn-primary !px-2.5 sm:!px-3 shrink-0"
              onClick={() => setShowExportModal(true)}
              aria-label={t.exportShare}
            >
              <Download size={14} />
              <span className="hidden sm:inline">{t.exportShare}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Navigation Tabs */}
      <nav className="border-b border-[var(--line)] bg-[var(--surface)] overflow-x-auto">
        <div className="max-w-[1400px] mx-auto px-3 sm:px-4 flex items-center gap-5 sm:gap-6 whitespace-nowrap">
          {(
            [
              { id: "workbench", label: t.tabWorkbench },
              { id: "sweep", label: t.tabSweep },
              { id: "calibrate", label: t.tabCalibrate }
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setMainTab(tab.id)}
              data-active={mainTab === tab.id}
              className="iw-tab"
            >
              {tab.label}
            </button>
          ))}
        </div>
      </nav>

      {/* Main Workspace */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto p-4">
        {mainTab === "workbench" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Pane: Single flat surface with hairline header (zero nested cards) */}
            <section className="lg:col-span-5 iw-card overflow-hidden">
              <div className="px-3.5 py-2.5 flex items-center justify-between border-b border-[var(--line)]">
                <div className="iw-segmented">
                  <button
                    className="iw-seg-btn"
                    data-active={leftTab === "code"}
                    onClick={() => setLeftTab("code")}
                  >
                    {t.codeTab}
                  </button>
                  <button
                    className="iw-seg-btn"
                    data-active={leftTab === "form"}
                    onClick={() => setLeftTab("form")}
                  >
                    <SlidersHorizontal size={13} />
                    {t.formTab}
                  </button>
                </div>
                <span className="iw-text-sm text-[var(--muted)]">
                  {activeDoc.mode === "shared-wall" ? "Shared-wall" : "PWL"}
                </span>
              </div>

              {leftTab === "code" ? (
                <div className="h-[580px]">
                  <CodeEditorPane
                    value={rawText}
                    onChange={commitText}
                    errors={parsed.errors}
                    theme={theme}
                  />
                </div>
              ) : (
                <ParamFormPane
                  doc={activeDoc}
                  onUpdateDoc={handleUpdateDocFromForm}
                  profiles={allProfiles}
                  onImportProfile={(prof) => setCustomProfiles((p) => [...p, prof])}
                  grayscaleLevel={grayscaleLevel}
                  onChangeGrayscaleLevel={setGrayscaleLevel}
                  lang={lang}
                />
              )}
            </section>

            {/* Right Pane: Unified Instrument Stage + Cutaway + Telemetry/DRC */}
            <section className="lg:col-span-7 space-y-3">
              <div className="iw-card overflow-hidden">
                {/* Single-row Instrument Control Strip */}
                <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)]">
                  <div className="iw-segmented">
                    <button
                      className="iw-seg-btn"
                      data-active={showTriggers}
                      onClick={() => setShowTriggers(!showTriggers)}
                    >
                      <Layers size={13} />
                      {t.triggersToggle}
                    </button>
                    <button
                      className="iw-seg-btn"
                      data-active={showAcoustic}
                      onClick={() => setShowAcoustic(!showAcoustic)}
                    >
                      {t.acousticToggle}
                    </button>
                    <button
                      className="iw-seg-btn"
                      data-active={showSchematic}
                      onClick={() => setShowSchematic(!showSchematic)}
                    >
                      {t.schematicToggle}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      className={`iw-btn ${ghostOverlay ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]" : ""}`}
                      onClick={() => setGhostOverlay(ghostOverlay ? null : compiled)}
                    >
                      <GitCompare size={13} />
                      {ghostOverlay ? t.clearBaseline : t.pinBaseline}
                    </button>
                    <button className="iw-btn" onClick={() => setShowScopeModal(true)}>
                      {t.scopeOverlay}
                    </button>
                    <select
                      className="iw-input"
                      aria-label={t.skinLabel}
                      value={skinOverride ?? ""}
                      onChange={(e) =>
                        setSkinOverride((e.target.value || null) as SvgSkinId | null)
                      }
                    >
                      <option value="">Auto skin</option>
                      <option value="nature-light">Nature light</option>
                      <option value="dark-slides">Dark slides</option>
                      <option value="mono-print">Mono print</option>
                    </select>
                  </div>
                </div>

                {/* Hairline Grayscale Switcher Strip (zero nested card box) */}
                {hasGrayscale && activeDoc.grayscale && (
                  <div className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--surface-subtle)] iw-text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-[var(--muted)]">{t.grayscaleLevel}</span>
                      <div className="iw-segmented">
                        {activeDoc.grayscale.levels.map((lvl) => {
                          const active = compiled.selectedGrayscale === lvl.level;
                          return (
                            <button
                              key={lvl.level}
                              className="iw-seg-btn tabular-nums !py-0.5 !px-2.5"
                              data-active={active}
                              onClick={() => setGrayscaleLevel(lvl.level)}
                            >
                              {lvl.level}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <button
                      className="iw-seg-btn"
                      data-active={showGrayscaleOverlay}
                      onClick={() => setShowGrayscaleOverlay(!showGrayscaleOverlay)}
                    >
                      {t.overlayGrayscale}
                    </button>
                  </div>
                )}

                {/* Flush Unboxed Waveform Stage */}
                <div style={{ backgroundColor: stageBg }}>
                  <InteractiveCanvas
                    compiled={compiled}
                    sim={sim}
                    skin={effectiveSkin}
                    lang={lang}
                    showTriggers={showTriggers}
                    showAcoustic={showAcoustic}
                    showGrayscaleOverlay={showGrayscaleOverlay}
                    hasGrayscale={hasGrayscale}
                    ghostOverlay={ghostOverlay}
                    scopeOverlay={scopeOverlay}
                    drcErrorSegments={drcErrorSegments}
                    hoverTimeUs={hoverTimeUs}
                    onHoverTime={setHoverTimeUs}
                    onDragSegment={handleDragSegment}
                    onDragEnd={() => commitText(rawText)}
                    onToggleSharedBit={handleToggleSharedBit}
                  />
                </div>
              </div>

              {showSchematic && (
                <PiezoSchematicWidget
                  compiled={compiled}
                  sim={sim}
                  hoverTimeUs={hoverTimeUs}
                  lang={lang}
                />
              )}

              <DrcPanel report={drcReport} sim={sim} lang={lang} />
            </section>
          </div>
        )}

        {mainTab === "sweep" && (
          <SweepPanel doc={activeDoc} physics={effectivePhysics} lang={lang} />
        )}

        {mainTab === "calibrate" && (
          <CalibrationPanel doc={activeDoc} lang={lang} onApplyParams={handleApplyFittedParams} />
        )}
      </main>

      {/* Clean-room & safety footer */}
      <footer className="border-t border-[var(--line)] bg-[var(--surface)] py-3.5 px-4 iw-text-sm text-[var(--muted)]">
        <div className="max-w-[1400px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>MIT License · InkWave v0.2.0 Clean-Room Open-Source Project</span>
          <span>{t.disclaimer}</span>
        </div>
      </footer>

      {showScopeModal && (
        <ScopeOverlayModal
          compiled={compiled}
          current={scopeOverlay}
          onApply={setScopeOverlay}
          onClose={() => setShowScopeModal(false)}
          lang={lang}
        />
      )}

      {showExportModal && (
        <ExportModal
          doc={activeDoc}
          rawJson5={rawText}
          compiled={compiled}
          sim={sim}
          skin={effectiveSkin}
          lang={lang}
          showTriggers={showTriggers}
          showAcoustic={showAcoustic}
          showGrayscaleOverlay={showGrayscaleOverlay}
          ghostOverlay={ghostOverlay}
          scopeOverlay={scopeOverlay}
          onImportJson5={(txt) => commitText(txt)}
          onClose={() => setShowExportModal(false)}
        />
      )}
    </div>
  );
}
export default App;
