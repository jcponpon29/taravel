import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import {
  sanitizeSecureStoreKey,
  splitIntoUtf8Chunks,
} from '@/utils/secure-storage-chunks';

const CHUNK_COUNT_SUFFIX = '__chunk_count';
const CHUNK_PREFIX = '__chunk_';

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

function getWebStorage(): Storage | null {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return null;
  }
  return window.localStorage;
}

function chunkCountKey(baseKey: string): string {
  return `${baseKey}${CHUNK_COUNT_SUFFIX}`;
}

function chunkItemKey(baseKey: string, index: number): string {
  return `${baseKey}${CHUNK_PREFIX}${index}`;
}

async function readChunkCount(baseKey: string): Promise<number> {
  const rawCount = await SecureStore.getItemAsync(chunkCountKey(baseKey), SECURE_STORE_OPTIONS);
  if (!rawCount) {
    return 0;
  }
  const parsed = Number.parseInt(rawCount, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
}

async function deleteChunks(baseKey: string, startIndex: number, count: number): Promise<void> {
  if (count <= startIndex) {
    return;
  }
  const deletions: Promise<void>[] = [];
  for (let i = startIndex; i < count; i += 1) {
    deletions.push(SecureStore.deleteItemAsync(chunkItemKey(baseKey, i), SECURE_STORE_OPTIONS));
  }
  await Promise.all(deletions);
}

export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    if (Platform.OS === 'web') {
      try {
        return getWebStorage()?.getItem(key) ?? null;
      } catch {
        return null;
      }
    }

    const baseKey = sanitizeSecureStoreKey(key);
    const chunkCount = await readChunkCount(baseKey);

    if (chunkCount > 0) {
      const chunkPromises: Promise<string | null>[] = [];
      for (let i = 0; i < chunkCount; i += 1) {
        chunkPromises.push(
          SecureStore.getItemAsync(chunkItemKey(baseKey, i), SECURE_STORE_OPTIONS)
        );
      }
      const chunks = await Promise.all(chunkPromises);
      if (chunks.some((chunk) => chunk === null)) {
        return null;
      }
      return chunks.join('');
    }

    return SecureStore.getItemAsync(baseKey, SECURE_STORE_OPTIONS);
  },

  async setItem(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') {
      try {
        getWebStorage()?.setItem(key, value);
      } catch {
        // Ignore storage quota / private mode errors on web
      }
      return;
    }

    const baseKey = sanitizeSecureStoreKey(key);
    const previousChunkCount = await readChunkCount(baseKey);
    const chunks = splitIntoUtf8Chunks(value);

    if (chunks.length === 1) {
      await SecureStore.setItemAsync(baseKey, chunks[0], SECURE_STORE_OPTIONS);
      if (previousChunkCount > 0) {
        await Promise.all([
          SecureStore.deleteItemAsync(chunkCountKey(baseKey), SECURE_STORE_OPTIONS),
          deleteChunks(baseKey, 0, previousChunkCount),
        ]);
      }
      return;
    }

    await Promise.all(
      chunks.map((chunk, index) =>
        SecureStore.setItemAsync(chunkItemKey(baseKey, index), chunk, SECURE_STORE_OPTIONS)
      )
    );
    await SecureStore.setItemAsync(
      chunkCountKey(baseKey),
      String(chunks.length),
      SECURE_STORE_OPTIONS
    );
    await Promise.all([
      SecureStore.deleteItemAsync(baseKey, SECURE_STORE_OPTIONS),
      deleteChunks(baseKey, chunks.length, previousChunkCount),
    ]);
  },

  async removeItem(key: string): Promise<void> {
    if (Platform.OS === 'web') {
      try {
        getWebStorage()?.removeItem(key);
      } catch {
        // Ignore storage errors on web
      }
      return;
    }

    const baseKey = sanitizeSecureStoreKey(key);
    const previousChunkCount = await readChunkCount(baseKey);

    await Promise.all([
      SecureStore.deleteItemAsync(baseKey, SECURE_STORE_OPTIONS),
      SecureStore.deleteItemAsync(chunkCountKey(baseKey), SECURE_STORE_OPTIONS),
      deleteChunks(baseKey, 0, previousChunkCount),
    ]);
  },
};
