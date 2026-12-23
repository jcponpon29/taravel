import { NativeModules, Platform } from 'react-native';

import {
  isMapboxStyleAuthError,
  isTransientMapboxNetworkError,
  MAPBOX_STYLE_OPTIONS,
  OPEN_SATELLITE_STYLE_JSON,
  OPEN_VECTOR_STYLE_OPTIONS,
  parseConfiguredMapStyleProvider,
  resolveMapStyleUrl,
  resolveOfflineMapStyleUrl,
  type ConfiguredMapStyleProvider,
  type MapboxStyleOption,
  type MapStyleKey,
  type MapStyleProvider,
} from '@/features/maps/map-styles';

export {
  isMapboxStyleAuthError,
  isTransientMapboxNetworkError,
  MAPBOX_STYLE_OPTIONS,
  OPEN_SATELLITE_STYLE_JSON,
  OPEN_VECTOR_STYLE_OPTIONS,
  parseConfiguredMapStyleProvider,
  resolveMapStyleUrl,
  resolveOfflineMapStyleUrl,
  type ConfiguredMapStyleProvider,
  type MapboxStyleOption,
  type MapStyleKey,
  type MapStyleProvider,
};

type StyleProviderListener = (provider: MapStyleProvider) => void;

const styleProviderListeners = new Set<StyleProviderListener>();
let mapboxAuthFailed = false;
let mapboxAuthFailureReason: string | null = null;
const lastWarningByKey = new Map<string, number>();
const LOG_DEDUP_WINDOW_MS = 60_000;

function logMapboxWarningOnce(key: string, message: string): void {
  const now = Date.now();
  const prev = lastWarningByKey.get(key);
  if (prev !== undefined && now - prev < LOG_DEDUP_WINDOW_MS) {
    return;
  }
  lastWarningByKey.set(key, now);
  console.warn(`[Maps] ${message}`);
}

export function getConfiguredMapStyleProvider(): ConfiguredMapStyleProvider {
  return parseConfiguredMapStyleProvider(process.env.EXPO_PUBLIC_MAP_STYLE_PROVIDER);
}

export function getActiveMapStyleProvider(): MapStyleProvider {
  const configured = getConfiguredMapStyleProvider();
  if (configured === 'open-vector') {
    return 'open-vector';
  }
  if (configured === 'mapbox') {
    return 'mapbox';
  }
  return mapboxAuthFailed ? 'open-vector' : 'mapbox';
}

export function getMapboxAuthFailureReason(): string | null {
  return mapboxAuthFailureReason;
}

/**
 * Records a Mapbox token authorization failure (e.g. HTTP 401 TokenRevoked) for the current
 * session and switches native map rendering to free OpenFreeMap / CARTO / Esri styles.
 */
