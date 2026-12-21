export type SupportedDigestAlgorithm = 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512';

export type IntegerTypedArray =
  | Int8Array
  | Uint8Array
  | Uint8ClampedArray
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array;

export interface NativeCryptoProvider {
  digest: (algorithm: SupportedDigestAlgorithm, data: Uint8Array<ArrayBuffer>) => Promise<ArrayBuffer>;
  getRandomValues: <T extends IntegerTypedArray>(typedArray: T) => T;
  randomUUID?: () => string;
}

type DigestAlgorithmInput = string | { name: string };

const ALGORITHM_MAP: Record<string, SupportedDigestAlgorithm> = {
  'SHA-1': 'SHA-1',
  SHA1: 'SHA-1',
  'SHA-256': 'SHA-256',
  SHA256: 'SHA-256',
  'SHA-384': 'SHA-384',
  SHA384: 'SHA-384',
  'SHA-512': 'SHA-512',
  SHA512: 'SHA-512',
};

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotateRight32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

/**
 * Pure TypeScript FIPS 180-4 SHA-256 implementation used as a resilient
 * fallback when the native `ExpoCrypto` module is not compiled into the
 * currently running dev-client binary.
 */
export function sha256Digest(data: Uint8Array): ArrayBuffer {
  const length = data.length;
  const paddedLength = Math.ceil((length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(data);
  padded[length] = 0x80;

  const paddedView = new DataView(padded.buffer);
  const bitLengthHigh = Math.floor(length / 0x20000000);
  const bitLengthLow = (length << 3) >>> 0;
  paddedView.setUint32(paddedLength - 8, bitLengthHigh, false);
  paddedView.setUint32(paddedLength - 4, bitLengthLow, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = paddedView.getUint32(offset + i * 4, false);
    }

    for (let i = 16; i < 64; i += 1) {
      const s0 =
        rotateRight32(w[i - 15], 7) ^ rotateRight32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 =
        rotateRight32(w[i - 2], 17) ^ rotateRight32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotateRight32(e, 6) ^ rotateRight32(e, 11) ^ rotateRight32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotateRight32(a, 2) ^ rotateRight32(a, 13) ^ rotateRight32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const output = new ArrayBuffer(32);
  const outputView = new DataView(output);
  outputView.setUint32(0, h0, false);
  outputView.setUint32(4, h1, false);
  outputView.setUint32(8, h2, false);
  outputView.setUint32(12, h3, false);
  outputView.setUint32(16, h4, false);
  outputView.setUint32(20, h5, false);
  outputView.setUint32(24, h6, false);
  outputView.setUint32(28, h7, false);
  return output;
}

export function fillFallbackRandomValues<T extends IntegerTypedArray>(typedArray: T): T {
  const bytes = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return typedArray;
}

export function createFallbackRandomUUID(
  getRandomValues: <T extends IntegerTypedArray>(typedArray: T) => T = fillFallbackRandomValues
): string {
  const bytes = getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10, 16).join(''),
  ].join('-');
}

export function createJsFallbackCryptoProvider(): NativeCryptoProvider {
  return {
    digest: async (algorithm, data) => {
      if (algorithm === 'SHA-256') {
        return sha256Digest(data);
      }
      throw new Error(
        `Digest algorithm ${algorithm} requires rebuilding the native app with expo-crypto.`
      );
    },
    getRandomValues: fillFallbackRandomValues,
    randomUUID: () => createFallbackRandomUUID(fillFallbackRandomValues),
  };
}

export function normalizeDigestAlgorithm(
  algorithm: DigestAlgorithmInput
): SupportedDigestAlgorithm {
  const rawName = typeof algorithm === 'string' ? algorithm : algorithm?.name;
  const normalized = typeof rawName === 'string' ? ALGORITHM_MAP[rawName.trim().toUpperCase()] : undefined;

  if (!normalized) {
    throw new Error(`Unsupported WebCrypto digest algorithm: ${String(rawName ?? algorithm)}`);
  }

  return normalized;
}

export function bufferSourceToUint8Array(data: BufferSource): Uint8Array<ArrayBuffer> {
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return new Uint8Array(data);
}

export function encodeUtf8(input: string): Uint8Array {
  const bytes: number[] = [];

  for (let i = 0; i < input.length; i += 1) {
    let codePoint = input.charCodeAt(i);

    if (codePoint >= 0xd800 && codePoint <= 0xdbff && i + 1 < input.length) {
      const low = input.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        codePoint = ((codePoint - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i += 1;
      }
    }

    if (codePoint <= 0x7f) {
      bytes.push(codePoint);
    } else if (codePoint <= 0x7ff) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint <= 0xffff) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f)
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f)
      );
    }
  }

  return new Uint8Array(bytes);
}

