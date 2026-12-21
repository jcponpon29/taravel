import { QueryClient } from '@tanstack/react-query';

function getHttpStatus(error: unknown): number | null {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === 'number') {
      return status;
    }
  }
  return null;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      refetchOnReconnect: true,
      retry(failureCount, error) {
        if (failureCount >= 3) {
          return false;
        }
        const status = getHttpStatus(error);
        if (status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429) {
          return false;
        }
        return true;
      },
      // Exponential backoff with jitter prevents thundering herds when many users reconnect at once
      retryDelay(attemptIndex) {
        const baseDelay = Math.min(1000 * 2 ** attemptIndex, 30_000);
        const jitter = Math.floor(Math.random() * 1000);
        return baseDelay + jitter;
      },
    },
    mutations: {
      retry: false,
    },
  },
});
