import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BUILTIN_PRESETS,
  SYNTHETIC_SCOPE_CSV,
  alignScopeTrace,
  compileWaveform,
  createRegistry,
  encodeBitTrackString,
  parseBitTrack,
  parseInkWaveJson5,
  parseOscilloscopeCsv,
  patchJson5Number,
  resolveCrosstalkModelFromOverride,
  runDrc,
  runPhysicsSimulation,
  serializeInkWaveJson5,
  type CompiledWaveform,
  type DrcReport,
  type HeadProfile,
  type InkWaveDocument,
  type InkWavePluginPack,
  type PhysicsEngineId,
  type ScopeAlignment,
  type ScopeTrace,
  type SimulationResult,
  type SvgSkinId
} from "@inkwave/core";
import {
  Activity,
  Download,
  GitCompare,
  Layers,
  Moon,
  Package,
  Redo2,
  SlidersHorizontal,
  Sun,
  Undo2
} from "lucide-react";
import { CodeEditorPane } from "./components/CodeEditorPane.js";
import { CalibrationPanel } from "./components/CalibrationPanel.js";
import { DrcIssuesCard, DrcMetricsStrip } from "./components/DrcPanel.js";
import { ExportModal } from "./components/ExportModal.js";
import { FluidicsPanel } from "./components/FluidicsPanel.js";
import { InteractiveCanvas } from "./components/InteractiveCanvas.js";
import { ParamFormPane } from "./components/ParamFormPane.js";
import { PiezoSchematicWidget } from "./components/PiezoSchematicWidget.js";
import { ScopeOverlayModal } from "./components/ScopeOverlayModal.js";
import { SweepPanel } from "./components/SweepPanel.js";
import { DICT, type Lang } from "./i18n/dict.js";
import { loadStartupPluginPacks, summarizePluginPackCapabilities } from "./pluginLoader.js";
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

interface SafePipelineResult {
  compiled: CompiledWaveform;
  sim: SimulationResult;
  drcReport: DrcReport;
  runtimeError: string | null;
}

