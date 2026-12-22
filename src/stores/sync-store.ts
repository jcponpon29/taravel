import { create } from 'zustand';

import type { TripStatusFilter } from '@/features/trips/constants';

interface SyncStoreState {
  isSyncing: boolean;
  pendingCount: number;
  conflictCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  dashboardFilter: TripStatusFilter;
  searchQuery: string;
  setSyncing: (isSyncing: boolean) => void;
  setSyncStats: (stats: {
    pendingCount: number;
    conflictCount: number;
    lastSyncedAt?: string | null;
    lastError?: string | null;
  }) => void;
  setDashboardFilter: (filter: TripStatusFilter) => void;
  setSearchQuery: (query: string) => void;
  reset: () => void;
}

export const useSyncStore = create<SyncStoreState>((set) => ({
  isSyncing: false,
  pendingCount: 0,
  conflictCount: 0,
  lastSyncedAt: null,
  lastError: null,
  dashboardFilter: 'all',
  searchQuery: '',

  setSyncing(isSyncing) {
    set({ isSyncing });
  },

  setSyncStats({ pendingCount, conflictCount, lastSyncedAt, lastError }) {
    set((state) => ({
      pendingCount,
      conflictCount,
      lastSyncedAt: lastSyncedAt !== undefined ? lastSyncedAt : state.lastSyncedAt,
      lastError: lastError !== undefined ? lastError : state.lastError,
    }));
  },

  setDashboardFilter(dashboardFilter) {
    set({ dashboardFilter });
  },

  setSearchQuery(searchQuery) {
    set({ searchQuery });
  },

  reset() {
    set({
      isSyncing: false,
      pendingCount: 0,
      conflictCount: 0,
      lastSyncedAt: null,
      lastError: null,
      dashboardFilter: 'all',
      searchQuery: '',
    });
  },
}));
