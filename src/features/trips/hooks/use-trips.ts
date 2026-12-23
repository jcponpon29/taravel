import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { LocalTripRecord } from '@/database/local-store';
import { tripItineraryQueryKey } from '@/features/itinerary/hooks/use-itinerary';
import type { DateOverflowStrategy } from '@/features/trips/date-utils';
import type { TravelDatesUpdateValues, TripFormValues } from '@/features/trips/schemas';
import {
  createTripOfflineFirst,
  deleteTripOfflineFirst,
  getTripLocal,
  listTripsWithProgressLocal,
  updateTripDatesOfflineFirst,
  updateTripOfflineFirst,
  type TripGeoInput,
  type TripWithProgress,
} from '@/features/trips/trip-service';
import { useAuthStore } from '@/stores/auth-store';

export function tripsQueryKey(userId: string | undefined) {
  return ['trips', userId ?? 'anonymous'] as const;
}

export function tripDetailQueryKey(userId: string | undefined, tripId: string | undefined) {
  return ['trips', userId ?? 'anonymous', 'detail', tripId ?? 'none'] as const;
}

export function useTripsQuery() {
  const userId = useAuthStore((state) => state.user?.id);

  return useQuery<TripWithProgress[]>({
    queryKey: tripsQueryKey(userId),
    queryFn: () => {
      if (!userId) {
        return Promise.resolve([]);
      }
      return listTripsWithProgressLocal(userId);
    },
    enabled: Boolean(userId),
    staleTime: 10_000,
    networkMode: 'always',
  });
}

export function useTripQuery(tripId: string | undefined) {
  const userId = useAuthStore((state) => state.user?.id);

  return useQuery<LocalTripRecord | null>({
    queryKey: tripDetailQueryKey(userId, tripId),
    queryFn: () => {
      if (!userId || !tripId) {
        return Promise.resolve(null);
      }
      return getTripLocal(userId, tripId);
    },
    enabled: Boolean(userId && tripId),
    staleTime: 10_000,
    networkMode: 'always',
  });
}

export type CreateTripMutationInput =
  | TripFormValues
  | {
      values: TripFormValues;
      geo?: TripGeoInput;
    };

export function useCreateTripMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (input: CreateTripMutationInput) => {
      if (!userId) {
        throw new Error('You must be signed in to create a trip.');
      }
      if ('values' in input) {
        return createTripOfflineFirst(userId, input.values, input.geo);
      }
      return createTripOfflineFirst(userId, input);
    },
    onSuccess: (created) => {
      if (!userId) {
        return;
      }
      queryClient.setQueryData(tripDetailQueryKey(userId, created.id), created);
      void queryClient.invalidateQueries({ queryKey: tripsQueryKey(userId) });
    },
  });
}

export function useUpdateTripMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: {
      values: TripFormValues;
      shiftItems?: boolean;
      overflowStrategy?: DateOverflowStrategy;
    }) => {
      if (!userId) {
        throw new Error('You must be signed in to update a trip.');
      }
      return updateTripOfflineFirst(userId, tripId, params.values, {
        shiftItems: params.shiftItems,
        overflowStrategy: params.overflowStrategy,
      });
    },
    onSuccess: (updated) => {
      if (!userId) {
        return;
      }
      queryClient.setQueryData(tripDetailQueryKey(userId, tripId), updated);
      void queryClient.invalidateQueries({ queryKey: tripsQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: tripItineraryQueryKey(tripId) });
    },
  });
}

export function useUpdateTripDatesMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (values: TravelDatesUpdateValues) => {
      if (!userId) {
        throw new Error('You must be signed in to update travel dates.');
      }
      return updateTripDatesOfflineFirst(userId, tripId, values);
    },
    onSuccess: ({ trip }) => {
      if (!userId) {
        return;
      }
      queryClient.setQueryData(tripDetailQueryKey(userId, tripId), trip);
      void queryClient.invalidateQueries({ queryKey: tripsQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: tripItineraryQueryKey(tripId) });
    },
  });
}

export function useDeleteTripMutation() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (tripId: string) => {
      if (!userId) {
        throw new Error('You must be signed in to delete a trip.');
      }
      await deleteTripOfflineFirst(userId, tripId);
      return tripId;
    },
    onSuccess: (deletedId) => {
      if (!userId) {
        return;
      }
      queryClient.removeQueries({ queryKey: tripDetailQueryKey(userId, deletedId) });
      queryClient.removeQueries({ queryKey: tripItineraryQueryKey(deletedId) });
      void queryClient.invalidateQueries({ queryKey: tripsQueryKey(userId) });
    },
  });
}
