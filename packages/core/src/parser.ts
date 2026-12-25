import JSON5 from "json5";
import { parseBitTrack } from "./compiler.js";
import type { InkWaveDocument } from "./types.js";

export interface ParseResult {
  ok: boolean;
  doc?: InkWaveDocument;
  errors: string[];
}

export function parseInkWaveJson5(source: string): ParseResult {
  if (!source || !source.trim()) {
    return { ok: false, errors: ["Empty JSON5 document"] };
  }
  let raw: unknown;
  try {
    raw = JSON5.parse(source);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, errors: [`JSON5 syntax error: ${msg}`] };
  }
  return validateDocument(raw);
}

function validateBitTrackField(
  val: unknown,
  pathLabel: string,
  errors: string[]
): number | null {
  if (typeof val !== "string" && !Array.isArray(val)) {
    errors.push(`'${pathLabel}' must be a string or bit array`);
    return null;
  }
  try {
    const bits = parseBitTrack(val as string | number[]);
    if (bits.length === 0) {
      errors.push(`'${pathLabel}' must contain at least 1 sample`);
      return 0;
    }
    return bits.length;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errors.push(`'${pathLabel}': ${msg}`);
    return null;
  }
}

export function validateDocument(raw: unknown): ParseResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["Root value must be an object"] };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.name !== "string" || obj.name.trim().length === 0) {
    errors.push("Missing or empty 'name' string");
  }
  if (obj.mode !== "pwl" && obj.mode !== "shared-wall") {
    errors.push("'mode' must be 'pwl' or 'shared-wall'");
  }
  if (obj.mode === "pwl") {
    const pwl = obj.pwl as Record<string, unknown> | undefined;
    if (!pwl || typeof pwl !== "object") {
      errors.push("Missing 'pwl' object for mode='pwl'");
    } else if (!Array.isArray(pwl.segments) || pwl.segments.length === 0) {
      errors.push("'pwl.segments' must be a non-empty array");
    } else {
      pwl.segments.forEach((seg, idx) => {
        if (!seg || typeof seg !== "object") {
          errors.push(`pwl.segments[${idx}] must be an object`);
          return;
        }
        const s = seg as Record<string, unknown>;
        if (s.kind !== "ramp" && s.kind !== "hold" && s.kind !== "step") {
          errors.push(`pwl.segments[${idx}].kind must be 'ramp' | 'hold' | 'step'`);
        }
        if (typeof s.to_v !== "number" || !Number.isFinite(s.to_v)) {
          errors.push(`pwl.segments[${idx}].to_v must be a finite number`);
        }
        if (s.kind !== "step") {
          const hasDur = typeof s.dur_us === "number" && Number.isFinite(s.dur_us);
          const hasSlew = typeof s.slew_v_per_us === "number" && Number.isFinite(s.slew_v_per_us);
          if (!hasDur && !hasSlew) {
            errors.push(`pwl.segments[${idx}] requires dur_us or slew_v_per_us`);
          }
          if (hasDur && (s.dur_us as number) < 0) {
            errors.push(`pwl.segments[${idx}].dur_us must be >= 0`);
          }
          if (!hasDur && hasSlew && Math.abs(s.slew_v_per_us as number) < 1e-9) {
            errors.push(`pwl.segments[${idx}].slew_v_per_us must be non-zero`);
          }
        }
      });
    }
  }
  if (obj.mode === "shared-wall") {
    const sw = obj.sharedWall as Record<string, unknown> | undefined;
    if (!sw || typeof sw !== "object") {
      errors.push("Missing 'sharedWall' object for mode='shared-wall'");
    } else {
      if (typeof sw.sclk_ns !== "number" || !Number.isFinite(sw.sclk_ns) || sw.sclk_ns <= 0) {
        errors.push("'sharedWall.sclk_ns' must be > 0");
      }
      if (typeof sw.drive_v !== "number" || !Number.isFinite(sw.drive_v) || sw.drive_v <= 0) {
        errors.push("'sharedWall.drive_v' must be > 0");
      }
      if (
        sw.alignment !== undefined &&
        sw.alignment !== "right-aligned" &&
        sw.alignment !== "left-aligned"
      ) {
        errors.push("'sharedWall.alignment' must be 'right-aligned' or 'left-aligned'");
      }
      const tracks = sw.tracks as Record<string, unknown> | undefined;
      if (!tracks || typeof tracks !== "object") {
        errors.push("Missing 'sharedWall.tracks'");
      } else {
        const lenOn = validateBitTrackField(tracks.activeOn, "sharedWall.tracks.activeOn", errors);
        const lenOff = validateBitTrackField(tracks.activeOff, "sharedWall.tracks.activeOff", errors);
        const lenInact = validateBitTrackField(tracks.inactive, "sharedWall.tracks.inactive", errors);
        if (
          lenOn !== null &&
          lenOff !== null &&
          lenInact !== null &&
          (lenOn !== lenOff || lenOn !== lenInact)
        ) {
          errors.push(
            `Shared-wall track length mismatch: activeOn=${lenOn}, activeOff=${lenOff}, inactive=${lenInact}`
          );
        }
      }
    }

    const gs = obj.grayscale as Record<string, unknown> | undefined;
    if (gs && typeof gs === "object" && Array.isArray(gs.slots)) {
      gs.slots.forEach((slotRaw, idx) => {
        if (!slotRaw || typeof slotRaw !== "object") return;
        const slot = slotRaw as Record<string, unknown>;
        if (slot.activeOn !== undefined || slot.activeOff !== undefined || slot.inactive !== undefined) {
          const lOn = validateBitTrackField(slot.activeOn, `grayscale.slots[${idx}].activeOn`, errors);
          const lOff = validateBitTrackField(slot.activeOff, `grayscale.slots[${idx}].activeOff`, errors);
          const lIn = validateBitTrackField(slot.inactive, `grayscale.slots[${idx}].inactive`, errors);
          if (lOn !== null && lOff !== null && lIn !== null && (lOn !== lOff || lOn !== lIn)) {
            errors.push(
              `grayscale.slots[${idx}] track length mismatch: activeOn=${lOn}, activeOff=${lOff}, inactive=${lIn}`
            );
          }
        }
      });
    }
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, doc: obj as unknown as InkWaveDocument, errors: [] };
}