export function App() {
  const registryRef = useRef(createRegistry());
  const [registryRev, setRegistryRev] = useState(0);
  const [pluginErrors, setPluginErrors] = useState<string[]>([]);

  const initialHashText = useMemo(() => decodeStateFromHash(window.location.hash), []);
  const [rawText, setRawText] = useState<string>(initialHashText ?? BUILTIN_PRESETS[0].json5);
  const rawTextRef = useRef(rawText);
  rawTextRef.current = rawText;

  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    initialHashText ? "" : BUILTIN_PRESETS[0].id
  );
  const [history, setHistory] = useState<string[]>([initialHashText ?? BUILTIN_PRESETS[0].json5]);
  const [histIdx, setHistIdx] = useState<number>(0);

  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const attr = document.documentElement.getAttribute("data-theme");
    return attr === "dark" ? "dark" : "light";
  });
  const [lang, setLang] = useState<Lang>(detectInitialLang);
  const [leftTab, setLeftTab] = useState<"code" | "form">("code");
  const [mainTab, setMainTab] = useState<"workbench" | "sweep" | "calibrate" | "fluidics">(
    "workbench"
  );

  const [skinOverride, setSkinOverride] = useState<SvgSkinId | null>(null);
  const [showTriggers, setShowTriggers] = useState(true);
  const [showAcoustic, setShowAcoustic] = useState(true);
  const [showSchematic, setShowSchematic] = useState(true);
  const [showGrayscaleOverlay, setShowGrayscaleOverlay] = useState(true);
  const [hoverTimeUs, setHoverTimeUs] = useState<number | null>(null);

  const [grayscaleLevel, setGrayscaleLevel] = useState<string | undefined>(undefined);
  const [ghostOverlay, setGhostOverlay] = useState<CompiledWaveform | null>(null);
  const [scopeOverlay, setScopeOverlay] = useState<{
    trace: ScopeTrace;
    alignment: ScopeAlignment;
  } | null>(null);
  const [showScopeModal, setShowScopeModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);

  // Load startup zero-fork plugin packs (window global, VITE_PLUGIN_PACK_ENDPOINT, ?pluginPack=)
  useEffect(() => {
    let active = true;
    loadStartupPluginPacks().then(({ packs, errors }) => {
      if (!active) return;
      if (packs.length > 0) {
        for (const pack of packs) {
          try {
            registryRef.current.registerPluginPack(pack);
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err));
          }
        }
        setRegistryRev((r) => r + 1);
      }
      if (errors.length > 0) {
        setPluginErrors(errors);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const allProfiles = useMemo(
    () => registryRef.current.getAllHeadProfiles(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [registryRev]
  );
  const allPresets = useMemo(
    () => registryRef.current.getAllPresets(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [registryRev]
  );
  const timeDatasets = useMemo(
    () => registryRef.current.getCalibrationDatasets("time-domain"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [registryRev]
  );
  const freqDatasets = useMemo(
    () => registryRef.current.getCalibrationDatasets("frequency-response"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [registryRev]
  );
  const activePluginPacks = useMemo(
    () => registryRef.current.listPluginPacks(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [registryRev]
  );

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
    (next: string, presetId: string | null = "") => {
      rawTextRef.current = next;
      setRawText(next);
      if (presetId !== null) {
        setSelectedPresetId(presetId);
      }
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
    rawTextRef.current = history[nextIdx];
    setRawText(history[nextIdx]);
    setSelectedPresetId("");
  }, [canUndo, histIdx, history]);

  const redo = useCallback(() => {
    if (!canRedo) return;
    const nextIdx = histIdx + 1;
    setHistIdx(nextIdx);
    rawTextRef.current = history[nextIdx];
    setRawText(history[nextIdx]);
    setSelectedPresetId("");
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
    return first.doc ?? parseInkWaveJson5(BUILTIN_PRESETS[0].json5).doc!;
  });

  useEffect(() => {
    if (parsed.ok && parsed.doc) {
      setLastValidDoc(parsed.doc);
    }
  }, [parsed]);

  const activeDoc = parsed.ok && parsed.doc ? parsed.doc : lastValidDoc;
  const activeProfile = useMemo(
    () => registryRef.current.getHeadProfile(activeDoc.headProfileId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeDoc.headProfileId, registryRev]
  );
  const activeCrosstalkOverride = useMemo(
    () => registryRef.current.getCrosstalkOverride(activeProfile.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeProfile.id, registryRev]
  );
  const activeLatencyOverride = useMemo(
    () => registryRef.current.getMeniscusLatencyOverride(activeProfile.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeProfile.id, registryRev]
  );
  const activeFreqPrior = useMemo(
    () => registryRef.current.getFrequencyResponsePrior(activeProfile.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeProfile.id, registryRev]
  );
  const activeFluidicsOverride = useMemo(
    () => registryRef.current.getFluidicsOverride(activeProfile.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeProfile.id, registryRev]
  );
  const effectivePhysics = activeDoc.physics ?? activeProfile.defaultPhysics;

  // Crash-safe compile + simulate + DRC pipeline (prevents blank screen on malformed inputs)
  const lastGoodPipelineRef = useRef<SafePipelineResult | null>(null);
  const pipeline = useMemo<SafePipelineResult>(() => {
    try {
      const compiled = compileWaveform(activeDoc, { grayscaleLevel });
      const sim = runPhysicsSimulation(compiled, effectivePhysics);
      const phaseFactor = Math.max(
        1,
        compiled.sharedWall?.phaseCount ?? activeProfile.phaseCount ?? 1
      );
      const crosstalkConfig = resolveCrosstalkModelFromOverride(
        activeCrosstalkOverride,
        phaseFactor
      );
      const drcReport = runDrc(compiled, activeProfile, sim, {
        customRules: registryRef.current.drcRules,
        crosstalkConfig,
        crosstalkNeighbors: activeDoc.crosstalk?.neighbors
      });
      const okRes: SafePipelineResult = { compiled, sim, drcReport, runtimeError: null };
      lastGoodPipelineRef.current = okRes;
      return okRes;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (lastGoodPipelineRef.current) {
        return { ...lastGoodPipelineRef.current, runtimeError: msg };
      }
      const fallbackDoc = parseInkWaveJson5(BUILTIN_PRESETS[0].json5).doc!;
      const fallbackComp = compileWaveform(fallbackDoc);
      const fallbackSim = runPhysicsSimulation(fallbackComp, fallbackDoc.physics);
      const fallbackDrc = runDrc(fallbackComp, activeProfile, fallbackSim);
      return { compiled: fallbackComp, sim: fallbackSim, drcReport: fallbackDrc, runtimeError: msg };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc, grayscaleLevel, effectivePhysics, activeProfile, activeCrosstalkOverride, registryRev]);

  const { compiled, sim, drcReport, runtimeError } = pipeline;
  const editorErrors = useMemo(
    () => (runtimeError ? [...parsed.errors, `Compile error: ${runtimeError}`] : parsed.errors),
    [parsed.errors, runtimeError]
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
    const origSeg = activeDoc.pwl.segments[segIndex];
    if (!origSeg) return;
    const nextDoc = structuredClone(activeDoc);
    const seg = nextDoc.pwl!.segments[segIndex];
    const usesSlew = typeof origSeg.dur_us !== "number" && typeof origSeg.slew_v_per_us === "number";

    seg.to_v = nextToV;
    let nextTxt = patchJson5Number(
      rawTextRef.current,
      { kind: "segment", index: segIndex, field: "to_v", value: nextToV },
      nextDoc
    );
    if (seg.kind !== "step") {
      if (usesSlew) {
        const prevV =
          segIndex === 0
            ? activeDoc.pwl.baseline_v ?? 0
            : compiled.segments[segIndex - 1]?.vEnd ?? activeDoc.pwl.baseline_v ?? 0;
        const nextSlew = Math.max(1, Math.abs(nextToV - prevV) / Math.max(0.05, nextDurUs));
        seg.slew_v_per_us = Number(nextSlew.toFixed(2));
        nextTxt = patchJson5Number(
          nextTxt,
          { kind: "segment", index: segIndex, field: "slew_v_per_us", value: seg.slew_v_per_us },
          nextDoc
        );
      } else {
        seg.dur_us = nextDurUs;
        delete seg.slew_v_per_us;
        nextTxt = patchJson5Number(
          nextTxt,
          { kind: "segment", index: segIndex, field: "dur_us", value: nextDurUs },
          nextDoc
        );
      }
    }
    rawTextRef.current = nextTxt;
    setRawText(nextTxt);
    setSelectedPresetId("");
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
          tau_n_us: bestParams.tau_n_us ?? next.physics?.bogyTalke?.tau_n_us ?? 0.45,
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
          tau_n_us: bestParams.tau_n_us ?? next.physics?.lem?.tau_n_us ?? 0.45,
          volume_scale_pl_per_v_us: avgScale
        }
      };
    }
    commitText(serializeInkWaveJson5(next));
    setMainTab("workbench");
  };

  const handleApplyFreqParams = (f_h_khz: number, q_factor: number) => {
    const next = structuredClone(activeDoc);
    const activeEng: PhysicsEngineId = next.physics?.engine ?? activeProfile.defaultPhysics.engine;
    const prevBt = next.physics?.bogyTalke ?? activeProfile.defaultPhysics.bogyTalke ?? {
      t_a_us: 2.2,
      r_ref: 0.72,
      p_cap_v: 15,
      tau_n_us: 0.45,
      tau_r_us: 0.12,
      volume_scale_pl_per_v_us: 0.18
    };
    const prevLem = next.physics?.lem ?? activeProfile.defaultPhysics.lem ?? {
      f_res_khz: 180,
      zeta: 0.18,
      gain: 1.6,
      p_cap_v: 15,
      tau_n_us: 0.45,
      volume_scale_pl_per_v_us: 0.18
    };
    next.physics = {
      ...next.physics,
      engine: activeEng,
      bogyTalke: {
        ...prevBt,
        t_a_us: Number((500 / Math.max(1, f_h_khz)).toFixed(3))
      },
      lem: {
        ...prevLem,
        f_res_khz: Number(f_h_khz.toFixed(2)),
        zeta: Number((1 / (2 * Math.max(0.5, q_factor))).toFixed(4))
      }
    };
    commitText(serializeInkWaveJson5(next));
    setMainTab("workbench");
  };

  const handleApplyTaFromFluidics = (taUs: number) => {
    const next = structuredClone(activeDoc);
    const prevBt = next.physics?.bogyTalke ?? activeProfile.defaultPhysics.bogyTalke!;
    next.physics = {
      ...next.physics,
      engine: "bogy-talke-1d",
      bogyTalke: { ...prevBt, t_a_us: Number(taUs.toFixed(3)) }
    };
    commitText(serializeInkWaveJson5(next));
  };

  const handleUpdateDocFromForm = (nextDoc: InkWaveDocument) => {
    commitText(serializeInkWaveJson5(nextDoc));
  };

  const handleImportProfile = (prof: HeadProfile) => {
    registryRef.current.registerHeadProfile(prof);
    setRegistryRev((r) => r + 1);
  };

  const handleImportPluginPack = (pack: InkWavePluginPack) => {
    registryRef.current.registerPluginPack(pack);
    setRegistryRev((r) => r + 1);
    setPluginErrors([]);
  };

  const handleUnloadPluginPack = (packId: string) => {
    registryRef.current.unregisterPluginPack(packId);
    setRegistryRev((r) => r + 1);
  };

  const loadPreset = (id: string) => {
    if (!id) return;
    const p = allPresets.find((item) => item.id === id);
    if (!p) return;
    setGrayscaleLevel(undefined);
    setGhostOverlay(null);
    commitText(p.json5, p.id);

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
  const stageBg = effectiveSkin === "dark-slides" ? "#0B0D11" : "#FFFFFF";
  const navTabs = [
    { id: "workbench", label: t.tabWorkbench },
    { id: "sweep", label: t.tabSweep },
    { id: "calibrate", label: t.tabCalibrate },
    { id: "fluidics", label: t.tabFluidics }
  ] as const;

  return (
    <div className="min-h-screen iw-viewport-shell flex flex-col">
      {/* Single-line Desktop Navigation */}
      <header
        className="sticky top-0 z-30 border-b border-[var(--line)] backdrop-blur-md shrink-0"
        style={{ background: "var(--header-bg)" }}
      >
        <div className="max-w-[1520px] mx-auto px-3 sm:px-4 h-12 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-3 sm:gap-5 min-w-0 shrink-0">
            <div className="flex items-center gap-2 shrink-0">
              <span className="w-7 h-7 rounded-lg flex items-center justify-center bg-[var(--accent)] text-[var(--accent-ink)]">
                <Activity size={15} strokeWidth={2.3} />
              </span>
              <strong
                className="text-[19px] sm:text-[20px] font-bold text-[var(--ink)]"
                style={{ letterSpacing: "-0.035em" }}
              >
                InkWave
              </strong>
            </div>

            <nav className="hidden lg:flex items-center gap-5 pl-4 border-l border-[var(--line)]">
              {navTabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setMainTab(tab.id)}
                  data-active={mainTab === tab.id}
                  className="iw-nav-tab"
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-1.5 min-w-0 justify-end">
            <select
              className="iw-input w-[116px] sm:w-auto sm:max-w-[245px] truncate"
              aria-label={t.presets}
              value={selectedPresetId}
              onChange={(e) => loadPreset(e.target.value)}
            >
              {selectedPresetId === "" && (
                <option value="">{lang === "zh" ? "自定义 / 已编辑" : "Custom / edited"}</option>
              )}
              {allPresets.map((p) => (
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

        {/* Mobile/Tablet View Switcher (< 1024px) */}
        <nav className="lg:hidden border-t border-[var(--line)] bg-[var(--surface)] overflow-x-auto">
          <div className="px-3 sm:px-4 flex items-center gap-5 whitespace-nowrap">
            {navTabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setMainTab(tab.id)}
                data-active={mainTab === tab.id}
                className="iw-nav-tab !h-10"
              >
                {tab.label}
              </button>
            ))}
          </div>
        </nav>

        {/* Active Zero-Fork External Plugin Pack Notice Banner */}
        {(activePluginPacks.length > 0 || pluginErrors.length > 0) && (
          <div className="border-t border-[var(--line)] bg-[var(--surface-subtle)] px-3 sm:px-4 py-1 iw-text-sm">
            <div className="max-w-[1520px] mx-auto flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {activePluginPacks.map((pack) => {
                  const caps = summarizePluginPackCapabilities(pack);
                  return (
                    <span
                      key={pack.id}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                    >
                      <Package size={12} />
                      <span>
                        {t.pluginActive}: {pack.name}
                        {pack.version ? ` v${pack.version}` : ""}
                      </span>
                      {caps.length > 0 && (
                        <span className="text-[var(--ink-secondary)] font-normal">
                          · {caps.join(" · ")}
                        </span>
                      )}
                      {pack.notice && (
                        <span className="text-[var(--muted)] font-normal">
                          · {pack.notice}
                        </span>
                      )}
                      <button
                        className="ml-1 text-[var(--muted)] hover:text-[var(--danger)]"
                        onClick={() => handleUnloadPluginPack(pack.id)}
                        title="Unload plugin pack"
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
                {pluginErrors.map((e, i) => (
                  <span key={i} className="text-[var(--danger)]">
                    {e}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Workspace */}
      <main className="flex-1 min-h-0 max-w-[1520px] w-full mx-auto px-3 sm:px-4 py-2.5 flex flex-col">
        {mainTab === "workbench" && (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
            {/* Left Column: Editor/Parameters + Bottom-Aligned DRC Verification */}
            <section className="lg:col-span-5 flex flex-col min-h-0 gap-2.5">
              <div className="flex-1 min-h-[380px] lg:min-h-0 iw-card overflow-hidden flex flex-col">
                <div className="px-3 py-1.5 flex items-center justify-between border-b border-[var(--line)] shrink-0">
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
                    {activeDoc.mode === "shared-wall"
                      ? `Shared-wall (${activeDoc.sharedWall?.alignment === "left-aligned" ? "LHJ" : "RJH"})`
                      : "PWL"}
                  </span>
                </div>

                <div className="flex-1 min-h-0">
                  {leftTab === "code" ? (
                    <CodeEditorPane
                      value={rawText}
                      onChange={(next) => commitText(next, "")}
                      errors={editorErrors}
                      theme={theme}
                    />
                  ) : (
                    <ParamFormPane
                      doc={activeDoc}
                      onUpdateDoc={handleUpdateDocFromForm}
                      profiles={allProfiles}
                      onImportProfile={handleImportProfile}
                      onImportPluginPack={handleImportPluginPack}
                      grayscaleLevel={grayscaleLevel}
                      onChangeGrayscaleLevel={setGrayscaleLevel}
                      crosstalkOverride={activeCrosstalkOverride}
                      sim={sim}
                      maxScanSpeed_mm_s={drcReport.metrics.maxScanSpeed_mm_s}
                      lang={lang}
                    />
                  )}
                </div>
              </div>

              <DrcIssuesCard report={drcReport} lang={lang} />
            </section>

            {/* Right Column: Adaptive Waveform Stage + Cutaway + Bottom-Aligned 5-KPI Strip */}
            <section className="lg:col-span-7 flex flex-col min-h-0 gap-2.5">
              <div className="flex-1 min-h-[360px] lg:min-h-0 iw-card overflow-hidden flex flex-col">
                <div className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] shrink-0">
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
                      <option value="">{t.skinAuto}</option>
                      <option value="nature-light">{t.skinNature}</option>
                      <option value="dark-slides">{t.skinDark}</option>
                      <option value="mono-print">{t.skinMono}</option>
                    </select>
                  </div>
                </div>

                {hasGrayscale && activeDoc.grayscale && (
                  <div className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--surface-subtle)] iw-text-sm shrink-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-[var(--muted)]">{t.grayscaleLevel}</span>
                      <div className="iw-segmented">
                        {activeDoc.grayscale.levels.map((lvl) => {
                          const active = compiled.selectedGrayscale === lvl.level;
                          return (
                            <button
                              key={lvl.level}
                              className="iw-seg-btn tabular-nums !py-0.5 !px-2"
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
                      className="iw-seg-btn !py-0.5"
                      data-active={showGrayscaleOverlay}
                      onClick={() => setShowGrayscaleOverlay(!showGrayscaleOverlay)}
                    >
                      {t.overlayGrayscale}
                    </button>
                  </div>
                )}

                <div
                  className="flex-1 min-h-0 flex flex-col"
                  style={{ backgroundColor: stageBg }}
                >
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
                    onDragEnd={() => commitText(rawTextRef.current, "")}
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

              <DrcMetricsStrip report={drcReport} sim={sim} profile={activeProfile} lang={lang} />
            </section>
          </div>
        )}

        {mainTab === "sweep" && (
          <SweepPanel doc={activeDoc} physics={effectivePhysics} profile={activeProfile} lang={lang} />
        )}

        {mainTab === "calibrate" && (
          <CalibrationPanel
            doc={activeDoc}
            datasets={timeDatasets}
            freqDatasets={freqDatasets}
            freqPrior={activeFreqPrior}
            presets={allPresets}
            lang={lang}
            onApplyParams={handleApplyFittedParams}
            onApplyFreqParams={handleApplyFreqParams}
          />
        )}

        {mainTab === "fluidics" && (
          <FluidicsPanel
            lang={lang}
            doc={activeDoc}
            profile={activeProfile}
            sim={sim}
            fluidicsOverride={activeFluidicsOverride}
            latencyOverride={activeLatencyOverride}
            onApplyTaUs={handleApplyTaFromFluidics}
          />
        )}
      </main>

      {/* Compact Single-Line Safety & Clean-Room Footer */}
      <footer className="border-t border-[var(--line)] bg-[var(--surface)] py-1.5 px-4 iw-text-sm text-[var(--muted)] shrink-0">
        <div className="max-w-[1520px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-1">
          <span>MIT License · InkWave v0.5.0 Clean-Room Open-Source Project</span>
          <span className="truncate max-w-full">{t.disclaimer}</span>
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
          onImportJson5={(txt) => commitText(txt, "")}
          onClose={() => setShowExportModal(false)}
        />
      )}
    </div>
  );
}
export default App;
