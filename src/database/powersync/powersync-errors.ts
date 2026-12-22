import { LogLevels, type LogRecord, type PowerSyncLogger } from '@powersync/common';

const FATAL_AUTH_CONFIG_CODES = new Set([
  'PSYNC_S2101', // JWT signing key / issuer mismatch
  'PSYNC_S2102', // Signature / kid not found in keystore
  'PSYNC_S2104', // Token expiration window exceeds allowed limit
  'PSYNC_S2105', // Unexpected "aud" claim value (e.g. "authenticated" not allowed)
]);

const DEFAULT_LOG_DEDUPE_WINDOW_MS = 60_000;

export type PowerSyncTransportMode = 'http' | 'web-socket';
export type ConfiguredPowerSyncTransport = 'auto' | PowerSyncTransportMode;

/**
 * WebSocket (`wss://`) is the default live-sync transport on React Native/Expo because
 * Expo SDK 55's Android `expo/fetch` compression interceptor and common proxies/antivirus
 * HTTPS shields can buffer long-lived HTTP chunked streams until timeout. When in `auto`
 * mode, the client still automatically fails over to HTTP if a firewall blocks WebSockets.
 */
export const DEFAULT_POWERSYNC_TRANSPORT: PowerSyncTransportMode = 'web-socket';

export function parseConfiguredPowerSyncTransport(
  raw: string | undefined | null
): ConfiguredPowerSyncTransport {
  const normalized = raw?.trim().toLowerCase();
  if (normalized === 'web-socket' || normalized === 'websocket' || normalized === 'ws') {
    return 'web-socket';
  }
  if (normalized === 'http') {
    return 'http';
  }
  return 'auto';
}

export function extractErrorMessage(error: unknown): string {
  if (!error) {
    return '';
  }
  if (typeof error === 'string') {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'object' && 'message' in error) {
    const maybeMessage = (error as { message?: unknown }).message;
    if (typeof maybeMessage === 'string') {
      return maybeMessage;
    }
  }
  return String(error);
}

export function parsePowerSyncErrorCode(error: unknown): string | null {
  const message = extractErrorMessage(error);
  if (!message) {
    return null;
  }
  const match = message.match(/\b(PSYNC_[A-Z0-9]+)\b/);
  return match ? match[1] : null;
}

/**
 * Identifies non-transient PowerSync auth configuration errors where hammering `/sync/stream`
 * every 5 seconds with the same Supabase JWT cannot succeed until server auth settings change.
 * Transient errors like `PSYNC_S2103` (expired token), `PSYNC_S2106`, or network failures
 * return `false` so PowerSync continues normal retry/refresh behavior.
 */
export function isFatalPowerSyncAuthConfigError(error: unknown): boolean {
  const code = parsePowerSyncErrorCode(error);
  if (code && FATAL_AUTH_CONFIG_CODES.has(code)) {
    return true;
  }
  const message = extractErrorMessage(error);
  return /Unexpected\s+\\?"aud\\?"\s+claim\s+value/i.test(message);
}

export function isPowerSyncStreamTimeoutError(error: unknown): boolean {
  const message = extractErrorMessage(error);
  if (!message) {
    return false;
  }
  return (
    /Sync stream connection timed out/i.test(message) ||
    /HTTP Streaming POST is taking longer/i.test(message) ||
    /No data received on WebSocket/i.test(message)
  );
}

export function isPowerSyncNetworkOfflineError(error: unknown): boolean {
  const message = extractErrorMessage(error);
  if (!message) {
    return false;
  }
  return (
    /Unable to resolve host/i.test(message) ||
    /No address associated with hostname/i.test(message) ||
    /Network is unreachable/i.test(message) ||
    /\b(?:ENETUNREACH|EAI_AGAIN|ENOTFOUND|ECONNABORTED|EHOSTUNREACH)\b/i.test(message) ||
    /Software caused connection abort/i.test(message) ||
    /Network request failed/i.test(message) ||
    /internet connection appears to be offline/i.test(message)
  );
}

export function isPowerSyncWebSocketConnectError(error: unknown): boolean {
  const message = extractErrorMessage(error);
  if (!message) {
    return false;
  }
  return (
    /Failed to create websocket connection/i.test(message) ||
    /WebSocket connection closed while opening/i.test(message) ||
    /WebSocket.*(?:blocked|refused|403|426|502|503)/i.test(message)
  );
}

export function shouldFailoverPowerSyncTransport(
  error: unknown,
  currentTransport: PowerSyncTransportMode,
  options?: { isOnline?: boolean }
): PowerSyncTransportMode | null {
  if (!error || options?.isOnline === false || isFatalPowerSyncAuthConfigError(error)) {
    return null;
  }

  // Generic offline/DNS drops affect all transports and must not poison WebSocket -> HTTP
  if (isPowerSyncNetworkOfflineError(error)) {
    return null;
  }

  if (currentTransport === 'web-socket') {
    if (isPowerSyncWebSocketConnectError(error) || isPowerSyncStreamTimeoutError(error)) {
      return 'http';
    }
    return null;
  }

  if (isPowerSyncStreamTimeoutError(error)) {
    return 'web-socket';
  }

  return null;
}

