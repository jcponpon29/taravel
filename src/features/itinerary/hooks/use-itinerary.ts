import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { LocalItineraryItemRecord } from '@/database/local-store';
import {
  createItineraryItemOfflineFirst,
  deleteItineraryItemOfflineFirst,
  listTripItineraryLocal,
  moveItineraryItemDayOfflineFirst,
  reorderItineraryItemsOfflineFirst,
  toggleItineraryItemOfflineFirst,
  updateItineraryItemOfflineFirst,
} from '@/features/itinerary/itinerary-service';
import type { ItineraryItemFormInput } from '@/features/itinerary/schemas';
import { useAuthStore } from '@/stores/auth-store';

export function tripItineraryQueryKey(tripId: string | undefined) {
  return ['itinerary', tripId ?? 'none'] as const;
}

export function useTripItineraryQuery(tripId: string | undefined) {
  return useQuery<LocalItineraryItemRecord[]>({
    queryKey: tripItineraryQueryKey(tripId),
    queryFn: () => {
      if (!tripId) {
        return Promise.resolve([]);
      }
      return listTripItineraryLocal(tripId);
    },
    enabled: Boolean(tripId),
    staleTime: 10_000,
    networkMode: 'always',
  });
}

export function useCreateItineraryItemMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (values: ItineraryItemFormInput) => {
      if (!userId) {
        throw new Error('You must be signed in to add an itinerary stop.');
      }
      return createItineraryItemOfflineFirst(userId, tripId, values);
    },
    onSuccess: (created) => {
      queryClient.setQueryData<LocalItineraryItemRecord[]>(
        tripItineraryQueryKey(tripId),
        (prev) => (prev ? [...prev, created] : [created])
      );
      void queryClient.invalidateQueries({ queryKey: ['trips', userId] });
    },
  });
}

export function useUpdateItineraryItemMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: { itemId: string; values: ItineraryItemFormInput }) => {
      if (!userId) {
        throw new Error('You must be signed in to update an itinerary stop.');
      }
      return updateItineraryItemOfflineFirst(userId, params.itemId, params.values);
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<LocalItineraryItemRecord[]>(
        tripItineraryQueryKey(tripId),
        (prev) => (prev ? prev.map((item) => (item.id === updated.id ? updated : item)) : [updated])
      );
      void queryClient.invalidateQueries({ queryKey: ['trips', userId] });
    },
  });
}

export function useToggleItineraryItemMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (itemId: string) => {
      if (!userId) {
        throw new Error('You must be signed in to update checklist items.');
      }
      return toggleItineraryItemOfflineFirst(userId, itemId);
    },
    onMutate: async (itemId) => {
      const key = tripItineraryQueryKey(tripId);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<LocalItineraryItemRecord[]>(key);

      if (previous) {
        queryClient.setQueryData<LocalItineraryItemRecord[]>(
          key,
          previous.map((item) =>
            item.id === itemId ? { ...item, is_completed: !item.is_completed } : item
          )
        );
      }

      return { previous };
    },
    onError: (_error, _itemId, context) => {
      if (context?.previous) {
        queryClient.setQueryData(tripItineraryQueryKey(tripId), context.previous);
      }
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<LocalItineraryItemRecord[]>(
        tripItineraryQueryKey(tripId),
        (prev) => (prev ? prev.map((item) => (item.id === updated.id ? updated : item)) : [updated])
      );
      void queryClient.invalidateQueries({ queryKey: ['trips', userId] });
    },
  });
}

export function useMoveItineraryItemDayMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: { itemId: string; targetDayDate: string | null }) => {
      if (!userId) {
        throw new Error('You must be signed in to move stops.');
      }
      return moveItineraryItemDayOfflineFirst(userId, params.itemId, params.targetDayDate);
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<LocalItineraryItemRecord[]>(
        tripItineraryQueryKey(tripId),
        (prev) => (prev ? prev.map((item) => (item.id === updated.id ? updated : item)) : [updated])
      );
    },
  });
}

export function useReorderItineraryItemsMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (updates: readonly { id: string; sort_order: number }[]) => {
      if (!userId) {
        throw new Error('You must be signed in to reorder stops.');
      }
      return reorderItineraryItemsOfflineFirst(userId, tripId, updates);
    },
    onMutate: async (updates) => {
      const key = tripItineraryQueryKey(tripId);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<LocalItineraryItemRecord[]>(key);

      if (previous) {
        const orderMap = new Map(updates.map((u) => [u.id, u.sort_order]));
        queryClient.setQueryData<LocalItineraryItemRecord[]>(
          key,
          previous.map((item) => {
            const nextOrder = orderMap.get(item.id);
            return nextOrder !== undefined ? { ...item, sort_order: nextOrder } : item;
          })
        );
      }

      return { previous };
    },
    onError: (_error, _updates, context) => {
      if (context?.previous) {
        queryClient.setQueryData(tripItineraryQueryKey(tripId), context.previous);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tripItineraryQueryKey(tripId) });
    },
  });
}

export function useDeleteItineraryItemMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (itemId: string) => {
      if (!userId) {
        throw new Error('You must be signed in to delete a stop.');
      }
      await deleteItineraryItemOfflineFirst(userId, itemId);
      return itemId;
    },
    onSuccess: (deletedId) => {
      queryClient.setQueryData<LocalItineraryItemRecord[]>(
        tripItineraryQueryKey(tripId),
        (prev) => (prev ? prev.filter((item) => item.id !== deletedId) : [])
      );
      void queryClient.invalidateQueries({ queryKey: ['trips', userId] });
    },
  });
}
