import type { CompiledWaveform, RenderOptions, SimulationResult } from "../types.js";
import { SVG_SKINS } from "./skins.js";

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function niceStep(range: number, targetTicks = 5): number {
  if (range <= 0 || !Number.isFinite(range)) return 1;
  const rough = range / targetTicks;
  const pow10 = Math.pow(10, Math.floor(Math.log10(rough)));
  const frac = rough / pow10;
  const mult = frac <= 1.5 ? 1 : frac <= 3 ? 2 : frac <= 7 ? 5 : 10;
  return mult * pow10;
}

export const WAVEFORM_LAYOUT = {
  defaultWidth: 920,
  padL: 76,
  padR: 24,
  topHeaderH: 34,
  triggerRowH: 22,
  triggerPadH: 10,
  drivePanelH: 160,
  acousticPanelH: 136,
  gap: 14,
  bottomAxisH: 32
} as const;

/**
 * Computes the shared panoramic X-axis upper time bound (µs).
 * Extends through the acoustic post-pulse settling & outflow tail when `sim` is displayed.
 */
export function computeRenderMaxTimeUs(
  compiled: CompiledWaveform,
  sim?: SimulationResult | null,
  options?: Pick<RenderOptions, "showAcoustic" | "extendAcousticTail">
): number {
  const showAcoustic = (options?.showAcoustic ?? true) && !!sim;
  const extendTail = options?.extendAcousticTail ?? true;
  let maxT = Math.max(compiled.duration_us, 0.1);
  if (showAcoustic && extendTail && sim && sim.t_us.length > 0) {
    maxT = Math.max(maxT, sim.t_us[sim.t_us.length - 1]);
  }
  return maxT;
}

/**
 * Subtractive panoramic SVG waveform renderer aligned with google-gemini/demolab `research-visuals`:
 * - Uniform flat ground, zero panel boxes, zero gradients, zero raw underscore slugs
 * - Panoramic proportions for single-screen desktop instrument display and publication figures
 * - Slope-aware callout positioning so labels never collide with waveform breakpoints
 */
