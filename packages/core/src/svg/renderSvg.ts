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

/**
 * Subtractive SVG waveform renderer aligned with google-gemini/demolab `research-visuals`:
 * - Uniform flat ground, zero panel boxes, zero gradients, zero raw underscore slugs
 * - Band-scoped quiet hairlines that never cut across inter-panel whitespace
 * - Plain sans-serif with tabular numerals (`tabular-nums`) and solid ground halos
 */
export function renderWaveformSvg(
  compiled: CompiledWaveform,
  sim?: SimulationResult | null,
  options: RenderOptions = {}
): string {
  const skin = SVG_SKINS[options.skin ?? "nature-light"];
  const lang = options.lang ?? "en";
  const W = options.width ?? 860;
  const padL = 82;
  const padR = 28;
  const plotW = W - padL - padR;

  const hasSharedTracks = compiled.mode === "shared-wall" && !!compiled.sharedWall;
  const hasTriggers = (options.showTriggers ?? true) && (hasSharedTracks || compiled.triggers.length > 0);
  const showAcoustic = (options.showAcoustic ?? true) && !!sim;
  const showCallouts = options.showCallouts ?? true;
  const showShading = options.showPhaseShading ?? true;
  const drcErrSet = new Set(options.drcErrorSegments ?? []);

  const triggerRowH = 26;
  const triggerCount =
    (hasSharedTracks ? 3 : 0) + (options.showTriggers !== false ? compiled.triggers.length : 0);
  const triggerPanelH = hasTriggers && triggerCount > 0 ? triggerCount * triggerRowH + 14 : 0;
  const drivePanelH = 200;
  const acousticPanelH = showAcoustic ? 170 : 0;
  const gap = 18;
  const topHeaderH = 44;
  const bottomAxisH = 38;

  const yTrigTop = topHeaderH;
  const yDriveTop = yTrigTop + (triggerPanelH > 0 ? triggerPanelH + gap : 0);
  const yAcousticTop = yDriveTop + drivePanelH + (acousticPanelH > 0 ? gap : 0);
  const totalH =
    yDriveTop + drivePanelH + (acousticPanelH > 0 ? gap + acousticPanelH : 0) + bottomAxisH;

  const maxT = Math.max(compiled.duration_us, 0.1);
  const xOf = (t_us: number) => padL + (Math.max(0, Math.min(maxT * 1.05, t_us)) / maxT) * plotW;

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${totalH}" viewBox="0 0 ${W} ${totalH}" font-family="DM Sans, -apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, sans-serif">`
  );
  out.push(`<style>text { font-variant-numeric: tabular-nums; }</style>`);
  out.push(`<rect x="0" y="0" width="${W}" height="${totalH}" fill="${skin.bg}"/>`);

  // Single declarative heading + concise tabular summary (plain sans-serif, zero raw slugs)
  const titleText = options.titleOverride ?? compiled.name;
  const subLabel =
    compiled.mode === "shared-wall" && compiled.sharedWall
      ? `Shared-wall · SClk ${compiled.sharedWall.sclk_ns} ns · ${compiled.sharedWall.drive_v} V`
      : `PWL · ${compiled.duration_us.toFixed(2)} µs · ${compiled.vMin.toFixed(1)} to ${compiled.vMax.toFixed(1)} V`;
  out.push(
    `<text x="${padL}" y="25" font-size="14.5" font-weight="700" letter-spacing="-0.02em" fill="${skin.ink}">${esc(titleText)}</text>`
  );
  out.push(
    `<text x="${W - padR}" y="25" text-anchor="end" font-size="12" fill="${skin.muted}">${esc(subLabel)}</text>`
  );

  // Band-scoped vertical X hairlines (never cutting across inter-panel whitespace)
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
    // Crisp tick mark on bottom time axis
    out.push(
      `<line x1="${x}" y1="${yGridBottom}" x2="${x}" y2="${yGridBottom + 4}" stroke="${skin.axis}" stroke-width="1"/>`
    );
    out.push(
      `<text x="${x}" y="${yGridBottom + 17}" text-anchor="middle" font-size="11.5" fill="${skin.muted}">${Number(t.toFixed(2))}</text>`
    );
  }
  // Shared bottom time axis baseline
  out.push(
    `<line x1="${padL}" y1="${yGridBottom}" x2="${padL + plotW}" y2="${yGridBottom}" stroke="${skin.axis}" stroke-width="1"/>`
  );
  const xLabel = lang === "zh" ? "时间 (µs)" : "Time (µs)";
  out.push(
    `<text x="${padL + plotW / 2}" y="${totalH - 5}" text-anchor="middle" font-size="12" font-weight="600" fill="${skin.muted}">${esc(xLabel)}</text>`
  );

  // Band 1: Digital Triggers & Shared-Wall Switch Tracks (unboxed, separated by quiet baseline)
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
        const ry = yTrigTop + 8 + rowIdx * triggerRowH;
        const yLo = ry + 18;
        const yHi = ry + 4;
        out.push(
          `<text x="${padL - 10}" y="${ry + 15}" text-anchor="end" font-size="11" font-weight="500" fill="${skin.muted}">${esc(tr.name)}</text>`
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
        out.push(`<path d="${d}" fill="none" stroke="${tr.color}" stroke-width="1.75"/>`);
        rowIdx++;
      }
    }

    for (const lane of compiled.triggers) {
      const ry = yTrigTop + 8 + rowIdx * triggerRowH;
      const yLo = ry + 18;
      const yHi = ry + 4;
      out.push(
        `<text x="${padL - 10}" y="${ry + 15}" text-anchor="end" font-size="11" font-weight="500" fill="${skin.muted}">${esc(lane.name)}</text>`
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
              `<text x="${(x0 + w / 2).toFixed(1)}" y="${ry + 15}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${skin.ink}">${esc(seg.label)}</text>`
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
            `<path d="M ${x0.toFixed(1)} ${yLo} V ${yHi} H ${x1.toFixed(1)} V ${yLo}" fill="none" stroke="${color}" stroke-width="1.8"/>`
          );
          if (p.label) {
            out.push(
              `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${Math.max(yTrigTop + 10, yHi + 9).toFixed(1)}" text-anchor="start" dx="4" font-size="10.5" font-weight="600" fill="${color}" stroke="${skin.bg}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${esc(p.label)}</text>`
            );
          }
        }
      }
      rowIdx++;
    }
  }

  // Band 2: Drive Voltage V(t) (unboxed open axes on seamless flat ground)
  const vPad = Math.max(4, (compiled.vMax - compiled.vMin) * 0.16);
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

  // Subtle phase shading in PWL mode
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

  // Horizontal voltage hairlines
  const vStep = niceStep(vSpan, 4);
  const vStart = Math.ceil(yMinV / vStep) * vStep;
  for (let vv = vStart; vv <= yMaxV + 1e-9; vv += vStep) {
    const yy = yV(vv);
    const isZero = Math.abs(vv) < 1e-6;
    out.push(
      `<line x1="${padL}" y1="${yy.toFixed(1)}" x2="${padL + plotW}" y2="${yy.toFixed(1)}" stroke="${isZero ? skin.axis : skin.grid}" stroke-width="1" ${isZero ? 'stroke-dasharray="4 3"' : ""}/>`
    );
    out.push(
      `<text x="${padL - 10}" y="${(yy + 4).toFixed(1)}" text-anchor="end" font-size="11.5" fill="${skin.muted}">${Number(vv.toFixed(1))}</text>`
    );
  }
  out.push(
    `<line x1="${padL}" y1="${yDriveTop + drivePanelH}" x2="${padL + plotW}" y2="${yDriveTop + drivePanelH}" stroke="${skin.grid}" stroke-width="1"/>`
  );
  const vLabel = lang === "zh" ? "驱动电压 (V)" : "Voltage (V)";
  out.push(
    `<text x="18" y="${yDriveTop + drivePanelH / 2}" text-anchor="middle" font-size="12" font-weight="600" fill="${skin.ink}" transform="rotate(-90 18 ${yDriveTop + drivePanelH / 2})">${esc(vLabel)}</text>`
  );

  // Grayscale multi-level overlay (non-selected levels)
  if (showGrayOverlay && compiled.grayscaleTraces) {
    for (const tr of compiled.grayscaleTraces) {
      if (tr.level === compiled.selectedGrayscale || tr.breakpoints.length === 0) continue;
      const gd = tr.breakpoints
        .map((bp, i) => `${i === 0 ? "M" : "L"} ${xOf(bp.t_us).toFixed(1)} ${yV(bp.v).toFixed(1)}`)
        .join(" ");
      out.push(
        `<path d="${gd}" fill="none" stroke="${skin.muted}" stroke-width="1.25" stroke-dasharray="3 3" opacity="0.55"/>`
      );
    }
  }

  // A/B Ghost Overlay
  if (options.ghostOverlay) {
    const gd = options.ghostOverlay.breakpoints
      .map((bp, i) => `${i === 0 ? "M" : "L"} ${xOf(bp.t_us).toFixed(1)} ${yV(bp.v).toFixed(1)}`)
      .join(" ");
    out.push(
      `<path d="${gd}" fill="none" stroke="${skin.ghostStroke}" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.85"/>`
    );
  }

  // Scope CSV Overlay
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

  // Main drive waveform path (flat subtle fill, crisp 2.25px signal stroke)
  const dMain = compiled.breakpoints
    .map((bp, i) => `${i === 0 ? "M" : "L"} ${xOf(bp.t_us).toFixed(1)} ${yV(bp.v).toFixed(1)}`)
    .join(" ");
  const yZero = yV(compiled.baseline_v);
  const dArea = `${dMain} L ${xOf(maxT).toFixed(1)} ${yZero.toFixed(1)} L ${xOf(0).toFixed(1)} ${yZero.toFixed(1)} Z`;
  out.push(`<path d="${dArea}" fill="${skin.driveFill}"/>`);
  out.push(
    `<path d="${dMain}" fill="none" stroke="${skin.driveStroke}" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round"/>`
  );

  // Highlight DRC-violating segments
  if (drcErrSet.size > 0 && compiled.mode === "pwl") {
    for (const seg of compiled.segments) {
      if (!drcErrSet.has(seg.index)) continue;
      out.push(
        `<line x1="${xOf(seg.tStart_us).toFixed(1)}" y1="${yV(seg.vStart).toFixed(1)}" x2="${xOf(seg.tEnd_us).toFixed(1)}" y2="${yV(seg.vEnd).toFixed(1)}" stroke="${skin.drcError}" stroke-width="3.5" stroke-linecap="round"/>`
      );
    }
  }

  // Direct callout labels on PWL segments with solid flat-ground halo
  if (showCallouts && compiled.mode === "pwl") {
    for (const seg of compiled.segments) {
      if (!seg.label) continue;
      const xm = (xOf(seg.tStart_us) + xOf(seg.tEnd_us)) / 2;
      const yTopPt = Math.min(yV(seg.vStart), yV(seg.vEnd));
      const isSteep = Math.abs(seg.vEnd - seg.vStart) > 4;
      const rawY = isSteep ? yTopPt - 6 : (yV(seg.vStart) + yV(seg.vEnd)) / 2 - 9;
      const ym = Math.max(yDriveTop + 14, Math.min(yDriveTop + drivePanelH - 8, rawY));
      out.push(
        `<text x="${xm.toFixed(1)}" y="${ym.toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="${skin.ink}" stroke="${skin.bg}" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke">${esc(seg.label)}</text>`
      );
    }
  }

  // Compact Legend when any overlay is active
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
    const ly = yDriveTop + 14;
    for (let i = legendItems.length - 1; i >= 0; i--) {
      const item = legendItems[i];
      const textW = item.label.length * 6.4 + 24;
      lx -= textW;
      out.push(
        `<line x1="${lx.toFixed(1)}" y1="${ly - 4}" x2="${(lx + 14).toFixed(1)}" y2="${ly - 4}" stroke="${item.color}" stroke-width="2" ${item.dash ? `stroke-dasharray="${item.dash}"` : ""}/>`
      );
      out.push(
        `<text x="${(lx + 18).toFixed(1)}" y="${ly}" font-size="11" fill="${skin.muted}" stroke="${skin.bg}" stroke-width="3" paint-order="stroke">${esc(item.label)}</text>`
      );
    }
  }

  // Band 3: Acoustic Pressure p(t) + Outflow q(t) (unboxed open axes, proper subscripts, zero raw slugs)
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
    const yP = (p: number) => yAcousticTop + 22 + ((pHi - p) / pSpan) * (acousticPanelH - 36);

    const pStep = niceStep(pSpan, 4);
    const pStart = Math.ceil(pLo / pStep) * pStep;
    for (let pv = pStart; pv <= pHi + 1e-9; pv += pStep) {
      const yy = yP(pv);
      const isZero = Math.abs(pv) < 1e-6;
      out.push(
        `<line x1="${padL}" y1="${yy.toFixed(1)}" x2="${padL + plotW}" y2="${yy.toFixed(1)}" stroke="${isZero ? skin.axis : skin.grid}" stroke-width="1"/>`
      );
      out.push(
        `<text x="${padL - 10}" y="${(yy + 4).toFixed(1)}" text-anchor="end" font-size="11.5" fill="${skin.muted}">${Number(pv.toFixed(1))}</text>`
      );
    }

    const pLabel = lang === "zh" ? "腔内声压 (V-eq)" : "Pressure (V-eq)";
    out.push(
      `<text x="18" y="${yAcousticTop + acousticPanelH / 2}" text-anchor="middle" font-size="12" font-weight="600" fill="${skin.ink}" transform="rotate(-90 18 ${yAcousticTop + acousticPanelH / 2})">${esc(pLabel)}</text>`
    );

    // Capillary threshold line P_cap
    const yCap = yP(sim.p_cap_v);
    out.push(
      `<line x1="${padL}" y1="${yCap.toFixed(1)}" x2="${padL + plotW}" y2="${yCap.toFixed(1)}" stroke="${skin.pCapStroke}" stroke-width="1.35" stroke-dasharray="5 3"/>`
    );

    // Downsample p(t) and q(t) cleanly
    const stride = Math.max(1, Math.floor(sim.t_us.length / 500));
    const pPts: string[] = [];
    const qPts: string[] = [];
    const qBaseY = yP(0);
    const qScale = sim.q_peak_proxy > 1e-6 ? ((acousticPanelH * 0.34) / sim.q_peak_proxy) : 0;

    for (let i = 0; i < sim.t_us.length; i += stride) {
      if (sim.t_us[i] > maxT) break;
      const x = xOf(sim.t_us[i]).toFixed(1);
      pPts.push(`${pPts.length === 0 ? "M" : "L"} ${x} ${yP(sim.p_v_eq[i]).toFixed(1)}`);
      if (sim.q_proxy[i] > 0 && qScale > 0) {
        qPts.push(`${x},${(qBaseY - sim.q_proxy[i] * qScale).toFixed(1)}`);
      }
    }

    if (qPts.length > 1) {
      const firstX = qPts[0].split(",")[0];
      const lastX = qPts[qPts.length - 1].split(",")[0];
      out.push(
        `<polygon points="${firstX},${qBaseY.toFixed(1)} ${qPts.join(" ")} ${lastX},${qBaseY.toFixed(1)}" fill="${skin.outflowFill}"/>`
      );
    }
    if (pPts.length > 1) {
      out.push(
        `<path d="${pPts.join(" ")}" fill="none" stroke="${skin.pressureStroke}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" ${skin.dashPressure ? `stroke-dasharray="${skin.dashPressure}"` : ""}/>`
      );
    }

    // Proper subscript label P_cap drawn over curve with solid ground halo
    out.push(
      `<text x="${padL + plotW - 6}" y="${Math.max(yAcousticTop + 26, yCap - 5).toFixed(1)}" text-anchor="end" font-size="11" font-weight="600" fill="${skin.pCapStroke}" stroke="${skin.bg}" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke">P<tspan dy="2.5" font-size="8.5">cap</tspan><tspan dy="-2.5"> = ${sim.p_cap_v.toFixed(1)} V</tspan></text>`
    );

    // Clean literal metrics line (zero raw variable underscore slugs)
    const statText =
      lang === "zh"
        ? `墨滴 ${sim.drop_vol_pl.toFixed(2)} pL · 峰值 ${sim.p_peak_v_eq.toFixed(1)} V · 余震 ${sim.residual_rms_v_eq.toFixed(2)} V RMS`
        : `Drop ${sim.drop_vol_pl.toFixed(2)} pL · Peak ${sim.p_peak_v_eq.toFixed(1)} V · Residual ${sim.residual_rms_v_eq.toFixed(2)} V RMS`;
    out.push(
      `<text x="${padL + 2}" y="${yAcousticTop + 13}" font-size="11.5" fill="${skin.muted}" stroke="${skin.bg}" stroke-width="3" paint-order="stroke">${esc(statText)}</text>`
    );
  }

  out.push(`</svg>`);
  return out.join("\n");
}
