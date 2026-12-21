import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import {
  createFallbackRandomUUID,
  createJsFallbackCryptoProvider,
  fillFallbackRandomValues,
  installWebCryptoPolyfill,
  sha256Digest,
  type IntegerTypedArray,
  type NativeCryptoProvider,
  type SupportedDigestAlgorithm,
} from '@/utils/webcrypto-polyfill';

interface ExpoCryptoNativeModule {
  digestAsync?: (
    algorithm: SupportedDigestAlgorithm,
    data: Uint8Array<ArrayBuffer>
  ) => Promise<ArrayBuffer>;
  digest?: (
    algorithm: SupportedDigestAlgorithm,
    output: Uint8Array<ArrayBuffer>,
    data: Uint8Array<ArrayBuffer>
  ) => void;
  getRandomValues?: <T extends IntegerTypedArray>(typedArray: T) => void;
  randomUUID?: () => string;
}

const DIGEST_BYTE_LENGTHS: Record<SupportedDigestAlgorithm, number> = {
  'SHA-1': 20,
  'SHA-256': 32,
  'SHA-384': 48,
  'SHA-512': 64,
};

function getOptionalExpoCrypto(): ExpoCryptoNativeModule | null {
  try {
    return requireOptionalNativeModule<ExpoCryptoNativeModule>('ExpoCrypto');
  } catch {
    return null;
  }
}

function createNativeCryptoProvider(): NativeCryptoProvider {
  const nativeModule = getOptionalExpoCrypto();

  if (!nativeModule) {
    return createJsFallbackCryptoProvider();
  }

  const getRandomValues = <T extends IntegerTypedArray>(typedArray: T): T => {
    if (typeof nativeModule.getRandomValues === 'function') {
      nativeModule.getRandomValues(typedArray);
      return typedArray;
    }
    return fillFallbackRandomValues(typedArray);
  };

  return {
    digest: async (algorithm, data) => {
      if (typeof nativeModule.digestAsync === 'function') {
        return nativeModule.digestAsync(algorithm, data);
      }
      if (typeof nativeModule.digest === 'function') {
        const output = new Uint8Array(DIGEST_BYTE_LENGTHS[algorithm]);
        nativeModule.digest(algorithm, output, data);
        return output.buffer;
      }
      if (algorithm === 'SHA-256') {
        return sha256Digest(data);
      }
      throw new Error(`Native ExpoCrypto digest unavailable for algorithm ${algorithm}.`);
    },
    getRandomValues,
    randomUUID: () =>
      typeof nativeModule.randomUUID === 'function'
        ? nativeModule.randomUUID()
        : createFallbackRandomUUID(getRandomValues),
  };
}

if (Platform.OS !== 'web') {
  installWebCryptoPolyfill(
    globalThis as unknown as Record<string, unknown>,
    createNativeCryptoProvider()
  );
}
