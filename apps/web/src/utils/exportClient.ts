import { jsPDF } from "jspdf";
import "svg2pdf.js";

export function downloadTextFile(filename: string, content: string, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadPngFromSvg(svgText: string, filename: string, dpi = 300) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, "image/svg+xml");
  const svgEl = doc.documentElement;
  const w = Number(svgEl.getAttribute("width") || 860);
  const h = Number(svgEl.getAttribute("height") || 440);
  const scale = dpi / 96;

  const img = new Image();
  const svgBlob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);

  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = (e) => reject(e);
    img.src = url;
  });

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(url);

  const pngUrl = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = pngUrl;
  a.download = filename;
  a.click();
}

export async function downloadVectorPdfFromSvg(svgText: string, filename: string) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, "image/svg+xml");
  const svgEl = doc.documentElement as unknown as SVGSVGElement;
  const w = Number(svgEl.getAttribute("width") || 860);
  const h = Number(svgEl.getAttribute("height") || 440);

  const pdf = new jsPDF({
    orientation: w >= h ? "landscape" : "portrait",
    unit: "pt",
    format: [w * 0.75, h * 0.75]
  });

  await (pdf as unknown as { svg: (el: SVGSVGElement, opts: object) => Promise<void> }).svg(svgEl, {
    x: 0,
    y: 0,
    width: w * 0.75,
    height: h * 0.75
  });
  pdf.save(filename);
}
