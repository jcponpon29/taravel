/**
 * Pure UTF-8 chunking and key-sanitization helpers for expo-secure-store,
 * which enforces a 2048-byte per-value limit on iOS/Android.
 */
export const DEFAULT_MAX_CHUNK_BYTES = 1800;

export function sanitizeSecureStoreKey(key: string): string {
  const sanitized = key.replace(/[^a-zA-Z0-9._-]/g, '_');
  return sanitized.length > 0 ? sanitized : 'taravel_key';
}

export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function splitIntoUtf8Chunks(
  value: string,
  maxBytes = DEFAULT_MAX_CHUNK_BYTES
): string[] {
  if (value.length === 0 || utf8ByteLength(value) <= maxBytes) {
    return [value];
  }

  const chunks: string[] = [];
  let start = 0;
  let currentBytes = 0;

  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    const isSurrogatePair = code >= 0xd800 && code <= 0xdbff && i + 1 < value.length;
    const charBytes =
      code <= 0x7f ? 1 : code <= 0x7ff ? 2 : isSurrogatePair ? 4 : 3;

    if (currentBytes + charBytes > maxBytes && i > start) {
      chunks.push(value.slice(start, i));
      start = i;
      currentBytes = 0;
    }

    currentBytes += charBytes;
    if (isSurrogatePair) {
      i += 1;
    }
  }

  if (start < value.length) {
    chunks.push(value.slice(start));
  }

  return chunks;
}