export function markMapboxStyleAuthFailed(reason?: string | null): void {
  const changed = !mapboxAuthFailed;
  mapboxAuthFailed = true;
  if (reason && reason.trim()) {
    mapboxAuthFailureReason = reason.trim();
  }
  if (!changed) {
    return;
  }
  const nextProvider = getActiveMapStyleProvider();
  for (const listener of styleProviderListeners) {
    try {
      listener(nextProvider);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeMapStyleProvider(listener: StyleProviderListener): () => void {
  styleProviderListeners.add(listener);
  return () => {
    styleProviderListeners.delete(listener);
  };
}

export function getMapboxStyleUrl(
  styleKey: MapStyleKey,
  provider: MapStyleProvider = getActiveMapStyleProvider()
): string {
  return resolveMapStyleUrl(styleKey, provider);
}

export function getOfflineMapStyleUrl(
  styleKey: MapStyleKey,
  provider: MapStyleProvider = getActiveMapStyleProvider()
): string {
  return resolveOfflineMapStyleUrl(styleKey, provider);
}

export interface MapboxRuntimeInfo {
  tokenConfigured: boolean;
  nativeModuleLinked: boolean;
  offlineManagerAvailable: boolean;
  mode: 'native-mapbox' | 'interactive-fallback';
  styleProvider: MapStyleProvider;
  authFallbackActive: boolean;
  reason: string | null;
}

export function getConfiguredMapboxToken(): string | null {
  const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim();
  if (!token || token.length < 10) {
    return null;
  }
  return token;
}

/**
 * Checks whether `@rnmapbox/maps` native binaries (`RNMBXModule`) are compiled into the
 * current dev-client/production APK/IPA WITHOUT eagerly importing `@rnmapbox/maps`
 * (which instantiates `new NativeEventEmitter(NativeModules.RNMBXOfflineModule)` on import
 * and would throw on web or older dev builds).
 */
export function isNativeMapboxLinked(): boolean {
  if (Platform.OS === 'web') {
    return false;
  }
  try {
    return Boolean(NativeModules?.RNMBXModule);
  } catch {
    return false;
  }
}

export function isNativeMapboxOfflineLinked(): boolean {
  if (Platform.OS === 'web') {
    return false;
  }
  try {
    return Boolean(NativeModules?.RNMBXModule && NativeModules?.RNMBXOfflineModule);
  } catch {
    return false;
  }
}

export function getMapboxRuntimeInfo(): MapboxRuntimeInfo {
  const token = getConfiguredMapboxToken();
  const nativeModuleLinked = isNativeMapboxLinked();
  const offlineManagerAvailable = isNativeMapboxOfflineLinked() && Boolean(token);
  const styleProvider = getActiveMapStyleProvider();

  if (nativeModuleLinked && token) {
    return {
      tokenConfigured: true,
      nativeModuleLinked: true,
      offlineManagerAvailable,
      mode: 'native-mapbox',
      styleProvider,
      authFallbackActive: mapboxAuthFailed,
      reason: mapboxAuthFailed
        ? 'Mapbox token rejected (401/revoked); switched automatically to free OpenFreeMap vector tiles.'
        : null,
    };
  }

  let reason: string;
  if (Platform.OS === 'web') {
    reason = 'Interactive vector canvas active on web; native Mapbox GL tiles run on iOS & Android.';
  } else if (!nativeModuleLinked) {
    reason =
      'Rebuild your native dev client once (`eas build --profile development`) to activate live Mapbox GL vector tiles & offline tile packs.';
  } else {
    reason = 'Set EXPO_PUBLIC_MAPBOX_TOKEN in .env.local to load live Mapbox GL map tiles.';
  }

  return {
    tokenConfigured: Boolean(token),
    nativeModuleLinked,
    offlineManagerAvailable: false,
    mode: 'interactive-fallback',
    styleProvider,
    authFallbackActive: mapboxAuthFailed,
    reason,
  };
}

// Lazily resolved `@rnmapbox/maps` module shape
type MapboxSdkModule = typeof import('@rnmapbox/maps');

let cachedMapboxSdk: MapboxSdkModule | null = null;
let tokenApplied = false;
let loggerConfigured = false;

function configureMapboxLogger(sdk: MapboxSdkModule): void {
  if (loggerConfigured) {
    return;
  }
  try {
    const logger = (sdk as unknown as {
      Logger?: {
        setLogCallback?: (
          cb: (log: { level?: string; tag?: string; message?: string }) => boolean
        ) => void;
      };
    }).Logger;

    if (typeof logger?.setLogCallback !== 'function') {
      return;
    }

    logger.setLogCallback((log) => {
      const msg = typeof log.message === 'string' ? log.message : '';
      const combined = log.tag ? `${log.tag} | ${msg}` : msg;

      if (isMapboxStyleAuthError(combined)) {
        markMapboxStyleAuthFailed(msg || combined);
        logMapboxWarningOnce(
          'mapbox-auth-401',
          `Mapbox style authorization failed (${msg || 'HTTP 401'}). Switched to free OpenFreeMap vector tiles.`
        );
        return true;
      }

      if (isTransientMapboxNetworkError(combined)) {
        logMapboxWarningOnce('mapbox-network', `Map tiles temporarily unavailable offline: ${msg}`);
        return true;
      }

      if (log.level === 'error' && /map load failed|failed to load style/i.test(combined)) {
        logMapboxWarningOnce(`mapbox-load:${msg.slice(0, 64)}`, combined);
        return true;
      }

      return false;
    });

    loggerConfigured = true;
  } catch {
    // Best-effort logger guard
  }
}

/**
 * Lazily loads `@rnmapbox/maps` and applies `EXPO_PUBLIC_MAPBOX_TOKEN` only when the
 * native module is compiled into the binary. Returns `null` safely otherwise.
 */
export function getMapboxSdk(): MapboxSdkModule | null {
  const token = getConfiguredMapboxToken();
  if (!token || !isNativeMapboxLinked()) {
    return null;
  }

  if (!cachedMapboxSdk) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const loaded = require('@rnmapbox/maps') as { default?: MapboxSdkModule } & MapboxSdkModule;
      cachedMapboxSdk = (loaded.default ?? loaded) as MapboxSdkModule;
    } catch {
      return null;
    }
  }

  if (cachedMapboxSdk) {
    configureMapboxLogger(cachedMapboxSdk);
  }

  if (cachedMapboxSdk && !tokenApplied) {
    try {
      void cachedMapboxSdk.setAccessToken(token);
      tokenApplied = true;
    } catch {
      // Best-effort token configuration
    }
  }

  return cachedMapboxSdk;
}