export function encodeBinaryStringToBase64(input: string): string {
  let output = '';

  for (let i = 0; i < input.length; i += 3) {
    const byte1 = input.charCodeAt(i) & 0xff;
    const hasByte2 = i + 1 < input.length;
    const hasByte3 = i + 2 < input.length;
    const byte2 = hasByte2 ? input.charCodeAt(i + 1) & 0xff : 0;
    const byte3 = hasByte3 ? input.charCodeAt(i + 2) & 0xff : 0;

    const triplet = (byte1 << 16) | (byte2 << 8) | byte3;

    output += BASE64_ALPHABET[(triplet >> 18) & 0x3f];
    output += BASE64_ALPHABET[(triplet >> 12) & 0x3f];
    output += hasByte2 ? BASE64_ALPHABET[(triplet >> 6) & 0x3f] : '=';
    output += hasByte3 ? BASE64_ALPHABET[triplet & 0x3f] : '=';
  }

  return output;
}

class MinimalTextEncoder {
  readonly encoding = 'utf-8';

  encode(input = ''): Uint8Array {
    return encodeUtf8(input);
  }
}

interface CryptoLike {
  getRandomValues?: <T extends IntegerTypedArray>(typedArray: T) => T;
  randomUUID?: () => string;
  subtle?: {
    digest?: (algorithm: DigestAlgorithmInput, data: BufferSource) => Promise<ArrayBuffer>;
  };
}

interface GlobalLike {
  crypto?: CryptoLike;
  TextEncoder?: typeof TextEncoder | typeof MinimalTextEncoder;
  btoa?: (data: string) => string;
}

function tryAssignProperty<T extends object, K extends keyof T>(
  target: T,
  key: K,
  value: T[K]
): boolean {
  try {
    target[key] = value;
    return target[key] === value;
  } catch {
    try {
      Object.defineProperty(target, key, {
        value,
        configurable: true,
        writable: true,
        enumerable: true,
      });
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Installs missing WebCrypto (`crypto.getRandomValues`, `crypto.randomUUID`,
 * `crypto.subtle.digest`), `TextEncoder`, and `btoa` primitives on the target
 * global object without overwriting existing native implementations.
 */
export function installWebCryptoPolyfill(
  target: GlobalLike,
  provider: NativeCryptoProvider
): void {
  const subtleDigest = async (
    algorithm: DigestAlgorithmInput,
    data: BufferSource
  ): Promise<ArrayBuffer> => {
    const normalizedAlgorithm = normalizeDigestAlgorithm(algorithm);
    const bytes = bufferSourceToUint8Array(data);
    return provider.digest(normalizedAlgorithm, bytes);
  };

  const existingCrypto = target.crypto;

  if (!existingCrypto) {
    const polyfilledCrypto: CryptoLike = {
      getRandomValues: (typedArray) => provider.getRandomValues(typedArray),
      subtle: {
        digest: subtleDigest,
      },
      ...(provider.randomUUID ? { randomUUID: () => provider.randomUUID!() } : {}),
    };

    tryAssignProperty(target, 'crypto', polyfilledCrypto);
  } else {
    let needsWrapper = false;

    if (typeof existingCrypto.getRandomValues !== 'function') {
      const assigned = tryAssignProperty(existingCrypto, 'getRandomValues', (typedArray) =>
        provider.getRandomValues(typedArray)
      );
      if (!assigned) {
        needsWrapper = true;
      }
    }

    if (provider.randomUUID && typeof existingCrypto.randomUUID !== 'function') {
      const assigned = tryAssignProperty(existingCrypto, 'randomUUID', () =>
        provider.randomUUID!()
      );
      if (!assigned) {
        needsWrapper = true;
      }
    }

    if (!existingCrypto.subtle) {
      const assigned = tryAssignProperty(existingCrypto, 'subtle', {
        digest: subtleDigest,
      });
      if (!assigned) {
        needsWrapper = true;
      }
    } else if (typeof existingCrypto.subtle.digest !== 'function') {
      const assigned = tryAssignProperty(existingCrypto.subtle, 'digest', subtleDigest);
      if (!assigned) {
        needsWrapper = true;
      }
    }

    if (needsWrapper) {
      const existingSubtle = existingCrypto.subtle;
      const wrappedCrypto: CryptoLike = {
        ...existingCrypto,
        getRandomValues:
          typeof existingCrypto.getRandomValues === 'function'
            ? existingCrypto.getRandomValues.bind(existingCrypto)
            : (typedArray) => provider.getRandomValues(typedArray),
        ...(typeof existingCrypto.randomUUID === 'function'
          ? { randomUUID: existingCrypto.randomUUID.bind(existingCrypto) }
          : provider.randomUUID
            ? { randomUUID: () => provider.randomUUID!() }
            : {}),
        subtle: {
          ...existingSubtle,
          digest:
            typeof existingSubtle?.digest === 'function'
              ? existingSubtle.digest.bind(existingSubtle)
              : subtleDigest,
        },
      };

      tryAssignProperty(target, 'crypto', wrappedCrypto);
    }
  }

  if (typeof target.TextEncoder === 'undefined') {
    tryAssignProperty(target, 'TextEncoder', MinimalTextEncoder);
  }

  if (typeof target.btoa !== 'function') {
    tryAssignProperty(target, 'btoa', encodeBinaryStringToBase64);
  }
}
