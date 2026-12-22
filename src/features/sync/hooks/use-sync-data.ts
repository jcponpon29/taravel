import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  ConflictFieldChoice,
  ConflictResolutionStrategy,
  SyncConflictRecord,
} from '@/database/conflict-resolver';
import {
  getStorageDiagnosticsLocal,
  listActiveConflictsLocal,
  listPendingMutationsLocal,
  resolveConflictOfflineFirst,
} from '@/database/conflict-service';
import type { LocalStorageDiagnostics } from '@/database/local-store';
import type { OutboxMutation } from '@/database/sync-utils';
import { useAuthStore } from '@/stores/auth-store';

export function activeConflictsQueryKey(userId: string | undefined) {
  return ['sync', 'conflicts', userId ?? 'anonymous'] as const;
}

export function pendingMutationsQueryKey(userId: string | undefined) {
  return ['sync', 'outbox', userId ?? 'anonymous'] as const;
}

export function storageDiagnosticsQueryKey(userId: string | undefined) {
  return ['sync', 'diagnostics', userId ?? 'anonymous'] as const;
}

export function useActiveConflictsQuery(enabled = true) {
  const userId = useAuthStore((state) => state.user?.id);

  return useQuery<SyncConflictRecord[]>({
    queryKey: activeConflictsQueryKey(userId),
    queryFn: () => {
      if (!userId) {
        return Promise.resolve([]);
      }
      return listActiveConflictsLocal(userId);
    },
    enabled: Boolean(userId) && enabled,
    staleTime: 5_000,
    networkMode: 'always',
  });
}

export function usePendingMutationsQuery(enabled = true) {
  const userId = useAuthStore((state) => state.user?.id);

  return useQuery<OutboxMutation[]>({
    queryKey: pendingMutationsQueryKey(userId),
    queryFn: () => {
      if (!userId) {
        return Promise.resolve([]);
      }
      return listPendingMutationsLocal(userId);
    },
    enabled: Boolean(userId) && enabled,
    staleTime: 5_000,
    networkMode: 'always',
  });
}

export function useStorageDiagnosticsQuery(enabled = true) {
  const userId = useAuthStore((state) => state.user?.id);

  return useQuery<LocalStorageDiagnostics | null>({
    queryKey: storageDiagnosticsQueryKey(userId),
    queryFn: () => {
      if (!userId) {
        return Promise.resolve(null);
      }
      return getStorageDiagnosticsLocal(userId);
    },
    enabled: Boolean(userId) && enabled,
    staleTime: 5_000,
    networkMode: 'always',
  });
}

export function useResolveConflictMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: {
      conflictId: string;
      strategy: ConflictResolutionStrategy;
      fieldChoices?: Record<string, ConflictFieldChoice>;
    }) => {
      if (!userId) {
        throw new Error('You must be signed in to resolve sync conflicts.');
      }
      return resolveConflictOfflineFirst({
        userId,
        conflictId: params.conflictId,
        strategy: params.strategy,
        fieldChoices: params.fieldChoices,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
      if (userId) {
        void queryClient.invalidateQueries({ queryKey: ['trips', userId] });
      }
      void queryClient.invalidateQueries({ queryKey: ['itinerary'] });
    },
  });
}
