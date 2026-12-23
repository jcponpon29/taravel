import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export type ExpoLocationModule = typeof import('expo-location');

let cachedLocationModule: ExpoLocationModule | null = null;

/**
 * Checks whether `expo-location` (`ExpoLocation`) is compiled into the current native binary.
 * Prevents module-load crashes on dev-client APKs built before `expo-location` was installed.
 */
export function isExpoLocationLinked(): boolean {
  if (Platform.OS === 'web') {
    return true;
  }
  try {
    return Boolean(requireOptionalNativeModule('ExpoLocation'));
  } catch {
    return false;
  }
}

/**
 * Lazily resolves `expo-location` only when `ExpoLocation` is linked in the current binary.
 */
export function getOptionalExpoLocation(): ExpoLocationModule | null {
  if (!isExpoLocationLinked()) {
    return null;
  }
  if (!cachedLocationModule) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      cachedLocationModule = require('expo-location') as ExpoLocationModule;
    } catch {
      return null;
    }
  }
  return cachedLocationModule;
}
