import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';

import {
  CURRENT_SQLITE_SCHEMA_VERSION,
  runSqliteMigrations,
} from '../src/database/sqlite-migrations.ts';
import { createAsyncWriteQueue } from '../src/database/sqlite-write-queue.ts';
import {
  CURATED_DISCOVERY_PLACES,
  mapDiscoveryCategoryToItineraryCategory,
  searchCuratedPlaces,
} from '../src/features/explore/curated-places.ts';
import {
  buildInitialStopFromPlace,
  buildTripInitialValuesFromPlace,
  extractTripGeoFromPlace,
} from '../src/features/explore/plan-trip-from-place.ts';
import { itineraryItemFormSchema } from '../src/features/itinerary/schemas.ts';
import { tripFormSchema } from '../src/features/trips/schemas.ts';
import {
  buildBoundingBoxGeoJson,
  buildBoundsAroundPoint,
  buildPlacesGeoJson,
  buildTripRouteGeoJson,
  clampZoom,
  computeBoundsFromPoints,
  estimateOfflinePackSizeMb,
  estimateTileCount,
  formatBytes,
  formatDistanceLabel,
  haversineDistanceKm,
  isPointInBounds,
  toMapboxBounds,
} from '../src/features/maps/geo-utils.ts';
import {
  isMapboxStyleAuthError,
  isTransientMapboxNetworkError,
  MAPBOX_STYLE_OPTIONS,
  OPEN_SATELLITE_STYLE_JSON,
  OPEN_VECTOR_STYLE_OPTIONS,
  parseConfiguredMapStyleProvider,
  resolveMapStyleUrl,
  resolveOfflineMapStyleUrl,
} from '../src/features/maps/map-styles.ts';
import {
  computeProvinceStats,
  detectProvincesFromTrips,
  getProvinceByCode,
  getTravelerRank,
  matchProvinceFromText,
  PHILIPPINE_PROVINCES,
  projectPhCoordToSvg,
} from '../src/features/maps/provinces-data.ts';

