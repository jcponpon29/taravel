import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { LocalOfflineMapPackRecord } from '@/database/local-store';
import type { MapStyleKey } from '@/features/maps/mapbox-runtime';
import {
  deleteOfflineMapPack,
  downloadOfflineMapPack,
  listOfflineMapPacksLocal,
  type OfflineRegionPreset,
} from '@/features/maps/offline-maps-service';
import {
  listVisitedProvincesLocal,
  removeVisitedProvinceOfflineFirst,
  syncVisitedProvincesFromTrips,
  upsertVisitedProvinceOfflineFirst,
  type VisitedProvinceFormInput,
} from '@/features/maps/visited-provinces-service';
import { useAuthStore } from '@/stores/auth-store';
import type { Trip } from '@/types/database';

export function visitedProvincesQueryKey(userId: string | undefined) {
  return ['visited-provinces', userId ?? 'anonymous'] as const;
}

export function offlineMapPacksQueryKey(userId: string | undefined) {
  return ['offline-map-packs', userId ?? 'anonymous'] as const;
}

export function useVisitedProvincesQuery() {
  const userId = useAuthStore((state) => state.user?.id);

  return useQuery({
    queryKey: visitedProvincesQueryKey(userId),
    queryFn: async () => {
      if (!userId) {
        return [];
      }
      return listVisitedProvincesLocal(userId);
    },
    enabled: Boolean(userId),
    staleTime: 1000 * 30,
    networkMode: 'always',
  });
}

export function useUpsertVisitedProvinceMutation() {
  const userId = useAuthStore((state) => state.user?.id);
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (input: VisitedProvinceFormInput) => {
      if (!userId) {
        throw new Error('Sign in to stamp visited provinces.');
      }
      return upsertVisitedProvinceOfflineFirst(userId, input);
    },
    onSuccess: () => {
      if (!userId) {
        return;
      }
      void queryClient.invalidateQueries({ queryKey: visitedProvincesQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useRemoveVisitedProvinceMutation() {
  const userId = useAuthStore((state) => state.user?.id);
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (provinceCode: string) => {
      if (!userId) {
        throw new Error('Sign in to update visited provinces.');
      }
      await removeVisitedProvinceOfflineFirst(userId, provinceCode);
    },
    onSuccess: () => {
      if (!userId) {
        return;
      }
      void queryClient.invalidateQueries({ queryKey: visitedProvincesQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useSyncProvincesFromTripsMutation() {
  const userId = useAuthStore((state) => state.user?.id);
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (trips: readonly Trip[]) => {
      if (!userId) {
        throw new Error('Sign in to sync provinces from trips.');
      }
      return syncVisitedProvincesFromTrips(userId, trips);
    },
    onSuccess: () => {
      if (!userId) {
        return;
      }
      void queryClient.invalidateQueries({ queryKey: visitedProvincesQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useOfflineMapPacksQuery() {
  const userId = useAuthStore((state) => state.user?.id);

  return useQuery({
    queryKey: offlineMapPacksQueryKey(userId),
    queryFn: async () => {
      if (!userId) {
        return [];
      }
      return listOfflineMapPacksLocal(userId);
    },
    enabled: Boolean(userId),
    staleTime: 1000 * 15,
    networkMode: 'always',
  });
}

export function useDownloadOfflinePackMutation() {
  const userId = useAuthStore((state) => state.user?.id);
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: {
      region: OfflineRegionPreset;
      styleKey?: MapStyleKey;
      wifiOnly?: boolean;
    }) => {
      if (!userId) {
        throw new Error('Sign in to download offline maps.');
      }
      return downloadOfflineMapPack({
        userId,
        region: params.region,
        styleKey: params.styleKey,
        wifiOnly: params.wifiOnly,
        onProgress: (updatedPack) => {
          queryClient.setQueryData<LocalOfflineMapPackRecord[]>(
            offlineMapPacksQueryKey(userId),
            (prev = []) => {
              const filtered = prev.filter((entry) => entry.id !== updatedPack.id);
              return [updatedPack, ...filtered];
            }
          );
        },
      });
    },
    onSettled: () => {
      if (!userId) {
        return;
      }
      void queryClient.invalidateQueries({ queryKey: offlineMapPacksQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useDeleteOfflinePackMutation() {
  const userId = useAuthStore((state) => state.user?.id);
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (packId: string) => {
      if (!userId) {
        throw new Error('Sign in to manage offline maps.');
      }
      await deleteOfflineMapPack(userId, packId);
    },
    onSuccess: () => {
      if (!userId) {
        return;
      }
      void queryClient.invalidateQueries({ queryKey: offlineMapPacksQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}
