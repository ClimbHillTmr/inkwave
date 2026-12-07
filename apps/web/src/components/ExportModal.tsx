import { useState } from "react";
import {
  exportAwgCsv,
  exportGenericCsv,
  exportSpicePwl,
  generatePythonScript,
  renderWaveformSvg,
  type CompiledWaveform,
  type InkWaveDocument,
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
  onClose: () => void;
}

export function ExportModal({ doc, rawJson5, compiled, sim, skin, lang, onClose }: Props) {
  const t = DICT[lang];
  const [exportSkin, setExportSkin] = useState<SvgSkinId>(skin);
  const [lockEn, setLockEn] = useState(true);
  const [copied, setCopied] = useState(false);

  const safeSlug = compiled.name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const getExportSvg = () =>
    renderWaveformSvg(compiled, sim, {
      skin: exportSkin,
      lang: lockEn ? "en" : lang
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="iw-card w-full max-w-lg p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--ink)]">{t.exportShare}</h3>
          <button className="iw-btn" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="space-y-2 p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--ink-secondary)]">{t.skinLabel}</span>
            <select
              className="iw-input"
              value={exportSkin}
              onChange={(e) => setExportSkin(e.target.value as SvgSkinId)}
            >
              <option value="nature-light">Nature Light (Colorblind-Safe)</option>
              <option value="dark-slides">Dark Slides</option>
              <option value="mono-print">Mono Print</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-[var(--ink-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={lockEn}
              onChange={(e) => setLockEn(e.target.checked)}
            />
            <span>{t.exportLockEn}</span>
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <button
            className="iw-btn iw-btn-primary justify-center"
            onClick={() => downloadTextFile(`${safeSlug}.svg`, getExportSvg(), "image/svg+xml")}
          >
            SVG (Vector)
          </button>
          <button
            className="iw-btn justify-center"
            onClick={() => downloadPngFromSvg(getExportSvg(), `${safeSlug}_300dpi.png`, 300)}
          >
            PNG (300 DPI)
          </button>
          <button
            className="iw-btn justify-center"
            onClick={() => downloadVectorPdfFromSvg(getExportSvg(), `${safeSlug}.pdf`)}
          >
            PDF (Vector)
          </button>
          <button
            className="iw-btn justify-center"
            onClick={() => downloadTextFile(`${safeSlug}.cir`, exportSpicePwl(compiled))}
          >
            SPICE PWL
          </button>
          <button
            className="iw-btn justify-center"
            onClick={() => downloadTextFile(`${safeSlug}.csv`, exportGenericCsv(compiled), "text/csv")}
          >
            CSV (t_ns, V_mV)
          </button>
          <button
            className="iw-btn justify-center"
            onClick={() => downloadTextFile(`${safeSlug}_awg.csv`, exportAwgCsv(compiled), "text/csv")}
          >
            AWG CSV [-1,1]
          </button>
          <button
            className="iw-btn justify-center"
            onClick={() => downloadTextFile(`${safeSlug}.json5`, rawJson5)}
          >
            JSON5 Source
          </button>
          <button
            className="iw-btn justify-center"
            onClick={() =>
              downloadTextFile(`${safeSlug}_repro.py`, generatePythonScript(doc, compiled))
            }
          >
            Python Script
          </button>
          <button className="iw-btn justify-center" onClick={handleShare}>
            {copied ? t.copied : t.copyShareUrl}
          </button>
        </div>
      </div>
    </div>
  );
}
