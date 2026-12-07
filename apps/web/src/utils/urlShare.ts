import LZString from "lz-string";

export function encodeStateToHash(json5Text: string): string {
  const compressed = LZString.compressToEncodedURIComponent(json5Text);
  return `#w=${compressed}`;
}

export function decodeStateFromHash(hash: string): string | null {
  if (!hash.startsWith("#w=")) return null;
  const payload = hash.slice(3);
  if (!payload) return null;
  try {
    return LZString.decompressFromEncodedURIComponent(payload);
  } catch {
    return null;
  }
}
