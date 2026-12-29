import { validatePluginPack, type InkWavePluginPack } from "@inkwave/core";

declare global {
  interface Window {
    __INKWAVE_PLUGIN_PACKS__?: unknown[];
  }
}

export interface PluginLoadResult {
  packs: InkWavePluginPack[];
  errors: string[];
}

/**
 * Restricts remote plugin-pack URLs strictly to same-origin relative paths (/...)
 * or explicit localhost / 127.0.0.1 loopback endpoints.
 */
export function isAllowedPluginPackUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return !trimmed.includes("..");
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  } catch {
    return false;
  }
}

export function extractPluginPackUrlFromSearch(search: string): string | null {
  if (!search) return null;
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const candidate = params.get("pluginPack");
  if (!candidate) return null;
  return isAllowedPluginPackUrl(candidate) ? candidate.trim() : null;
}

export function parseAndValidatePluginPackText(text: string): {
  ok: boolean;
  pack?: InkWavePluginPack;
  errors: string[];
} {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return {
      ok: false,
      errors: [`Invalid plugin pack JSON: ${err instanceof Error ? err.message : String(err)}`]
    };
  }
  return validatePluginPack(raw);
}

/**
 * Returns concise, non-sensitive capability tags for UI banners without exposing
 * any raw private model coefficients or operating points.
 */
export function summarizePluginPackCapabilities(pack: InkWavePluginPack): string[] {
  const caps: string[] = [];
  if (pack.headProfiles && pack.headProfiles.length > 0) {
    caps.push(`${pack.headProfiles.length} ${pack.headProfiles.length === 1 ? "profile" : "profiles"}`);
  }
  if (pack.headProfileOverrides && pack.headProfileOverrides.length > 0) {
    caps.push(
      `${pack.headProfileOverrides.length} ${pack.headProfileOverrides.length === 1 ? "profile override" : "profile overrides"}`
    );
  }
  if (pack.presets && pack.presets.length > 0) {
    caps.push(`${pack.presets.length} ${pack.presets.length === 1 ? "preset" : "presets"}`);
  }
  if (pack.calibrationDatasets && pack.calibrationDatasets.length > 0) {
    const freqCount = pack.calibrationDatasets.filter((d) => d.kind === "frequency-response").length;
    const timeCount = pack.calibrationDatasets.length - freqCount;
    if (timeCount > 0) caps.push(`${timeCount} time-cal`);
    if (freqCount > 0) caps.push(`${freqCount} freq-cal`);
  }
  if (pack.crosstalkOverrides && pack.crosstalkOverrides.length > 0) {
    caps.push("crosstalk");
  }
  if (pack.meniscusLatencyOverrides && pack.meniscusLatencyOverrides.length > 0) {
    caps.push("latency");
  }
  if (pack.frequencyResponsePriors && pack.frequencyResponsePriors.length > 0) {
    caps.push("f_H/Q priors");
  }
  if (pack.fluidicsOverrides && pack.fluidicsOverrides.length > 0) {
    caps.push("fluidics window");
  }
  if (pack.drcRules && pack.drcRules.length > 0) {
    caps.push(`${pack.drcRules.length} DRC`);
  }
  return caps;
}

async function fetchValidatedPack(
  url: string,
  fetchFn: typeof fetch
): Promise<{ pack?: InkWavePluginPack; error?: string }> {
  if (!isAllowedPluginPackUrl(url)) {
    return { error: `Blocked disallowed pluginPack URL '${url}' (only relative /... or localhost allowed)` };
  }
  try {
    const resp = await fetchFn(url, { cache: "no-store" });
    if (!resp.ok) {
      return { error: `Plugin pack endpoint '${url}' returned HTTP ${resp.status}` };
    }
    const text = await resp.text();
    const res = parseAndValidatePluginPackText(text);
    if (!res.ok || !res.pack) {
      return { error: `Invalid plugin pack from '${url}': ${res.errors.join("; ")}` };
    }
    return { pack: res.pack };
  } catch (err) {
    return {
      error: `Failed to fetch plugin pack '${url}': ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

export interface StartupPluginLoadOptions {
  globalPacks?: unknown[];
  envEndpoint?: string;
  search?: string;
  fetchFn?: typeof fetch;
}

/**
 * Loads runtime plugin packs cleanly from:
 *   (a) window.__INKWAVE_PLUGIN_PACKS__
 *   (b) import.meta.env.VITE_PLUGIN_PACK_ENDPOINT (e.g. /__inkwave_plugin_pack.json)
 *   (c) URL query ?pluginPack=<relative-or-localhost-url>
 */
export async function loadStartupPluginPacks(
  options: StartupPluginLoadOptions = {}
): Promise<PluginLoadResult> {
  const packs: InkWavePluginPack[] = [];
  const errors: string[] = [];
  const seenIds = new Set<string>();

  const pushPack = (pack: InkWavePluginPack) => {
    if (seenIds.has(pack.id)) return;
    seenIds.add(pack.id);
    packs.push(pack);
  };

  // (a) Global pre-injected array
  const globalCandidates =
    options.globalPacks ??
    (typeof window !== "undefined" && Array.isArray(window.__INKWAVE_PLUGIN_PACKS__)
      ? window.__INKWAVE_PLUGIN_PACKS__
      : []);

  for (const candidate of globalCandidates) {
    const check = validatePluginPack(candidate);
    if (check.ok && check.pack) {
      pushPack(check.pack);
    } else {
      errors.push(`Invalid global plugin pack: ${check.errors.join("; ")}`);
    }
  }

  const fetchFn = options.fetchFn ?? (typeof fetch === "function" ? fetch : undefined);

  // (b) Build/dev-time Vite endpoint (e.g. VITE_PLUGIN_PACK_ENDPOINT=/__inkwave_plugin_pack.json)
  const envEndpoint =
    options.envEndpoint !== undefined
      ? options.envEndpoint
      : ((import.meta as unknown as { env?: Record<string, string | undefined> }).env
          ?.VITE_PLUGIN_PACK_ENDPOINT ?? "");

  if (envEndpoint && fetchFn) {
    const loaded = await fetchValidatedPack(envEndpoint, fetchFn);
    if (loaded.pack) pushPack(loaded.pack);
    else if (loaded.error) errors.push(loaded.error);
  }

  // (c) URL query ?pluginPack=<url>
  const search =
    options.search !== undefined
      ? options.search
      : typeof window !== "undefined"
        ? window.location.search
        : "";
  const rawQueryParam = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).get(
    "pluginPack"
  );
  if (rawQueryParam && fetchFn) {
    if (!isAllowedPluginPackUrl(rawQueryParam)) {
      errors.push(
        `Blocked disallowed pluginPack URL '${rawQueryParam}' (only relative /... or localhost allowed)`
      );
    } else if (rawQueryParam.trim() !== envEndpoint.trim()) {
      const loaded = await fetchValidatedPack(rawQueryParam.trim(), fetchFn);
      if (loaded.pack) pushPack(loaded.pack);
      else if (loaded.error) errors.push(loaded.error);
    }
  }

  return { packs, errors };
}
