import { useEffect, useState } from "react";
import {
  exportAwgCsv,
  exportGenericCsv,
  exportLevelSetBoundarySpec,
  exportSpiceChamberNetlist,
  exportSpicePwl,
  generatePythonScript,
  importGenericCsv,
  importSpicePwl,
  parseInkWaveJson5,
  renderWaveformSvg,
  serializeInkWaveJson5,
  type CompiledWaveform,
  type InkWaveDocument,
  type ScopeAlignment,
  type ScopeTrace,
  type SimulationResult,
  type SvgSkinId
} from "@inkwave/core";
import { DICT, type Lang } from "../i18n/dict.js";
import {
  downloadPngFromSvg,
  downloadTextFile,
  downloadVectorPdfFromSvg
} from "../utils/exportClient.js";
import { encodeStateToHash } from "../utils/urlShare.js";

interface Props {
  doc: InkWaveDocument;
  rawJson5: string;
  compiled: CompiledWaveform;
  sim: SimulationResult;
  skin: SvgSkinId;
  lang: Lang;
  showTriggers: boolean;
  showAcoustic: boolean;
  showGrayscaleOverlay: boolean;
  ghostOverlay: CompiledWaveform | null;
  scopeOverlay: { trace: ScopeTrace; alignment: ScopeAlignment } | null;
  onImportJson5: (nextJson5: string) => void;
  onClose: () => void;
}

export function ExportModal({
  doc,
  rawJson5,
  compiled,
  sim,
  skin,
  lang,
  showTriggers,
  showAcoustic,
  showGrayscaleOverlay,
  ghostOverlay,
  scopeOverlay,
  onImportJson5,
  onClose
}: Props) {
  const t = DICT[lang];
  const [exportSkin, setExportSkin] = useState<SvgSkinId>(skin);
  const [lockEn, setLockEn] = useState(true);
  const [copied, setCopied] = useState(false);
  const [importErr, setImportErr] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const safeSlug = compiled.name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const getExportSvg = () =>
    renderWaveformSvg(compiled, sim, {
      skin: exportSkin,
      lang: lockEn ? "en" : lang,
      showTriggers,
      showAcoustic,
      showGrayscaleOverlay,
      ghostOverlay,
      scopeOverlay
    });

  const handleShare = async () => {
    const hash = encodeStateToHash(rawJson5);
    const fullUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    window.history.replaceState(null, "", hash);
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard denial
    }
  };

  const handleImportFile = async (file: File) => {
    try {
      const txt = await file.text();
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".json5") || lower.endsWith(".json")) {
        const res = parseInkWaveJson5(txt);
        if (!res.ok) throw new Error(res.errors.join("; "));
        onImportJson5(txt);
      } else if (lower.endsWith(".cir") || lower.endsWith(".sp") || /PWL\s*\(/i.test(txt)) {
        const imported = importSpicePwl(txt, file.name.replace(/\.[^.]+$/, ""));
        onImportJson5(serializeInkWaveJson5(imported));
      } else {
        const imported = importGenericCsv(txt, file.name.replace(/\.[^.]+$/, ""));
        onImportJson5(serializeInkWaveJson5(imported));
      }
      setImportErr(null);
      onClose();
    } catch (e) {
      setImportErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="iw-card w-full max-w-lg divide-y divide-[var(--line)] iw-text-sm shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 flex items-center justify-between">
          <h3 className="m-0 iw-text-heading font-bold text-[var(--ink)]">{t.exportShare}</h3>
          <button className="iw-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="px-5 py-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <span className="font-medium text-[var(--ink-secondary)]">{t.skinLabel}</span>
            <select
              className="iw-input"
              value={exportSkin}
              onChange={(e) => setExportSkin(e.target.value as SvgSkinId)}
            >
              <option value="nature-light">Nature light (Okabe-Ito)</option>
              <option value="dark-slides">Dark slides</option>
              <option value="mono-print">Mono print</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-[var(--ink-secondary)] cursor-pointer">
            <input
              type="checkbox"
              className="accent-[var(--accent)]"
              checked={lockEn}
              onChange={(e) => setLockEn(e.target.checked)}
            />
            <span>{t.exportLockEn}</span>
          </label>
        </div>

        <div className="px-5 py-4 space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <button
              className="iw-btn iw-btn-primary justify-center"
              onClick={() => downloadTextFile(`${safeSlug}.svg`, getExportSvg(), "image/svg+xml")}
            >
              SVG vector
            </button>
            <button
              className="iw-btn justify-center"
              onClick={() => downloadPngFromSvg(getExportSvg(), `${safeSlug}_300dpi.png`, 300)}
            >
              PNG (300 DPI)
            </button>
            <button
              className="iw-btn justify-center"
              onClick={() => downloadPngFromSvg(getExportSvg(), `${safeSlug}_600dpi.png`, 600)}
            >
              {t.png600}
            </button>
            <button
              className="iw-btn justify-center"
              onClick={() => downloadVectorPdfFromSvg(getExportSvg(), `${safeSlug}.pdf`)}
            >
              PDF vector
            </button>
            <button
              className="iw-btn justify-center"
              onClick={() => downloadTextFile(`${safeSlug}.cir`, exportSpicePwl(compiled))}
            >
              SPICE PWL
            </button>
            <button
              className="iw-btn justify-center"
              onClick={() =>
                downloadTextFile(
                  `${safeSlug}_chamber.cir`,
                  exportSpiceChamberNetlist(compiled, doc.physics?.spiceLadder)
                )
              }
            >
              SPICE .cir netlist
            </button>
            <button
              className="iw-btn justify-center"
              onClick={() =>
                downloadTextFile(
                  `${safeSlug}_levelset_bc.json`,
                  JSON.stringify(exportLevelSetBoundarySpec(compiled, sim), null, 2) + "\n",
                  "application/json"
                )
              }
            >
              Level-Set BC JSON
            </button>
            <button
              className="iw-btn justify-center"
              onClick={() => downloadTextFile(`${safeSlug}.csv`, exportGenericCsv(compiled), "text/csv")}
            >
              CSV (ns, mV)
            </button>
            <button
              className="iw-btn justify-center"
              onClick={() => downloadTextFile(`${safeSlug}_awg.csv`, exportAwgCsv(compiled), "text/csv")}
            >
              AWG CSV [-1, 1]
            </button>
            <button
              className="iw-btn justify-center"
              onClick={() => downloadTextFile(`${safeSlug}.json5`, rawJson5)}
            >
              JSON5 source
            </button>
            <button
              className="iw-btn justify-center"
              onClick={() =>
                downloadTextFile(`${safeSlug}_repro.py`, generatePythonScript(doc, compiled))
              }
            >
              Python script
            </button>
          </div>
          <button className="iw-btn justify-center w-full" onClick={handleShare}>
            {copied ? t.copied : t.copyShareUrl}
          </button>
        </div>

        <div className="px-5 py-3.5 flex items-center justify-between gap-2">
          <label className="iw-btn cursor-pointer">
            {t.importWave}
            <input
              type="file"
              accept=".json5,.json,.cir,.sp,.csv,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImportFile(f);
              }}
            />
          </label>
          {importErr && <span className="text-[var(--danger)] truncate">{importErr}</span>}
        </div>
      </div>
    </div>
  );
}
