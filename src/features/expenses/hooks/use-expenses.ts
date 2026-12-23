import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  addTripParticipantOfflineFirst,
  createExpenseOfflineFirst,
  deleteExpenseOfflineFirst,
  deleteSettlementOfflineFirst,
  listTripExpenseBundleLocal,
  recordSettlementOfflineFirst,
  removeTripParticipantOfflineFirst,
  saveTripBudgetPlanOfflineFirst,
  updateExpenseOfflineFirst,
  updateTripParticipantOfflineFirst,
  type TripExpenseBundle,
} from '@/features/expenses/expense-service';
import type {
  ExpenseFormInput,
  ParticipantFormValues,
  SettlementFormInput,
} from '@/features/expenses/schemas';
import { useProfileQuery } from '@/features/profile/hooks/use-profile';
import { useAuthStore } from '@/stores/auth-store';
import type { ExpenseCategory } from '@/types/database';

export function tripExpensesQueryKey(tripId: string | undefined) {
  return ['expenses', tripId ?? 'none'] as const;
}

export function useTripExpenseBundleQuery(tripId: string | undefined) {
  const userId = useAuthStore((state) => state.user?.id);
  const profileQuery = useProfileQuery();
  const ownerName = profileQuery.data?.full_name ?? profileQuery.data?.username ?? null;

  return useQuery<TripExpenseBundle>({
    queryKey: tripExpensesQueryKey(tripId),
    queryFn: () => {
      if (!userId || !tripId) {
        return Promise.resolve({
          budgets: [],
          participants: [],
          expenses: [],
          settlements: [],
        });
      }
      return listTripExpenseBundleLocal(userId, tripId, ownerName);
    },
    enabled: Boolean(userId && tripId),
    staleTime: 10_000,
    networkMode: 'always',
  });
}

export function useCreateExpenseMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (input: ExpenseFormInput) => {
      if (!userId) {
        throw new Error('You must be signed in to add an expense.');
      }
      return createExpenseOfflineFirst(userId, tripId, input);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tripExpensesQueryKey(tripId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useUpdateExpenseMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: { expenseId: string; input: ExpenseFormInput }) => {
      if (!userId) {
        throw new Error('You must be signed in to edit an expense.');
      }
      return updateExpenseOfflineFirst(userId, params.expenseId, params.input);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tripExpensesQueryKey(tripId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useDeleteExpenseMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (expenseId: string) => {
      if (!userId) {
        throw new Error('You must be signed in to delete an expense.');
      }
      await deleteExpenseOfflineFirst(userId, expenseId);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tripExpensesQueryKey(tripId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useSaveBudgetPlanMutation(tripId: string, currency: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (plan: {
      overallLimitCents: number;
      alertThresholdPct: number;
      categoryLimits: Partial<Record<ExpenseCategory, number>>;
      autoAllocateSmart?: boolean;
    }) => {
      if (!userId) {
        throw new Error('You must be signed in to update trip budgets.');
      }
      return saveTripBudgetPlanOfflineFirst(userId, tripId, currency, plan);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tripExpensesQueryKey(tripId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useAddParticipantMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (values: ParticipantFormValues) => {
      if (!userId) {
        throw new Error('You must be signed in to add a traveler.');
      }
      return addTripParticipantOfflineFirst(userId, tripId, values);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tripExpensesQueryKey(tripId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useUpdateParticipantMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (params: { participantId: string; values: ParticipantFormValues }) => {
      if (!userId) {
        throw new Error('You must be signed in to update a traveler.');
      }
      return updateTripParticipantOfflineFirst(userId, params.participantId, params.values);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tripExpensesQueryKey(tripId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useRemoveParticipantMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (participantId: string) => {
      if (!userId) {
        throw new Error('You must be signed in to remove a traveler.');
      }
      await removeTripParticipantOfflineFirst(userId, tripId, participantId);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tripExpensesQueryKey(tripId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useRecordSettlementMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (input: SettlementFormInput) => {
      if (!userId) {
        throw new Error('You must be signed in to record a settlement.');
      }
      return recordSettlementOfflineFirst(userId, tripId, input);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tripExpensesQueryKey(tripId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}

export function useDeleteSettlementMutation(tripId: string) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async (settlementId: string) => {
      if (!userId) {
        throw new Error('You must be signed in to undo a settlement.');
      }
      await deleteSettlementOfflineFirst(userId, settlementId);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tripExpensesQueryKey(tripId) });
      void queryClient.invalidateQueries({ queryKey: ['sync'] });
    },
  });
}