export function serializeInkWaveJson5(doc: InkWaveDocument): string {
  return JSON.stringify(doc, null, 2);
}

/**
 * Comment-preserving numeric patcher for JSON5 text.
 * Locates a numeric value inside `segments[segIdx].<field>` or top-level `<section>.<field>`
 * while skipping comments and string literals, falling back to full serialization if unsafe.
 */
export function patchJson5Number(
  source: string,
  target:
    | { kind: "segment"; index: number; field: "to_v" | "dur_us" | "slew_v_per_us"; value: number }
    | { kind: "path"; path: [string, string]; value: number },
  fallbackDoc?: InkWaveDocument
): string {
  const formatted = Number(target.value.toFixed(4)).toString();
  const span =
    target.kind === "segment"
      ? findSegmentFieldNumberSpan(source, target.index, target.field)
      : findNestedFieldNumberSpan(source, target.path[0], target.path[1]);

  if (span) {
    const candidate = source.slice(0, span[0]) + formatted + source.slice(span[1]);
    try {
      JSON5.parse(candidate);
      return candidate;
    } catch {
      // fall through
    }
  }
  if (fallbackDoc) {
    return serializeInkWaveJson5(fallbackDoc);
  }
  return source;
}

interface Token {
  type: "ident" | "string" | "number" | "punct";
  value: string;
  start: number;
  end: number;
}

function tokenizeJson5(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      i += 2;
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i++;
      let val = "";
      while (i < n && src[i] !== quote) {
        if (src[i] === "\\") {
          i++;
          if (i < n) val += src[i++];
        } else {
          val += src[i++];
        }
      }
      i++;
      tokens.push({ type: "string", value: val, start, end: i });
      continue;
    }
    if ("{}[]:,".includes(ch)) {
      tokens.push({ type: "punct", value: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    const numMatch = src.slice(i).match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
    if (numMatch) {
      const raw = numMatch[0];
      tokens.push({ type: "number", value: raw, start: i, end: i + raw.length });
      i += raw.length;
      continue;
    }
    const idMatch = src.slice(i).match(/^[A-Za-z_$][A-Za-z0-9_$]*/);
    if (idMatch) {
      const raw = idMatch[0];
      tokens.push({ type: "ident", value: raw, start: i, end: i + raw.length });
      i += raw.length;
      continue;
    }
    i++;
  }
  return tokens;
}

function findSegmentFieldNumberSpan(
  src: string,
  segIndex: number,
  field: string
): [number, number] | null {
  const tokens = tokenizeJson5(src);
  for (let i = 0; i < tokens.length - 2; i++) {
    const t = tokens[i];
    if ((t.type === "ident" || t.type === "string") && t.value === "segments") {
      if (tokens[i + 1]?.value === ":" && tokens[i + 2]?.value === "[") {
        let idx = 0;
        let depth = 0;
        let inSegObj = false;
        let segObjStart = -1;
        for (let j = i + 3; j < tokens.length; j++) {
          const tk = tokens[j];
          if (tk.value === "[") depth++;
          else if (tk.value === "]") {
            if (depth === 0) break;
            depth--;
          } else if (tk.value === "{" && depth === 0 && !inSegObj) {
            inSegObj = true;
            segObjStart = j;
          } else if (tk.value === "}" && depth === 0 && inSegObj) {
            if (idx === segIndex) {
              for (let k = segObjStart + 1; k < j - 1; k++) {
                const keyTk = tokens[k];
                if (
                  (keyTk.type === "ident" || keyTk.type === "string") &&
                  keyTk.value === field &&
                  tokens[k + 1]?.value === ":" &&
                  tokens[k + 2]?.type === "number"
                ) {
                  return [tokens[k + 2].start, tokens[k + 2].end];
                }
              }
              return null;
            }
            idx++;
            inSegObj = false;
          }
        }
      }
    }
  }
  return null;
}

function findNestedFieldNumberSpan(
  src: string,
  section: string,
  field: string
): [number, number] | null {
  const tokens = tokenizeJson5(src);
  for (let i = 0; i < tokens.length - 3; i++) {
    const t = tokens[i];
    if ((t.type === "ident" || t.type === "string") && t.value === section) {
      if (tokens[i + 1]?.value === ":" && tokens[i + 2]?.value === "{") {
        let depth = 1;
        for (let j = i + 3; j < tokens.length && depth > 0; j++) {
          const tk = tokens[j];
          if (tk.value === "{") depth++;
          else if (tk.value === "}") depth--;
          else if (
            depth === 1 &&
            (tk.type === "ident" || tk.type === "string") &&
            tk.value === field &&
            tokens[j + 1]?.value === ":" &&
            tokens[j + 2]?.type === "number"
          ) {
            return [tokens[j + 2].start, tokens[j + 2].end];
          }
        }
      }
    }
  }
  return null;
}