export function isBenignPowerSyncAbortLog(record: Pick<LogRecord, 'level' | 'message'>): boolean {
  return record.level === LogLevels.warn && record.message === 'Sync aborted';
}

export function formatPowerSyncErrorMessage(
  error: unknown,
  options?: {
    transport?: PowerSyncTransportMode;
    isOnline?: boolean;
    willFailover?: boolean;
  }
): string | null {
  const raw = extractErrorMessage(error).trim();
  if (!raw) {
    return null;
  }

  const code = parsePowerSyncErrorCode(raw);
  if (code === 'PSYNC_S2105' || /Unexpected\s+\\?"aud\\?"\s+claim\s+value/i.test(raw)) {
    return 'PowerSync rejected Supabase JWT audience ("authenticated"). In PowerSync Dashboard -> Client Auth, enable "Use Supabase Auth" or add "authenticated" to JWT Audience, then tap Sync now. Using SQLite offline sync meanwhile.';
  }

  if (code === 'PSYNC_S2101' || code === 'PSYNC_S2102') {
    return 'PowerSync could not verify the Supabase JWT signing key. Check PowerSync Dashboard -> Client Auth (Use Supabase Auth / JWKS URI), then tap Sync now. Using SQLite offline sync meanwhile.';
  }

  if (code === 'PSYNC_S2103') {
    return 'Session token expired while syncing; refreshing credentials automatically.';
  }

  if (code === 'PSYNC_S2104') {
    return 'PowerSync rejected the token expiration window (PSYNC_S2104). Using SQLite offline sync meanwhile.';
  }

  if (
    options?.isOnline === false &&
    (isPowerSyncNetworkOfflineError(raw) ||
      isPowerSyncStreamTimeoutError(raw) ||
      isPowerSyncWebSocketConnectError(raw))
  ) {
    return null;
  }

  if (isPowerSyncNetworkOfflineError(raw)) {
    return 'Waiting for network connection to resume live sync.';
  }

  if (isPowerSyncStreamTimeoutError(raw)) {
    if (options?.transport === 'http' && options?.willFailover) {
      return 'Live sync HTTP stream timed out; switching to WebSocket transport.';
    }
    return 'Live sync stream timed out on this network. Your trips stay saved in SQLite and sync automatically via HTTPS fallback.';
  }

  return raw;
}

export interface TaravelPowerSyncLoggerOptions {
  dedupeWindowMs?: number;
  now?: () => number;
  sink?: {
    warn: (message: string) => void;
    info?: (message: string) => void;
  };
}

/**
 * Custom PowerSync logger that routes stream errors to `console.warn` (avoiding React Native
 * LogBox red-error spam on offline drops or auth misconfigurations) and deduplicates identical
 * messages within a sliding window.
 */
export function createPowerSyncLogger(
  options: TaravelPowerSyncLoggerOptions = {}
): PowerSyncLogger {
  const dedupeWindowMs = options.dedupeWindowMs ?? DEFAULT_LOG_DEDUPE_WINDOW_MS;
  const now = options.now ?? (() => Date.now());
  const sink = options.sink ?? {
    warn: (message: string) => console.warn(message),
    info: (message: string) => console.info(message),
  };

  const recentLogs = new Map<string, number>();

  return {
    log(record: LogRecord) {
      if (record.level < LogLevels.warn) {
        return;
      }

      // PowerSync emits `Sync aborted` at warn level exclusively when `signal.aborted`
      // is true (intentional disconnect during sign-out or transport switching).
      if (isBenignPowerSyncAbortLog(record)) {
        return;
      }

      const errorDetail = extractErrorMessage(record.error).trim();
      const timestamp = now();
      const key = `${record.level}:${record.message}:${errorDetail}`;
      const previous = recentLogs.get(key);
      if (previous !== undefined && timestamp - previous < dedupeWindowMs) {
        return;
      }

      // Keep map bounded in long-running mobile sessions
      if (recentLogs.size > 64) {
        for (const [entryKey, entryTime] of recentLogs.entries()) {
          if (timestamp - entryTime >= dedupeWindowMs) {
            recentLogs.delete(entryKey);
          }
        }
      }
      recentLogs.set(key, timestamp);

      const includeDetail = Boolean(errorDetail && !record.message.includes(errorDetail));
      const formatted = includeDetail
        ? `[PowerSync] ${record.message}: ${errorDetail}`
        : `[PowerSync] ${record.message}`;
      if (record.level >= LogLevels.warn) {
        sink.warn(formatted);
      } else {
        sink.info?.(formatted);
      }
    },
  };
}