describe('Sprint 5: Philippines Visited Provinces Catalog & Passport Math', () => {
  it('includes all 82 Philippine provinces plus Metro Manila (83 total) with unique codes and valid coordinates', () => {
    assert.equal(PHILIPPINE_PROVINCES.length, 83);
    const codes = new Set(PHILIPPINE_PROVINCES.map((p) => p.code));
    assert.equal(codes.size, 83);

    for (const province of PHILIPPINE_PROVINCES) {
      assert.ok(province.lat >= 4.5 && province.lat <= 21.5, `Invalid lat for ${province.code}`);
      assert.ok(province.lng >= 116 && province.lng <= 127, `Invalid lng for ${province.code}`);
      const projected = projectPhCoordToSvg(province.lat, province.lng, 320, 500, 22);
      assert.ok(projected.x >= 22 && projected.x <= 298);
      assert.ok(projected.y >= 22 && projected.y <= 478);
    }

    const stats = computeProvinceStats([]);
    assert.equal(stats.totalProvinces, 83);
    assert.equal(stats.byIslandGroup.luzon.total, 39);
    assert.equal(stats.byIslandGroup.visayas.total, 16);
    assert.equal(stats.byIslandGroup.mindanao.total, 28);
  });

  it('matches famous Philippine destinations & aliases to their exact province and detects provinces from trips', () => {
    assert.equal(matchProvinceFromText('Siargao')?.code, 'PH-SUN');
    assert.equal(matchProvinceFromText('El Nido', 'Palawan')?.code, 'PH-PLW');
    assert.equal(matchProvinceFromText('Boracay White Beach')?.code, 'PH-AKL');
    assert.equal(matchProvinceFromText('Baguio City')?.code, 'PH-BEN');
    assert.equal(matchProvinceFromText('BGC, Taguig')?.code, 'PH-NCR');
    assert.equal(matchProvinceFromText('Tokyo, Japan'), null);
    assert.equal(getProvinceByCode('ph-plw')?.name, 'Palawan');

    const detected = detectProvincesFromTrips([
      {
        id: 't1',
        destination: 'Siargao',
        destination_region: 'Surigao del Norte',
        destination_country: 'Philippines',
        start_date: '2026-01-10',
        province_code: null,
        deleted_at: null,
      },
      {
        id: 't2',
        destination: 'El Nido',
        destination_region: 'Palawan',
        destination_country: 'Philippines',
        start_date: '2026-02-14',
        province_code: null,
        deleted_at: null,
      },
      {
        id: 't3',
        destination: 'Coron',
        destination_region: 'Palawan',
        destination_country: 'Philippines',
        start_date: '2026-04-01',
        province_code: null,
        deleted_at: null,
      },
      {
        id: 't4',
        destination: 'Deleted Boracay',
        destination_region: 'Aklan',
        destination_country: 'Philippines',
        start_date: '2026-03-01',
        province_code: null,
        deleted_at: '2026-03-02T00:00:00Z',
      },
    ]);

    assert.equal(detected.length, 2);
    const palawan = detected.find((m) => m.province.code === 'PH-PLW');
    assert.ok(palawan);
    assert.equal(palawan.tripIds.length, 2);
    assert.equal(palawan.latestTripDate, '2026-04-01');
  });

  it('computes passport percentages, island-group progress, and traveler ranks accurately', () => {
    const stats = computeProvinceStats([
      { province_code: 'PH-NCR', status: 'visited', deleted_at: null },
      { province_code: 'PH-PLW', status: 'visited', deleted_at: null },
      { province_code: 'PH-CEB', status: 'visited', deleted_at: null },
      { province_code: 'PH-SUN', status: 'wishlist', deleted_at: null },
      { province_code: 'PH-BTN', status: 'visited', deleted_at: '2026-01-01T00:00:00Z' },
    ]);

    assert.equal(stats.visitedCount, 3);
    assert.equal(stats.wishlistCount, 1);
    assert.equal(stats.byIslandGroup.luzon.visited, 2);
    assert.equal(stats.byIslandGroup.visayas.visited, 1);
    assert.equal(stats.byIslandGroup.mindanao.wishlist, 1);

    assert.equal(getTravelerRank(0).title, 'First-Time Flyer');
    assert.equal(getTravelerRank(3).title, 'Weekend Wanderer');
    assert.equal(getTravelerRank(12).title, 'Trail Explorer');
    assert.equal(getTravelerRank(30).title, 'Island Hopper');
    assert.equal(getTravelerRank(55).title, 'Archipelago Master');
    assert.equal(getTravelerRank(83).title, 'Lakbay Legend');
  });
});

