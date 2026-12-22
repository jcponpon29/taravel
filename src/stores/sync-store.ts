import { create } from 'zustand';

import type { TripStatusFilter } from '@/features/trips/constants';

export type SyncDriverMode = 'powersync' | 'sqlite-outbox';

interface SyncStoreState {
  isSyncing: boolean;
  pendingCount: number;
  conflictCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  syncDriver: SyncDriverMode;
  powerSyncConfigured: boolean;
  powerSyncNativeReady: boolean;
  powerSyncConnected: boolean;
  powerSyncDownloading: boolean;
  powerSyncUploading: boolean;
  syncCenterVisible: boolean;
  activeConflictId: string | null;
  dashboardFilter: TripStatusFilter;
  searchQuery: string;
  setSyncing: (isSyncing: boolean) => void;
  setSyncStats: (stats: {
    pendingCount: number;
    conflictCount: number;
    lastSyncedAt?: string | null;
    lastError?: string | null;
  }) => void;
  setPowerSyncRuntime: (runtime: {
    driver: SyncDriverMode;
    configured: boolean;
    nativeReady: boolean;
  }) => void;
  setPowerSyncStatus: (status: {
    connected: boolean;
    downloading: boolean;
    uploading: boolean;
    lastSyncedAt?: string | null;
    lastError?: string | null;
  }) => void;
  openSyncCenter: () => void;
  closeSyncCenter: () => void;
  openConflictResolver: (conflictId: string) => void;
  closeConflictResolver: () => void;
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
  syncDriver: 'sqlite-outbox',
  powerSyncConfigured: false,
  powerSyncNativeReady: false,
  powerSyncConnected: false,
  powerSyncDownloading: false,
  powerSyncUploading: false,
  syncCenterVisible: false,
  activeConflictId: null,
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

  setPowerSyncRuntime({ driver, configured, nativeReady }) {
    set({
      syncDriver: driver,
      powerSyncConfigured: configured,
      powerSyncNativeReady: nativeReady,
    });
  },

  setPowerSyncStatus({ connected, downloading, uploading, lastSyncedAt, lastError }) {
    set((state) => ({
      powerSyncConnected: connected,
      powerSyncDownloading: downloading,
      powerSyncUploading: uploading,
      lastSyncedAt: lastSyncedAt !== undefined ? lastSyncedAt : state.lastSyncedAt,
      lastError: lastError !== undefined ? lastError : state.lastError,
    }));
  },

  openSyncCenter() {
    set({ syncCenterVisible: true });
  },

  closeSyncCenter() {
    set({ syncCenterVisible: false });
  },

  openConflictResolver(conflictId) {
    set({ activeConflictId: conflictId, syncCenterVisible: false });
  },

  closeConflictResolver() {
    set({ activeConflictId: null });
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
      powerSyncConnected: false,
      powerSyncDownloading: false,
      powerSyncUploading: false,
      syncCenterVisible: false,
      activeConflictId: null,
      dashboardFilter: 'all',
      searchQuery: '',
    });
  },
}));
