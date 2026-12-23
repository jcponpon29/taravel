import { create } from 'zustand';

import type { DiscoveryCategory, DiscoveryPlace } from '@/features/explore/curated-places';
import type { GeoCoordinate } from '@/features/maps/geo-utils';
import type { MapStyleKey } from '@/features/maps/mapbox-runtime';

export type ExploreSubTab = 'map' | 'provinces' | 'offline';
export type IslandFilterKey = 'all' | 'luzon' | 'visayas' | 'mindanao';

interface ExploreStoreState {
  activeTab: ExploreSubTab;
  mapStyle: MapStyleKey;
  searchQuery: string;
  selectedCategory: DiscoveryCategory;
  selectedPlace: DiscoveryPlace | null;
  pendingTripSeedPlace: DiscoveryPlace | null;
  selectedProvinceCode: string | null;
  islandFilter: IslandFilterKey;
  nearOnly: boolean;
  wifiOnlyDownloads: boolean;
  cameraCenter: GeoCoordinate;
  cameraZoom: number;
  userLocation: GeoCoordinate | null;
  setActiveTab: (tab: ExploreSubTab) => void;
  setMapStyle: (style: MapStyleKey) => void;
  setSearchQuery: (query: string) => void;
  setSelectedCategory: (category: DiscoveryCategory) => void;
  setSelectedPlace: (place: DiscoveryPlace | null) => void;
  setPendingTripSeedPlace: (place: DiscoveryPlace | null) => void;
  setSelectedProvinceCode: (code: string | null) => void;
  setIslandFilter: (filter: IslandFilterKey) => void;
  setNearOnly: (nearOnly: boolean) => void;
  setWifiOnlyDownloads: (wifiOnly: boolean) => void;
  focusCamera: (center: GeoCoordinate, zoom?: number) => void;
  setUserLocation: (coords: GeoCoordinate | null) => void;
}

// Default centered over the Philippine archipelago (Visayas / Luzon midpoint)
export const DEFAULT_PH_CENTER: GeoCoordinate = {
  latitude: 12.2,
  longitude: 122.4,
};

export const useExploreStore = create<ExploreStoreState>((set) => ({
  activeTab: 'map',
  mapStyle: 'streets',
  searchQuery: '',
  selectedCategory: 'all',
  selectedPlace: null,
  pendingTripSeedPlace: null,
  selectedProvinceCode: null,
  islandFilter: 'all',
  nearOnly: false,
  wifiOnlyDownloads: false,
  cameraCenter: DEFAULT_PH_CENTER,
  cameraZoom: 5.2,
  userLocation: null,

  setActiveTab(activeTab) {
    set({ activeTab });
  },
  setMapStyle(mapStyle) {
    set({ mapStyle });
  },
  setSearchQuery(searchQuery) {
    set({ searchQuery });
  },
  setSelectedCategory(selectedCategory) {
    set({ selectedCategory });
  },
  setSelectedPlace(selectedPlace) {
    set((state) => ({
      selectedPlace,
      cameraCenter: selectedPlace
        ? { latitude: selectedPlace.latitude, longitude: selectedPlace.longitude }
        : state.cameraCenter,
      cameraZoom: selectedPlace ? Math.max(state.cameraZoom, 11.5) : state.cameraZoom,
    }));
  },
  setPendingTripSeedPlace(pendingTripSeedPlace) {
    set({ pendingTripSeedPlace });
  },
  setSelectedProvinceCode(selectedProvinceCode) {
    set({ selectedProvinceCode });
  },
  setIslandFilter(islandFilter) {
    set({ islandFilter });
  },
  setNearOnly(nearOnly) {
    set({ nearOnly });
  },
  setWifiOnlyDownloads(wifiOnlyDownloads) {
    set({ wifiOnlyDownloads });
  },
  focusCamera(cameraCenter, zoom) {
    set((state) => ({
      cameraCenter,
      cameraZoom: zoom ?? state.cameraZoom,
    }));
  },
  setUserLocation(userLocation) {
    set({ userLocation });
  },
}));