export function renderWaveformSvg(
  compiled: CompiledWaveform,
  sim?: SimulationResult | null,
  options: RenderOptions = {}
): string {
  const skin = SVG_SKINS[options.skin ?? "nature-light"];
  const lang = options.lang ?? "en";
  const W = options.width ?? WAVEFORM_LAYOUT.defaultWidth;
  const {
    padL,
    padR,
    topHeaderH,
    triggerRowH,
    triggerPadH,
    drivePanelH,
    acousticPanelH: rawAcousticH,
    gap,
    bottomAxisH
  } = WAVEFORM_LAYOUT;
  const plotW = W - padL - padR;

  const hasSharedTracks = compiled.mode === "shared-wall" && !!compiled.sharedWall;
  const hasTriggers = (options.showTriggers ?? true) && (hasSharedTracks || compiled.triggers.length > 0);
  const showAcoustic = (options.showAcoustic ?? true) && !!sim;
  const showCallouts = options.showCallouts ?? true;
  const showShading = options.showPhaseShading ?? true;
  const drcErrSet = new Set(options.drcErrorSegments ?? []);

  const triggerCount =
    (hasSharedTracks ? 3 : 0) + (options.showTriggers !== false ? compiled.triggers.length : 0);
  const triggerPanelH = hasTriggers && triggerCount > 0 ? triggerCount * triggerRowH + triggerPadH : 0;
  const acousticPanelH = showAcoustic ? rawAcousticH : 0;

  const yTrigTop = topHeaderH;
  const yDriveTop = yTrigTop + (triggerPanelH > 0 ? triggerPanelH + gap : 0);
  const yAcousticTop = yDriveTop + drivePanelH + (acousticPanelH > 0 ? gap : 0);
  const totalH =
    yDriveTop + drivePanelH + (acousticPanelH > 0 ? gap + acousticPanelH : 0) + bottomAxisH;

  const maxT = computeRenderMaxTimeUs(compiled, sim, options);
  const isTailExtended = maxT > compiled.duration_us + 1e-6;
  const xOf = (t_us: number) => padL + (Math.max(0, Math.min(maxT * 1.05, t_us)) / maxT) * plotW;

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${totalH}" viewBox="0 0 ${W} ${totalH}" font-family="DM Sans, -apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, sans-serif">`
  );
  out.push(`<style>text { font-variant-numeric: tabular-nums; }</style>`);
  out.push(`<rect x="0" y="0" width="${W}" height="${totalH}" fill="${skin.bg}"/>`);

  // Single declarative heading + concise tabular summary
  const titleText = options.titleOverride ?? compiled.name;
  const alignTag =
    compiled.sharedWall?.alignment === "left-aligned" ? "LHJ" : "RJH";
  const subLabel =
    compiled.mode === "shared-wall" && compiled.sharedWall
      ? `Shared-wall (${alignTag}) · SClk ${compiled.sharedWall.sclk_ns} ns · ${compiled.sharedWall.drive_v} V`
      : `PWL · ${compiled.duration_us.toFixed(2)} µs · ${compiled.vMin.toFixed(1)} to ${compiled.vMax.toFixed(1)} V`;
  out.push(
    `<text x="${padL}" y="21" font-size="14" font-weight="700" letter-spacing="-0.02em" fill="${skin.ink}">${esc(titleText)}</text>`
  );
  out.push(
    `<text x="${W - padR}" y="21" text-anchor="end" font-size="11.5" fill="${skin.muted}">${esc(subLabel)}</text>`
  );

  // Band-scoped vertical X hairlines
  const tStep = niceStep(maxT, 6);
  const yGridBottom = totalH - bottomAxisH;
  const bands: Array<[number, number]> = [];
  if (triggerPanelH > 0) bands.push([yTrigTop, yTrigTop + triggerPanelH]);
  bands.push([yDriveTop, yDriveTop + drivePanelH]);
  if (acousticPanelH > 0) bands.push([yAcousticTop, yAcousticTop + acousticPanelH]);

  for (let t = 0; t <= maxT + 1e-9; t += tStep) {
    const x = xOf(t).toFixed(1);
    for (const [bTop, bBot] of bands) {
      out.push(
        `<line x1="${x}" y1="${bTop}" x2="${x}" y2="${bBot}" stroke="${skin.grid}" stroke-width="1"/>`
      );
    }
    out.push(
      `<line x1="${x}" y1="${yGridBottom}" x2="${x}" y2="${yGridBottom + 3.5}" stroke="${skin.axis}" stroke-width="1"/>`
    );
    out.push(
      `<text x="${x}" y="${yGridBottom + 15}" text-anchor="middle" font-size="11" fill="${skin.muted}">${Number(t.toFixed(2))}</text>`
    );
  }
  // Subtle end-of-drive boundary hairline when post-pulse settling tail is displayed
  if (isTailExtended) {
    const xEnd = xOf(compiled.duration_us).toFixed(1);
    out.push(
      `<line x1="${xEnd}" y1="${yDriveTop}" x2="${xEnd}" y2="${yGridBottom}" stroke="${skin.axis}" stroke-width="1" stroke-dasharray="3 3" opacity="0.55"/>`
    );
  }
  out.push(
    `<line x1="${padL}" y1="${yGridBottom}" x2="${padL + plotW}" y2="${yGridBottom}" stroke="${skin.axis}" stroke-width="1"/>`
  );
  const xLabel = lang === "zh" ? "时间 (µs)" : "Time (µs)";
  out.push(
    `<text x="${padL + plotW / 2}" y="${totalH - 3}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${skin.muted}">${esc(xLabel)}</text>`
  );

  // Band 1: Digital Triggers & Shared-Wall Switch Tracks
  if (triggerPanelH > 0) {
    out.push(
      `<line x1="${padL}" y1="${yTrigTop + triggerPanelH}" x2="${padL + plotW}" y2="${yTrigTop + triggerPanelH}" stroke="${skin.grid}" stroke-width="1"/>`
    );
    let rowIdx = 0;
    if (hasSharedTracks && compiled.sharedWall) {
      const sw = compiled.sharedWall;
      const trackDefs = [
        { name: "b1 (on)", bits: sw.b1_activeOn, color: skin.trackB1 },
        { name: "b2 (inact)", bits: sw.b2_inactive, color: skin.trackB2 },
        { name: "b0 (off)", bits: sw.b0_activeOff, color: skin.trackB0 }
      ];
      for (const tr of trackDefs) {
        const ry = yTrigTop + 5 + rowIdx * triggerRowH;
        const yLo = ry + 15;
        const yHi = ry + 3;
        out.push(
          `<text x="${padL - 9}" y="${ry + 13}" text-anchor="end" font-size="10.5" font-weight="500" fill="${skin.muted}">${esc(tr.name)}</text>`
        );
        out.push(
          `<line x1="${padL}" y1="${yLo}" x2="${padL + plotW}" y2="${yLo}" stroke="${skin.grid}" stroke-width="1"/>`
        );
        let d = "";
        for (let i = 0; i < tr.bits.length; i++) {
          const x0 = xOf(i * sw.sclk_us);
          const x1 = xOf((i + 1) * sw.sclk_us);
          const y = tr.bits[i] ? yHi : yLo;
          d += i === 0 ? `M ${x0.toFixed(1)} ${y}` : ` V ${y}`;
          d += ` H ${x1.toFixed(1)}`;
        }
        out.push(`<path d="${d}" fill="none" stroke="${tr.color}" stroke-width="1.65"/>`);
        rowIdx++;
      }
    }

    for (const lane of compiled.triggers) {
      const ry = yTrigTop + 5 + rowIdx * triggerRowH;
      const yLo = ry + 15;
      const yHi = ry + 3;
      out.push(
        `<text x="${padL - 9}" y="${ry + 13}" text-anchor="end" font-size="10.5" font-weight="500" fill="${skin.muted}">${esc(lane.name)}</text>`
      );
      if (lane.kind === "bus" && lane.segments) {
        for (const seg of lane.segments) {
          const x0 = xOf(seg.start_us);
          const x1 = xOf(seg.start_us + seg.dur_us);
          const w = Math.max(2, x1 - x0);
          out.push(
            `<rect x="${x0.toFixed(1)}" y="${yHi}" width="${w.toFixed(1)}" height="${yLo - yHi}" rx="2" fill="${skin.triggerBusFill}" stroke="${skin.axis}" stroke-width="1"/>`
          );
          if (w > 22) {
            out.push(
              `<text x="${(x0 + w / 2).toFixed(1)}" y="${ry + 13}" text-anchor="middle" font-size="10" font-weight="600" fill="${skin.ink}">${esc(seg.label)}</text>`
            );
          }
        }
      } else if (lane.pulses) {
        out.push(
          `<line x1="${padL}" y1="${yLo}" x2="${padL + plotW}" y2="${yLo}" stroke="${skin.grid}" stroke-width="1"/>`
        );
        const color = lane.kind === "strobe" ? skin.triggerStrobe : skin.triggerHigh;
        for (const p of lane.pulses) {
          const x0 = xOf(p.start_us);
          const x1 = xOf(p.start_us + p.dur_us);
          out.push(
            `<path d="M ${x0.toFixed(1)} ${yLo} V ${yHi} H ${x1.toFixed(1)} V ${yLo}" fill="none" stroke="${color}" stroke-width="1.75"/>`
          );
          if (p.label) {
            out.push(
              `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${Math.max(yTrigTop + 9, yHi + 9).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="600" fill="${color}" stroke="${skin.bg}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${esc(p.label)}</text>`
            );
          }
        }
      }
      rowIdx++;
    }
  }

  // Band 2: Drive Voltage V(t)
  const vPad = Math.max(4, (compiled.vMax - compiled.vMin) * 0.17);
  let yMinV = Math.min(0, compiled.vMin) - vPad;
  let yMaxV = Math.max(0, compiled.vMax) + vPad;
  if (options.ghostOverlay) {
    yMinV = Math.min(yMinV, options.ghostOverlay.vMin - vPad);
    yMaxV = Math.max(yMaxV, options.ghostOverlay.vMax + vPad);
  }
  const showGrayOverlay =
    (options.showGrayscaleOverlay ?? false) &&
    !!compiled.grayscaleTraces &&
    compiled.grayscaleTraces.length > 1;
  if (showGrayOverlay && compiled.grayscaleTraces) {
    for (const tr of compiled.grayscaleTraces) {
      for (const bp of tr.breakpoints) {
        yMinV = Math.min(yMinV, bp.v - vPad);
        yMaxV = Math.max(yMaxV, bp.v + vPad);
      }
    }
  }
  const vSpan = Math.max(1, yMaxV - yMinV);
  const yV = (v: number) => yDriveTop + 14 + ((yMaxV - v) / vSpan) * (drivePanelH - 28);

  if (showShading && compiled.mode === "pwl") {
    for (const seg of compiled.segments) {
      if (!seg.phase || seg.phase === "idle" || seg.dur_us <= 0) continue;
      const fill = skin.phaseShading[seg.phase];
      if (!fill) continue;
      const x0 = xOf(seg.tStart_us);
      const x1 = xOf(seg.tEnd_us);
      out.push(
        `<rect x="${x0.toFixed(1)}" y="${yDriveTop}" width="${Math.max(1, x1 - x0).toFixed(1)}" height="${drivePanelH}" fill="${fill}"/>`
      );
    }
  }

  const vStep = niceStep(vSpan, 4);
  const vStart = Math.ceil(yMinV / vStep) * vStep;
  for (let vv = vStart; vv <= yMaxV + 1e-9; vv += vStep) {
    const yy = yV(vv);
    const isZero = Math.abs(vv) < 1e-6;
    out.push(
      `<line x1="${padL}" y1="${yy.toFixed(1)}" x2="${padL + plotW}" y2="${yy.toFixed(1)}" stroke="${isZero ? skin.axis : skin.grid}" stroke-width="1" ${isZero ? 'stroke-dasharray="4 3"' : ""}/>`
    );
    out.push(
      `<text x="${padL - 9}" y="${(yy + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="${skin.muted}">${Number(vv.toFixed(1))}</text>`
    );
  }
  out.push(
    `<line x1="${padL}" y1="${yDriveTop + drivePanelH}" x2="${padL + plotW}" y2="${yDriveTop + drivePanelH}" stroke="${skin.grid}" stroke-width="1"/>`
  );
  const vLabel = lang === "zh" ? "驱动电压 (V)" : "Voltage (V)";
  out.push(
    `<text x="16" y="${yDriveTop + drivePanelH / 2}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${skin.ink}" transform="rotate(-90 16 ${yDriveTop + drivePanelH / 2})">${esc(vLabel)}</text>`
  );

  if (showGrayOverlay && compiled.grayscaleTraces) {
    for (const tr of compiled.grayscaleTraces) {
      if (tr.level === compiled.selectedGrayscale || tr.breakpoints.length === 0) continue;
      const gd = tr.breakpoints
        .map((bp, i) => `${i === 0 ? "M" : "L"} ${xOf(bp.t_us).toFixed(1)} ${yV(bp.v).toFixed(1)}`)
        .join(" ");
      out.push(
        `<path d="${gd}" fill="none" stroke="${skin.muted}" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.55"/>`
      );
    }
  }

  if (options.ghostOverlay) {
    const gd = options.ghostOverlay.breakpoints
      .map((bp, i) => `${i === 0 ? "M" : "L"} ${xOf(bp.t_us).toFixed(1)} ${yV(bp.v).toFixed(1)}`)
      .join(" ");
    out.push(
      `<path d="${gd}" fill="none" stroke="${skin.ghostStroke}" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.85"/>`
    );
  }

  if (options.scopeOverlay) {
    const { trace, alignment } = options.scopeOverlay;
    const pts: string[] = [];
    const stride = Math.max(1, Math.floor(trace.t_us.length / 600));
    for (let i = 0; i < trace.t_us.length; i += stride) {
      const tt = trace.t_us[i] + alignment.dt_shift_us;
      if (tt < 0 || tt > maxT) continue;
      const vv = trace.v[i] + alignment.dv_offset_v;
      pts.push(`${pts.length === 0 ? "M" : "L"} ${xOf(tt).toFixed(1)} ${yV(vv).toFixed(1)}`);
    }
    if (pts.length > 1) {
      out.push(
        `<path d="${pts.join(" ")}" fill="none" stroke="${skin.scopeStroke}" stroke-width="1.6" opacity="0.92"/>`
      );
    }
  }

  const dMain = compiled.breakpoints
    .map((bp, i) => `${i === 0 ? "M" : "L"} ${xOf(bp.t_us).toFixed(1)} ${yV(bp.v).toFixed(1)}`)
    .join(" ");
  const yZero = yV(compiled.baseline_v);
  const dArea = `${dMain} L ${xOf(compiled.duration_us).toFixed(1)} ${yZero.toFixed(1)} L ${xOf(0).toFixed(1)} ${yZero.toFixed(1)} Z`;
  out.push(`<path d="${dArea}" fill="${skin.driveFill}"/>`);
  out.push(
    `<path d="${dMain}" fill="none" stroke="${skin.driveStroke}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`
  );
  if (isTailExtended) {
    out.push(
      `<line x1="${xOf(compiled.duration_us).toFixed(1)}" y1="${yZero.toFixed(1)}" x2="${xOf(maxT).toFixed(1)}" y2="${yZero.toFixed(1)}" stroke="${skin.driveStroke}" stroke-width="1.4" stroke-dasharray="3 3" opacity="0.55"/>`
    );
  }

  if (drcErrSet.size > 0 && compiled.mode === "pwl") {
    for (const seg of compiled.segments) {
      if (!drcErrSet.has(seg.index)) continue;
      out.push(
        `<line x1="${xOf(seg.tStart_us).toFixed(1)}" y1="${yV(seg.vStart).toFixed(1)}" x2="${xOf(seg.tEnd_us).toFixed(1)}" y2="${yV(seg.vEnd).toFixed(1)}" stroke="${skin.drcError}" stroke-width="3.4" stroke-linecap="round"/>`
      );
    }
  }

  // Slope-aware direct callout labels (zero collision with vertex breakpoint nodes)
  if (showCallouts && compiled.mode === "pwl") {
    for (const seg of compiled.segments) {
      if (!seg.label) continue;
      const x0 = xOf(seg.tStart_us);
      const x1 = xOf(seg.tEnd_us);
      const y0 = yV(seg.vStart);
      const y1 = yV(seg.vEnd);
      const dv = seg.vEnd - seg.vStart;
      let lx = (x0 + x1) / 2;
      let ly = Math.min(y0, y1) - 9;
      let anchor: "middle" | "end" | "start" = "middle";

      if (dv > 4) {
        lx = (x0 + x1) / 2 - 5;
        ly = (y0 + y1) / 2 - 6;
        anchor = "end";
      } else if (dv < -4) {
        lx = (x0 + x1) / 2 + 5;
        ly = (y0 + y1) / 2 - 6;
        anchor = "start";
      }
      const clampedY = Math.max(yDriveTop + 13, Math.min(yDriveTop + drivePanelH - 8, ly));
      out.push(
        `<text x="${lx.toFixed(1)}" y="${clampedY.toFixed(1)}" text-anchor="${anchor}" font-size="10.5" font-weight="600" fill="${skin.ink}" stroke="${skin.bg}" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke">${esc(seg.label)}</text>`
      );
    }
  }

  // Compact Legend
  const hasAnyOverlay = Boolean(options.ghostOverlay || options.scopeOverlay || showGrayOverlay);
  if ((options.showLegend ?? true) && hasAnyOverlay) {
    const legendItems: Array<{ label: string; color: string; dash?: string }> = [
      { label: compiled.selectedGrayscale ? `Active ${compiled.selectedGrayscale}` : "Design", color: skin.driveStroke }
    ];
    if (showGrayOverlay) {
      legendItems.push({ label: "Other GL", color: skin.muted, dash: "3 3" });
    }
    if (options.ghostOverlay) {
      legendItems.push({ label: "Baseline A", color: skin.ghostStroke, dash: "5 4" });
    }
    if (options.scopeOverlay) {
      legendItems.push({ label: "Scope", color: skin.scopeStroke });
    }
    let lx = padL + plotW - 6;
    const ly = yDriveTop + 13;
    for (let i = legendItems.length - 1; i >= 0; i--) {
      const item = legendItems[i];
      const textW = item.label.length * 6.2 + 24;
      lx -= textW;
      out.push(
        `<line x1="${lx.toFixed(1)}" y1="${ly - 4}" x2="${(lx + 14).toFixed(1)}" y2="${ly - 4}" stroke="${item.color}" stroke-width="2" ${item.dash ? `stroke-dasharray="${item.dash}"` : ""}/>`
      );
      out.push(
        `<text x="${(lx + 18).toFixed(1)}" y="${ly}" font-size="10.5" fill="${skin.muted}" stroke="${skin.bg}" stroke-width="3" paint-order="stroke">${esc(item.label)}</text>`
      );
    }
  }

  // Band 3: Acoustic Pressure p(t) + Outflow q(t) (unclipped through settling tail)
  if (showAcoustic && sim) {
    let pMin = -sim.p_cap_v;
    let pMax = sim.p_cap_v;
    for (let i = 0; i < sim.p_v_eq.length; i++) {
      if (sim.p_v_eq[i] < pMin) pMin = sim.p_v_eq[i];
      if (sim.p_v_eq[i] > pMax) pMax = sim.p_v_eq[i];
    }
    const pPad = Math.max(3, (pMax - pMin) * 0.16);
    const pLo = pMin - pPad;
    const pHi = pMax + pPad;
    const pSpan = Math.max(1, pHi - pLo);
    const yP = (p: number) => yAcousticTop + 20 + ((pHi - p) / pSpan) * (acousticPanelH - 32);

    const pStep = niceStep(pSpan, 4);
    const pStart = Math.ceil(pLo / pStep) * pStep;
    for (let pv = pStart; pv <= pHi + 1e-9; pv += pStep) {
      const yy = yP(pv);
      const isZero = Math.abs(pv) < 1e-6;
      out.push(
        `<line x1="${padL}" y1="${yy.toFixed(1)}" x2="${padL + plotW}" y2="${yy.toFixed(1)}" stroke="${isZero ? skin.axis : skin.grid}" stroke-width="1"/>`
      );
      out.push(
        `<text x="${padL - 9}" y="${(yy + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="${skin.muted}">${Number(pv.toFixed(1))}</text>`
      );
    }

    const pLabel = lang === "zh" ? "腔内声压 (V-eq)" : "Pressure (V-eq)";
    out.push(
      `<text x="16" y="${yAcousticTop + acousticPanelH / 2}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${skin.ink}" transform="rotate(-90 16 ${yAcousticTop + acousticPanelH / 2})">${esc(pLabel)}</text>`
    );

    const yCap = yP(sim.p_cap_v);
    out.push(
      `<line x1="${padL}" y1="${yCap.toFixed(1)}" x2="${padL + plotW}" y2="${yCap.toFixed(1)}" stroke="${skin.pCapStroke}" stroke-width="1.3" stroke-dasharray="5 3"/>`
    );

    const stride = Math.max(1, Math.floor(sim.t_us.length / 550));
    const pPts: string[] = [];
    const qBaseY = yP(0);
    const qScale = sim.q_peak_proxy > 1e-6 ? (acousticPanelH * 0.34) / sim.q_peak_proxy : 0;

    // Render separate filled polygons per outflow lobe (clean multi-drop visualization!)
    const lobes: string[][] = [];
    let currentLobe: string[] = [];

    for (let i = 0; i < sim.t_us.length; i += stride) {
      if (sim.t_us[i] > maxT + 1e-9) break;
      const x = xOf(sim.t_us[i]).toFixed(1);
      pPts.push(`${pPts.length === 0 ? "M" : "L"} ${x} ${yP(sim.p_v_eq[i]).toFixed(1)}`);
      if (sim.q_proxy[i] > 0 && qScale > 0) {
        currentLobe.push(`${x},${(qBaseY - sim.q_proxy[i] * qScale).toFixed(1)}`);
      } else if (currentLobe.length > 0) {
        lobes.push(currentLobe);
        currentLobe = [];
      }
    }
    if (currentLobe.length > 0) {
      lobes.push(currentLobe);
    }

    for (const lobe of lobes) {
      if (lobe.length < 2) continue;
      const firstX = lobe[0].split(",")[0];
      const lastX = lobe[lobe.length - 1].split(",")[0];
      out.push(
        `<polygon points="${firstX},${qBaseY.toFixed(1)} ${lobe.join(" ")} ${lastX},${qBaseY.toFixed(1)}" fill="${skin.outflowFill}"/>`
      );
    }
    if (pPts.length > 1) {
      out.push(
        `<path d="${pPts.join(" ")}" fill="none" stroke="${skin.pressureStroke}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" ${skin.dashPressure ? `stroke-dasharray="${skin.dashPressure}"` : ""}/>`
      );
    }

    out.push(
      `<text x="${padL + plotW - 6}" y="${Math.max(yAcousticTop + 24, yCap - 5).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="600" fill="${skin.pCapStroke}" stroke="${skin.bg}" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke">P<tspan dy="2.5" font-size="8.5">cap</tspan><tspan dy="-2.5"> = ${sim.p_cap_v.toFixed(1)} V</tspan></text>`
    );

    const lobeTag =
      sim.subdrop_count > 1
        ? lang === "zh"
          ? ` (${sim.subdrop_count} 瓣)`
          : ` (${sim.subdrop_count} lobes)`
        : "";
    const statText =
      lang === "zh"
        ? `墨滴 ${sim.drop_vol_pl.toFixed(2)} pL${lobeTag} · 峰值 ${sim.p_peak_v_eq.toFixed(1)} V · 余震 ${sim.residual_rms_v_eq.toFixed(2)} V RMS`
        : `Drop ${sim.drop_vol_pl.toFixed(2)} pL${lobeTag} · Peak ${sim.p_peak_v_eq.toFixed(1)} V · Residual ${sim.residual_rms_v_eq.toFixed(2)} V RMS`;
    out.push(
      `<text x="${padL + 2}" y="${yAcousticTop + 12}" font-size="11" fill="${skin.muted}" stroke="${skin.bg}" stroke-width="3" paint-order="stroke">${esc(statText)}</text>`
    );
  }

  out.push(`</svg>`);
  return out.join("\n");
}