describe('Sprint 5: Geospatial Utilities, Offline Tile Estimates & GeoJSON Builders', () => {
  it('computes Haversine distances, bounding boxes, and tile/MB estimates accurately', () => {
    const manila = { latitude: 14.5995, longitude: 120.9842 };
    const cebu = { latitude: 10.3157, longitude: 123.8854 };
    const km = haversineDistanceKm(manila, cebu);
    assert.ok(km > 550 && km < 600, `Expected Manila-Cebu distance ~572km, got ${km}`);

    assert.equal(formatDistanceLabel(0.45), '450 m away');
    assert.equal(formatDistanceLabel(12.34), '12.3 km away');
    assert.equal(formatDistanceLabel(572.4), '572 km away');
    assert.equal(clampZoom(25, 3, 17), 17);
    assert.equal(formatBytes(512 * 1024), '512 KB');
    assert.equal(formatBytes(14.5 * 1024 * 1024), '14.5 MB');

    const siargaoBox = buildBoundsAroundPoint({ latitude: 9.8126, longitude: 126.1656 }, 18);
    assert.equal(isPointInBounds({ latitude: 9.8126, longitude: 126.1656 }, siargaoBox), true);
    assert.equal(isPointInBounds(manila, siargaoBox), false);

    const mapboxBounds = toMapboxBounds(siargaoBox);
    assert.equal(mapboxBounds[0][0], siargaoBox.neLng);
    assert.equal(mapboxBounds[0][1], siargaoBox.neLat);
    assert.equal(mapboxBounds[1][0], siargaoBox.swLng);
    assert.equal(mapboxBounds[1][1], siargaoBox.swLat);

    const tiles = estimateTileCount(siargaoBox, 9, 13);
    assert.ok(tiles > 5 && tiles < 5000);
    const mb = estimateOfflinePackSizeMb(siargaoBox, 9, 13);
    assert.ok(mb > 1.5 && mb < 200);

    const fitBox = computeBoundsFromPoints([manila, cebu]);
    assert.ok(fitBox);
    assert.ok(isPointInBounds(manila, fitBox));
    assert.ok(isPointInBounds(cebu, fitBox));
  });

  it('builds valid GeoJSON feature collections for pins, trip routes, and offline pack bounds', () => {
    const placesGeo = buildPlacesGeoJson([
      {
        id: 'p1',
        title: 'Cloud 9',
        latitude: 9.8126,
        longitude: 126.1656,
        category: 'beach',
        kind: 'place',
        isSelected: true,
      },
    ]);
    assert.equal(placesGeo.type, 'FeatureCollection');
    assert.equal(placesGeo.features.length, 1);
    assert.deepEqual(placesGeo.features[0].geometry.coordinates, [126.1656, 9.8126]);

    const emptyRoute = buildTripRouteGeoJson([{ latitude: 9.8, longitude: 126.1 }]);
    assert.equal(emptyRoute.features.length, 0);

    const routeGeo = buildTripRouteGeoJson([
      { latitude: 9.8126, longitude: 126.1656 },
      { latitude: 9.8749, longitude: 125.9598 },
    ]);
    assert.equal(routeGeo.features.length, 1);
    assert.equal(routeGeo.features[0].geometry.type, 'LineString');

    const boxGeo = buildBoundingBoxGeoJson({
      neLat: 10.1,
      neLng: 126.2,
      swLat: 9.7,
      swLng: 125.9,
    });
    assert.equal(boxGeo.features[0].geometry.type, 'Polygon');
    assert.equal(boxGeo.features[0].geometry.coordinates[0].length, 5);
  });
});

