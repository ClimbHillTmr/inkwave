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

  return (
    <div className="min-h-screen flex flex-col">
      {/* Shoreline Daylight / Deep-Water Night frosted sticky header */}
      <header
        className="sticky top-0 z-30 border-b border-[var(--line)] backdrop-blur-md"
        style={{ background: "var(--header-bg)" }}
      >
        <div className="max-w-[1380px] mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2 shrink-0">
              <span className="w-7 h-7 rounded-md flex items-center justify-center bg-[var(--accent)] text-[var(--accent-ink)]">
                <Activity size={16} />
              </span>
              <strong
                className="text-lg font-bold tracking-tight"
                style={{ letterSpacing: "-0.04em" }}
              >
                InkWave
              </strong>
              <span className="text-[10.5px] font-mono-code px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
                v0.2.0
              </span>
            </div>
            <span className="hidden md:inline-block pl-3 border-l border-[var(--line-strong)] text-xs text-[var(--muted)] truncate">
              {t.tagline}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-end">
            <select
              className="iw-input max-w-[230px]"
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

            <button className="iw-btn" onClick={undo} disabled={!canUndo} title={t.undo}>
              <Undo2 size={14} />
            </button>
            <button className="iw-btn" onClick={redo} disabled={!canRedo} title={t.redo}>
              <Redo2 size={14} />
            </button>

            <button
              className="iw-btn font-mono-code"
              onClick={() => setLang(lang === "en" ? "zh" : "en")}
            >
              {lang === "en" ? "中文" : "EN"}
            </button>

            <button
              className="iw-btn"
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
              title="Toggle Theme"
            >
              {theme === "light" ? <Moon size={14} /> : <Sun size={14} />}
            </button>

            <button
              className="iw-btn iw-btn-primary"
              onClick={() => setShowExportModal(true)}
            >
              <Download size={14} />
              <span className="hidden sm:inline">{t.exportShare}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Navigation Tabs */}
      <div className="border-b border-[var(--line)] bg-[var(--bg-alt)]">
        <div className="max-w-[1380px] mx-auto px-4 flex items-center gap-4 text-xs font-medium">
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
              className={`py-2.5 px-1 border-b-2 transition-colors ${
                mainTab === tab.id
                  ? "border-[var(--accent)] text-[var(--accent)] font-semibold"
                  : "border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto p-4">
        {mainTab === "workbench" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Pane: CodeMirror 6 + Parameter Form */}
            <section className="lg:col-span-5 iw-card p-3 space-y-3">
              <div className="flex items-center justify-between border-b border-[var(--line)] pb-2">
                <div className="flex gap-1.5">
                  <button
                    className={`iw-btn text-xs ${leftTab === "code" ? "iw-btn-primary" : ""}`}
                    onClick={() => setLeftTab("code")}
                  >
                    {t.codeTab}
                  </button>
                  <button
                    className={`iw-btn text-xs ${leftTab === "form" ? "iw-btn-primary" : ""}`}
                    onClick={() => setLeftTab("form")}
                  >
                    <SlidersHorizontal size={13} />
                    {t.formTab}
                  </button>
                </div>
                <span className="text-[11px] font-mono-code text-[var(--muted)]">
                  {activeDoc.mode}
                </span>
              </div>

              {leftTab === "code" ? (
                <div className="h-[540px]">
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

            {/* Right Pane: Canvas + Toolbar + Schematic + DRC */}
            <section className="lg:col-span-7 space-y-3">
              <div className="iw-card p-3 space-y-3">
                {/* Canvas Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      className={`iw-btn ${showTriggers ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]" : ""}`}
                      onClick={() => setShowTriggers(!showTriggers)}
                    >
                      <Layers size={13} />
                      {t.triggersToggle}
                    </button>
                    <button
                      className={`iw-btn ${showAcoustic ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]" : ""}`}
                      onClick={() => setShowAcoustic(!showAcoustic)}
                    >
                      {t.acousticToggle}
                    </button>
                    <button
                      className={`iw-btn ${showSchematic ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]" : ""}`}
                      onClick={() => setShowSchematic(!showSchematic)}
                    >
                      {t.schematicToggle}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      className="iw-btn"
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
                      value={skinOverride ?? ""}
                      onChange={(e) =>
                        setSkinOverride((e.target.value || null) as SvgSkinId | null)
                      }
                    >
                      <option value="">Auto Theme</option>
                      <option value="nature-light">Nature Light</option>
                      <option value="dark-slides">Dark Slides</option>
                      <option value="mono-print">Mono Print</option>
                    </select>
                  </div>
                </div>

                {/* Grayscale Quick Switcher & Multi-Level Overlay Bar */}
                {hasGrayscale && activeDoc.grayscale && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--line)] text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[var(--muted)]">{t.grayscaleLevel}:</span>
                      {activeDoc.grayscale.levels.map((lvl) => {
                        const active = compiled.selectedGrayscale === lvl.level;
                        return (
                          <button
                            key={lvl.level}
                            className={`px-2 py-0.5 rounded font-mono-code border text-[11px] ${
                              active
                                ? "bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]"
                                : "bg-[var(--surface)] border-[var(--line)] text-[var(--ink-secondary)]"
                            }`}
                            onClick={() => setGrayscaleLevel(lvl.level)}
                          >
                            {lvl.level}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      className={`iw-btn text-[11px] ${
                        showGrayscaleOverlay
                          ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]"
                          : ""
                      }`}
                      onClick={() => setShowGrayscaleOverlay(!showGrayscaleOverlay)}
                    >
                      {t.overlayGrayscale}
                    </button>
                  </div>
                )}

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

      {/* Non-intrusive safety & clean-room footer */}
      <footer className="border-t border-[var(--line)] bg-[var(--bg-alt)] py-3 px-4 text-center text-[11.5px] text-[var(--muted)]">
        <div className="max-w-[1380px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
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