describe('Sprint 5: Curated Offline Discovery Catalog & SQLite v3 Migrations', () => {
  it('filters curated places by query, category, and province code offline', () => {
    assert.ok(CURATED_DISCOVERY_PLACES.length >= 25);

    const siargaoSpots = searchCuratedPlaces({ query: 'siargao' });
    assert.ok(siargaoSpots.length >= 3);
    assert.ok(siargaoSpots.every((p) => p.provinceCode === 'PH-SUN'));

    const beaches = searchCuratedPlaces({ category: 'beach' });
    assert.ok(beaches.length >= 5);
    assert.ok(beaches.every((p) => p.category === 'beach'));

    const palawanOnly = searchCuratedPlaces({ provinceCode: 'PH-PLW' });
    assert.ok(palawanOnly.length >= 3);

    assert.equal(mapDiscoveryCategoryToItineraryCategory('cafe'), 'food');
    assert.equal(mapDiscoveryCategoryToItineraryCategory('stay'), 'stay');
    assert.equal(mapDiscoveryCategoryToItineraryCategory('beach'), 'activity');
  });

  it('upgrades SQLite cleanly to v3 with visited provinces, places cache, and offline map packs', async () => {
    let userVersion = 0;
    const executedSql = [];

    const fakeDb = {
      async execAsync(sql) {
        executedSql.push(sql);
        const match = /PRAGMA user_version = (\d+)/.exec(sql);
        if (match) {
          userVersion = Number(match[1]);
        }
      },
      async getFirstAsync(sql) {
        if (sql.includes('PRAGMA user_version')) {
          return { user_version: userVersion };
        }
        return null;
      },
      async getAllAsync() {
        return [];
      },
    };

    const finalVersion = await runSqliteMigrations(fakeDb);
    assert.equal(finalVersion, CURRENT_SQLITE_SCHEMA_VERSION);
    assert.equal(finalVersion, 3);
    assert.ok(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS local_visited_provinces')));
    assert.ok(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS local_places_cache')));
    assert.ok(executedSql.some((s) => s.includes('CREATE TABLE IF NOT EXISTS local_offline_map_packs')));
  });
});

describe('Sprint 5: Security, Runtime Safety & High-Concurrency Backend Contracts', () => {
  it('never eagerly imports @rnmapbox/maps and never exposes Google Places API keys on the mobile client', () => {
    const runtimeSrc = readFileSync(
      resolve('src/features/maps/mapbox-runtime.ts'),
      'utf8'
    );
    assert.doesNotMatch(runtimeSrc, /^import\s+.*from\s+['"]@rnmapbox\/maps['"]/m);
    assert.match(runtimeSrc, /NativeModules\?\.RNMBXModule/);
    assert.match(runtimeSrc, /NativeModules\?\.RNMBXOfflineModule/);

    const placesClientSrc = readFileSync(
      resolve('src/features/explore/places-service.ts'),
      'utf8'
    );
    assert.doesNotMatch(placesClientSrc, /GOOGLE_PLACES_API_KEY/);
    assert.doesNotMatch(placesClientSrc, /GEOAPIFY_API_KEY/);
    assert.doesNotMatch(placesClientSrc, /places\.googleapis\.com/);
    assert.doesNotMatch(placesClientSrc, /api\.geoapify\.com/);
    assert.match(placesClientSrc, /functions\.invoke\('places-proxy'/);

    // Ensure react-native-svg and expo-location are never eagerly imported on pre-rebuild APKs
    const svgRuntimeSrc = readFileSync(resolve('src/features/maps/svg-runtime.ts'), 'utf8');
    assert.doesNotMatch(svgRuntimeSrc, /^import\s+.*from\s+['"]react-native-svg['"]/m);
    assert.match(svgRuntimeSrc, /UIManager\?\.hasViewManagerConfig/);
    assert.match(svgRuntimeSrc, /RNSVGLine/);
    assert.match(svgRuntimeSrc, /RNSVGSvgViewAndroid/);

    const mapboxCanvasSrc = readFileSync(
      resolve('src/features/maps/components/mapbox-canvas.tsx'),
      'utf8'
    );
    assert.doesNotMatch(mapboxCanvasSrc, /^import\s+.*from\s+['"]react-native-svg['"]/m);
    assert.match(mapboxCanvasSrc, /getReactNativeSvgModule/);
    assert.match(mapboxCanvasSrc, /renderPureViewLayer/);

    const visitedMapSrc = readFileSync(
      resolve('src/features/maps/components/visited-provinces-map.tsx'),
      'utf8'
    );
    assert.doesNotMatch(visitedMapSrc, /^import\s+.*from\s+['"]react-native-svg['"]/m);
    assert.match(visitedMapSrc, /getReactNativeSvgModule/);
    assert.match(visitedMapSrc, /purePhCanvas/);

    const locationRuntimeSrc = readFileSync(
      resolve('src/features/maps/location-runtime.ts'),
      'utf8'
    );
    assert.doesNotMatch(locationRuntimeSrc, /^import\s+.*from\s+['"]expo-location['"]/m);
    assert.match(locationRuntimeSrc, /requireOptionalNativeModule\('ExpoLocation'\)/);

    const exploreScreenSrc = readFileSync(resolve('src/app/(tabs)/explore.tsx'), 'utf8');
    assert.doesNotMatch(exploreScreenSrc, /^import\s+.*from\s+['"]expo-location['"]/m);
    assert.match(exploreScreenSrc, /getOptionalExpoLocation/);
  });

  it('secures places-proxy with JWT auth, Postgres rate limiting, shared PostGIS cache, and Geoapify + Photon/Overpass failover', () => {
    const edgeFnSrc = readFileSync(
      resolve('supabase/functions/places-proxy/index.ts'),
      'utf8'
    );
    assert.match(edgeFnSrc, /Deno\.env\.get\('GOOGLE_PLACES_API_KEY'\)/);
    assert.match(edgeFnSrc, /Deno\.env\.get\('GEOAPIFY_API_KEY'\)/);
    assert.match(edgeFnSrc, /https:\/\/api\.geoapify\.com/);
    assert.match(edgeFnSrc, /https:\/\/photon\.komoot\.io\/api\//);
    assert.match(edgeFnSrc, /https:\/\/overpass-api\.de\/api\/interpreter/);
    assert.match(edgeFnSrc, /https:\/\/nominatim\.openstreetmap\.org\/lookup/);
    assert.match(edgeFnSrc, /userClient\.auth\.getUser\(\)/);
    assert.match(edgeFnSrc, /check_and_increment_rate_limit/);
    assert.match(edgeFnSrc, /from\('places_cache'\)/);
    assert.match(edgeFnSrc, /X-Goog-FieldMask/);

    // Ensure itinerary stops accept long Geoapify IDs and OSM IDs cleanly
    const longGeoapifyId = `geoapify:${'a1b2c3d4'.repeat(30)}`;
    const parsedGeo = itineraryItemFormSchema.safeParse({
      title: 'El Nido Lagoon Tour',
      category: 'activity',
      day_date: '2026-06-12',
      start_time: '09:00',
      location_name: 'El Nido, Palawan',
      latitude: 11.1955,
      longitude: 119.4076,
      google_place_id: longGeoapifyId,
      notes: '',
      estimated_cost: null,
      booking_ref: '',
    });
    assert.equal(parsedGeo.success, true);

    const parsedOsm = itineraryItemFormSchema.safeParse({
      title: 'Cloud 9 Boardwalk',
      category: 'sightseeing',
      day_date: '2026-06-13',
      start_time: '17:00',
      location_name: 'General Luna, Siargao',
      latitude: 9.8126,
      longitude: 126.1656,
      google_place_id: 'osm:N1234567890',
      notes: '',
      estimated_cost: null,
      booking_ref: '',
    });
    assert.equal(parsedOsm.success, true);

    const migrationSrc = readFileSync(
      resolve('supabase/migrations/20261222000006_maps_places_and_visited_provinces.sql'),
      'utf8'
    );
    assert.match(migrationSrc, /CREATE EXTENSION IF NOT EXISTS postgis/i);
    assert.match(migrationSrc, /CREATE TABLE IF NOT EXISTS public\.visited_provinces/i);
    assert.match(migrationSrc, /ALTER TABLE public\.visited_provinces ENABLE ROW LEVEL SECURITY/i);
    assert.match(migrationSrc, /ALTER TABLE public\.visited_provinces REPLICA IDENTITY FULL/i);
    assert.match(migrationSrc, /ALTER PUBLICATION powersync ADD TABLE public\.visited_provinces/i);
    assert.match(migrationSrc, /USING GIST \(location\)/i);
    assert.match(migrationSrc, /CREATE OR REPLACE FUNCTION public\.check_and_increment_rate_limit/i);
    assert.match(migrationSrc, /CREATE OR REPLACE FUNCTION public\.upsert_visited_province_versioned/i);

    const syncStreams = readFileSync(resolve('powersync/sync-rules.yaml'), 'utf8');
    assert.match(syncStreams, /FROM visited_provinces/);
    assert.match(syncStreams, /WHERE user_id = auth\.user_id\(\)/);
  });

  it('uses networkMode always across Sprint 5 offline-first hooks so stamping and offline packs never hang offline', () => {
    const hooksSrc = readFileSync(resolve('src/features/maps/hooks/use-maps.ts'), 'utf8');
    const matches = hooksSrc.match(/networkMode:\s*'always'/g) ?? [];
    assert.equal(matches.length, 7);

    const exploreHooksSrc = readFileSync(
      resolve('src/features/explore/hooks/use-explore.ts'),
      'utf8'
    );
    const exploreMatches = exploreHooksSrc.match(/networkMode:\s*'always'/g) ?? [];
    assert.equal(exploreMatches.length, 2);
  });

  it('classifies Mapbox 401/TokenRevoked auth errors cleanly and fails over to OpenFreeMap/CARTO/Esri styles without LogBox spam', () => {
    assert.equal(MAPBOX_STYLE_OPTIONS.length, 4);
    assert.equal(OPEN_VECTOR_STYLE_OPTIONS.length, 4);

    // Detects Mapbox 401/403/TokenRevoked while ignoring offline DNS errors
    assert.equal(
      isMapboxStyleAuthError(
        "RNMBXMapView | Map load failed: Failed to load style 'mapbox://styles/mapbox/streets-v12': HTTP status code 401."
      ),
      true
    );
    assert.equal(isMapboxStyleAuthError('{"code":"TokenRevoked"}'), true);
    assert.equal(isMapboxStyleAuthError('Unable to resolve host "api.mapbox.com"'), false);
    assert.equal(
      isTransientMapboxNetworkError('Unable to resolve host "api.mapbox.com": No address associated with hostname'),
      true
    );
    assert.equal(
      isTransientMapboxNetworkError('HTTP status code 401'),
      false
    );

    // Style provider config parsing & URL resolution
    assert.equal(parseConfiguredMapStyleProvider(undefined), 'auto');
    assert.equal(parseConfiguredMapStyleProvider('open'), 'open-vector');
    assert.equal(parseConfiguredMapStyleProvider('mapbox'), 'mapbox');
    assert.equal(resolveMapStyleUrl('streets', 'mapbox'), 'mapbox://styles/mapbox/streets-v12');
    assert.equal(
      resolveMapStyleUrl('streets', 'open-vector'),
      'https://tiles.openfreemap.org/styles/liberty'
    );
    assert.equal(
      resolveMapStyleUrl('dark', 'open-vector'),
      'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'
    );

    // Satellite open style is valid Style Spec v8 JSON with glyphs & Esri raster sources,
    // while offline pack URL resolution always returns a remote URL (never inline JSON)
    const satStyle = JSON.parse(OPEN_SATELLITE_STYLE_JSON);
    assert.equal(satStyle.version, 8);
    assert.match(satStyle.glyphs, /tiles\.openfreemap\.org\/fonts/);
    assert.ok(satStyle.sources['esri-world-imagery']);
    assert.equal(
      resolveOfflineMapStyleUrl('satellite', 'open-vector'),
      'https://tiles.openfreemap.org/styles/liberty'
    );

    // Runtime & UI contracts for Logger suppression + onMapLoadingError + offline fallback
    const runtimeSrc = readFileSync(resolve('src/features/maps/mapbox-runtime.ts'), 'utf8');
    assert.match(runtimeSrc, /setLogCallback/);
    assert.match(runtimeSrc, /markMapboxStyleAuthFailed/);

    const canvasSrc = readFileSync(
      resolve('src/features/maps/components/mapbox-canvas.tsx'),
      'utf8'
    );
    assert.match(canvasSrc, /onMapLoadingError/);
    assert.match(canvasSrc, /subscribeMapStyleProvider/);
    assert.match(canvasSrc, /Noto Sans Regular/);

    const offlineSrc = readFileSync(
      resolve('src/features/maps/offline-maps-service.ts'),
      'utf8'
    );
    assert.match(offlineSrc, /isMapboxStyleAuthError/);
    assert.match(offlineSrc, /saveOfflineGuideFallback/);
  });

  it('serializes concurrent SQLite writes and transactions so nested transaction errors never happen', async () => {
    const queue = createAsyncWriteQueue();
    let inTransaction = false;
    let maxConcurrentTransactions = 0;
    let activeTransactions = 0;
    const events = [];

    const strictSqliteMock = {
      async withTransactionAsync(task) {
        if (inTransaction) {
          throw new Error('cannot start a transaction within a transaction');
        }
        inTransaction = true;
        activeTransactions += 1;
        maxConcurrentTransactions = Math.max(maxConcurrentTransactions, activeTransactions);
        try {
          await task();
        } finally {
          activeTransactions -= 1;
          inTransaction = false;
        }
      },
    };

    const delay = (ms) => new Promise((r) => setTimeout(r, ms));

    const results = await Promise.allSettled([
      queue.runTransaction(strictSqliteMock, async () => {
        events.push('tx1:start');
        await delay(15);
        events.push('tx1:end');
        return 'ok-1';
      }),
      queue.runTransaction(strictSqliteMock, async () => {
        events.push('tx2:start');
        await delay(10);
        throw new Error('simulated-tx-failure');
      }),
      queue.run(async () => {
        assert.equal(inTransaction, false);
        events.push('single-write');
        return 'ok-write';
      }),
      queue.runTransaction(strictSqliteMock, async () => {
        events.push('tx3:start');
        await delay(5);
        events.push('tx3:end');
        return 'ok-3';
      }),
    ]);

    assert.equal(maxConcurrentTransactions, 1);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[0].value, 'ok-1');
    assert.equal(results[1].status, 'rejected');
    assert.match(String(results[1].reason?.message), /simulated-tx-failure/);
    assert.equal(results[2].status, 'fulfilled');
    assert.equal(results[2].value, 'ok-write');
    assert.equal(results[3].status, 'fulfilled');
    assert.equal(results[3].value, 'ok-3');
    assert.deepEqual(events, ['tx1:start', 'tx1:end', 'tx2:start', 'single-write', 'tx3:start', 'tx3:end']);

    // Contract check: local-store must never invoke raw db.withTransactionAsync directly
    const localStoreSrc = readFileSync(resolve('src/database/local-store.ts'), 'utf8');
    assert.doesNotMatch(localStoreSrc, /db\.withTransactionAsync\(/);
    assert.match(localStoreSrc, /sqliteWriteQueue\.runTransaction\(/);

    // Contract check: PowerSync mirror is single-flight and catches background timer errors
    const psManagerSrc = readFileSync(
      resolve('src/database/powersync/powersync-manager.ts'),
      'utf8'
    );
    assert.match(psManagerSrc, /mirrorInFlightPromise/);
    assert.match(psManagerSrc, /mirrorPowerSyncSnapshotToLocalStore\(activeUserId\)\.catch\(/);
  });

  it('builds pre-filled new trip values and Day 1 stops from discovered places and wires both existing & new trip actions', () => {
    const cloud9 = CURATED_DISCOVERY_PLACES.find((p) => p.id === 'curated:cloud9-siargao');
    const bigLagoon = CURATED_DISCOVERY_PLACES.find((p) => p.name.includes('Big Lagoon'));
    assert.ok(cloud9);
    assert.ok(bigLagoon);

    const siargaoTrip = buildTripInitialValuesFromPlace(cloud9, {
      currency: 'PHP',
      todayIso: '2026-12-23',
      provinceEmoji: '🌊',
    });
    assert.equal(tripFormSchema.safeParse(siargaoTrip).success, true);
    assert.equal(siargaoTrip.title, 'Siargao Trip');
    assert.equal(siargaoTrip.destination, 'General Luna, Siargao');
    assert.equal(siargaoTrip.destination_region, 'Surigao del Norte');
    assert.equal(siargaoTrip.destination_country, 'Philippines');
    assert.equal(siargaoTrip.cover_theme, 'lagoon');
    assert.equal(siargaoTrip.cover_emoji, '🌊');

    const elNidoTrip = buildTripInitialValuesFromPlace(bigLagoon, {
      currency: 'PHP',
      todayIso: '2026-12-23',
      provinceEmoji: '🏝️',
    });
    assert.equal(tripFormSchema.safeParse(elNidoTrip).success, true);
    assert.equal(elNidoTrip.title, 'El Nido Trip');
    assert.equal(elNidoTrip.destination, 'El Nido, Palawan');

    const stop = buildInitialStopFromPlace(cloud9, siargaoTrip.start_date);
    assert.equal(itineraryItemFormSchema.safeParse(stop).success, true);
    assert.equal(stop.title, 'Cloud 9 Surfing Area');
    assert.equal(stop.day_date, siargaoTrip.start_date);
    assert.equal(stop.latitude, cloud9.latitude);
    assert.equal(stop.longitude, cloud9.longitude);

    const geo = extractTripGeoFromPlace(cloud9);
    assert.equal(geo.latitude, cloud9.latitude);
    assert.equal(geo.longitude, cloud9.longitude);
    assert.equal(geo.province_code, 'PH-SUN');

    const sheetSrc = readFileSync(
      resolve('src/features/explore/components/place-detail-sheet.tsx'),
      'utf8'
    );
    assert.match(sheetSrc, /Add to Existing Trip/);
    assert.match(sheetSrc, /Start a New Trip Here/);
    assert.match(sheetSrc, /New trip/);
    assert.match(sheetSrc, /setPendingTripSeedPlace/);

    const createScreenSrc = readFileSync(resolve('src/app/trips/create.tsx'), 'utf8');
    assert.match(createScreenSrc, /fromPlace/);
    assert.match(createScreenSrc, /buildTripInitialValuesFromPlace/);
    assert.match(createScreenSrc, /buildInitialStopFromPlace/);
    assert.match(createScreenSrc, /createItineraryItemOfflineFirst/);
  });
});
