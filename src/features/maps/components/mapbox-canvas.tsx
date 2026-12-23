import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import {
  buildBoundingBoxGeoJson,
  buildPlacesGeoJson,
  buildTripRouteGeoJson,
  clampZoom,
  type BoundingBox,
  type GeoCoordinate,
  type MapPinFeature,
} from '@/features/maps/geo-utils';
import {
  getActiveMapStyleProvider,
  getMapboxRuntimeInfo,
  getMapboxSdk,
  getMapboxStyleUrl,
  isMapboxStyleAuthError,
  isTransientMapboxNetworkError,
  MAPBOX_STYLE_OPTIONS,
  markMapboxStyleAuthFailed,
  subscribeMapStyleProvider,
  type MapStyleKey,
  type MapStyleProvider,
} from '@/features/maps/mapbox-runtime';
import { getReactNativeSvgModule } from '@/features/maps/svg-runtime';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

export interface MapboxCanvasProps {
  center: GeoCoordinate;
  zoom: number;
  styleKey: MapStyleKey;
  pins: readonly MapPinFeature[];
  routePoints?: readonly GeoCoordinate[];
  highlightBounds?: BoundingBox | null;
  userLocation?: GeoCoordinate | null;
  height?: number;
  onSelectPin?: (pinId: string) => void;
  onStyleChange?: (style: MapStyleKey) => void;
  onLocateMe?: () => void;
  onZoomChange?: (nextZoom: number) => void;
  showStyleSwitcher?: boolean;
}

const PIN_COLOR_BY_CATEGORY: Record<string, string> = {
  beach: '#0EA5E9',
  sightseeing: '#2563EB',
  nature: '#16A34A',
  food: '#EA580C',
  cafe: '#B45309',
  stay: '#7C3AED',
  hidden_gem: '#DB2777',
  trip: '#0F8A7B',
  flight: '#0A7CFF',
  transport: '#0284C7',
  shopping: '#D946EF',
  activity: '#10B981',
};

function getPinColor(pin: MapPinFeature): string {
  if (pin.kind === 'trip') {
    return '#0F8A7B';
  }
  return PIN_COLOR_BY_CATEGORY[pin.category] ?? '#0A7CFF';
}

/**
 * Interactive Mapbox GL map with automatic runtime-safe fallback canvas.
 * - Uses native `@rnmapbox/maps` (MapView, Camera, ShapeSource, CircleLayer, LineLayer,
 *   SymbolLayer, UserLocation) whenever the native module is compiled and `EXPO_PUBLIC_MAPBOX_TOKEN`
 *   is configured.
 * - Renders a clean, zoomable interactive SVG vector canvas on web or pre-rebuild dev builds so
 *   Explore & Trip Route Maps remain 100% interactive with zero runtime errors.
 */
export function MapboxCanvas({
  center,
  zoom,
  styleKey,
  pins,
  routePoints = [],
  highlightBounds = null,
  userLocation = null,
  height = 340,
  onSelectPin,
  onStyleChange,
  onLocateMe,
  onZoomChange,
  showStyleSwitcher = true,
}: MapboxCanvasProps) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';

  const runtime = useMemo(() => getMapboxRuntimeInfo(), []);
  const mapboxSdk = useMemo(() => getMapboxSdk(), []);
  const svgMod = useMemo(() => getReactNativeSvgModule(), []);
  const styleProvider = useSyncExternalStore(
    subscribeMapStyleProvider,
    getActiveMapStyleProvider,
    getActiveMapStyleProvider
  );
  const [failedProvider, setFailedProvider] = useState<MapStyleProvider | null>(null);
  const nativeMapFailed = failedProvider === styleProvider;
  const [fallbackZoomOffset, setFallbackZoomOffset] = useState(0);
  const [canvasLayout, setCanvasLayout] = useState<{ width: number; height: number }>({
    width: 360,
    height: Math.max(240, height),
  });

  const effectiveZoom = clampZoom(zoom + fallbackZoomOffset, 3, 17);
  const styleUrl = getMapboxStyleUrl(styleKey, styleProvider);

  const pinsGeoJson = useMemo(() => buildPlacesGeoJson(pins), [pins]);
  const routeGeoJson = useMemo(() => buildTripRouteGeoJson(routePoints), [routePoints]);
  const boundsGeoJson = useMemo(
    () => (highlightBounds ? buildBoundingBoxGeoJson(highlightBounds) : null),
    [highlightBounds]
  );

  // Project pins onto the fallback viewport centered around `center` & `effectiveZoom`
  const svgProjection = useMemo(() => {
    const viewW = Math.max(240, canvasLayout.width);
    const viewH = Math.max(240, canvasLayout.height);
    const latSpan = Math.max(0.08, 22 / 2 ** (effectiveZoom - 4.4));
    const lngSpan = latSpan * (viewW / viewH);

    const project = (coord: GeoCoordinate) => {
      const x = ((coord.longitude - (center.longitude - lngSpan / 2)) / lngSpan) * viewW;
      const y = (((center.latitude + latSpan / 2) - coord.latitude) / latSpan) * viewH;
      return { x, y };
    };

    return { viewW, viewH, project };
  }, [canvasLayout.height, canvasLayout.width, center.latitude, center.longitude, effectiveZoom]);

  const handleZoomStep = (delta: number) => {
    const next = clampZoom(effectiveZoom + delta, 3, 17);
    if (onZoomChange) {
      onZoomChange(next);
      setFallbackZoomOffset(0);
    } else {
      setFallbackZoomOffset((prev) => clampZoom(zoom + prev + delta, 3, 17) - zoom);
    }
  };

  const renderNativeMapbox = () => {
    if (!mapboxSdk) {
      return null;
    }

    const MapView = mapboxSdk.MapView;
    const Camera = mapboxSdk.Camera;
    const ShapeSource = mapboxSdk.ShapeSource;
    const CircleLayer = mapboxSdk.CircleLayer;
    const SymbolLayer = mapboxSdk.SymbolLayer;
    const LineLayer = mapboxSdk.LineLayer;
    const FillLayer = mapboxSdk.FillLayer;
    const UserLocation = mapboxSdk.UserLocation;

    return (
      <MapView
        style={styles.nativeMap}
        styleURL={styleUrl}
        logoEnabled={false}
        attributionPosition={{ bottom: 8, left: 8 }}
        scaleBarEnabled={false}
        onMapLoadingError={(payload?: { error?: string; type?: string }) => {
          const errorMessage = payload?.error ?? '';
          if (styleProvider === 'mapbox' && isMapboxStyleAuthError(errorMessage)) {
            markMapboxStyleAuthFailed(errorMessage);
            return;
          }
          if (
            styleProvider === 'open-vector' &&
            errorMessage &&
            !isTransientMapboxNetworkError(errorMessage) &&
            /failed to load style|http status code\s*(401|403|404)/i.test(errorMessage)
          ) {
            setFailedProvider('open-vector');
          }
        }}
        onDidFinishLoadingStyle={() => {
          setFailedProvider(null);
        }}>
        <Camera
          zoomLevel={effectiveZoom}
          centerCoordinate={[center.longitude, center.latitude]}
          animationDuration={550}
        />

        {userLocation && <UserLocation visible showsUserHeadingIndicator />}

        {boundsGeoJson && (
          <ShapeSource id="offline-bounds-source" shape={boundsGeoJson as never}>
            <FillLayer
              id="offline-bounds-fill"
              style={{
                fillColor: '#0A7CFF',
                fillOpacity: 0.12,
              }}
            />
            <LineLayer
              id="offline-bounds-line"
              style={{
                lineColor: '#0A7CFF',
                lineWidth: 2,
                lineDasharray: [2, 2],
              }}
            />
          </ShapeSource>
        )}

        {routePoints.length >= 2 && (
          <ShapeSource id="trip-route-source" shape={routeGeoJson as never}>
            <LineLayer
              id="trip-route-line"
              style={{
                lineColor: '#0A7CFF',
                lineWidth: 3.5,
                lineOpacity: 0.85,
                lineDasharray: [1.5, 1],
              }}
            />
          </ShapeSource>
        )}

        <ShapeSource
          id="taravel-pins-source"
          shape={pinsGeoJson as never}
          cluster={pins.length > 18}
          clusterRadius={42}
          onPress={(event: {
            features?: { properties?: Record<string, unknown> | null }[];
          }) => {
            const firstId = event?.features?.[0]?.properties?.id;
            if (typeof firstId === 'string' && onSelectPin) {
              onSelectPin(firstId);
            }
          }}>
          <CircleLayer
            id="taravel-pin-halo"
            filter={['==', ['get', 'isSelected'], true] as never}
            style={{
              circleRadius: 17,
              circleColor: '#0A7CFF',
              circleOpacity: 0.25,
            }}
          />
          <CircleLayer
            id="taravel-pin-circle"
            filter={['!', ['has', 'point_count']] as never}
            style={{
              circleRadius: ['case', ['==', ['get', 'isSelected'], true], 10, 8] as never,
              circleColor: [
                'match',
                ['get', 'kind'],
                'trip',
                '#0F8A7B',
                'stop',
                '#EA580C',
                '#0A7CFF',
              ] as never,
              circleStrokeWidth: 2.5,
              circleStrokeColor: '#FFFFFF',
            }}
          />
          <SymbolLayer
            id="taravel-pin-label"
            filter={['!', ['has', 'point_count']] as never}
            style={{
              textField: ['get', 'title'] as never,
              ...(styleProvider === 'open-vector' ? { textFont: ['Noto Sans Regular'] } : {}),
              textSize: 11,
              textOffset: [0, 1.5],
              textAnchor: 'top',
              textColor: styleKey === 'dark' || styleKey === 'satellite' ? '#F8FAFC' : '#0F172A',
              textHaloColor: styleKey === 'dark' || styleKey === 'satellite' ? '#0F172A' : '#FFFFFF',
              textHaloWidth: 1.5,
              textOptional: true,
            }}
          />
        </ShapeSource>
      </MapView>
    );
  };

  const renderFallbackCanvas = () => {
    const oceanBg =
      styleKey === 'dark'
        ? '#091526'
        : styleKey === 'satellite'
          ? '#0C2D48'
          : styleKey === 'outdoors'
            ? '#DFF3F8'
            : isDark
              ? '#0B1A2E'
              : '#DDF1FF';
    const gridStroke =
      styleKey === 'dark' || styleKey === 'satellite' || isDark
        ? 'rgba(148, 197, 255, 0.14)'
        : 'rgba(10, 124, 255, 0.12)';
    const labelColor =
      styleKey === 'dark' || styleKey === 'satellite' || isDark ? '#E2E8F0' : '#0F172A';

    const routePolylinePoints = routePoints
      .map((pt) => {
        const pos = svgProjection.project(pt);
        return `${pos.x.toFixed(1)},${pos.y.toFixed(1)}`;
      })
      .join(' ');

    const projectedBounds = highlightBounds
      ? {
          ne: svgProjection.project({
            latitude: highlightBounds.neLat,
            longitude: highlightBounds.neLng,
          }),
          sw: svgProjection.project({
            latitude: highlightBounds.swLat,
            longitude: highlightBounds.swLng,
          }),
        }
      : null;

    const renderSvgLayer = () => {
      if (!svgMod) {
        return null;
      }
      const Svg = svgMod.default;
      const { Circle, G, Line, Polyline, Rect, Text: SvgText } = svgMod;

      return (
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${svgProjection.viewW} ${svgProjection.viewH}`}>
          {/* Soft nautical lat/lng grid lines */}
          {[0.2, 0.4, 0.6, 0.8].map((ratio) => (
            <G key={`grid-${ratio}`}>
              <Line
                x1={0}
                y1={svgProjection.viewH * ratio}
                x2={svgProjection.viewW}
                y2={svgProjection.viewH * ratio}
                stroke={gridStroke}
                strokeWidth={1}
                strokeDasharray="4 4"
              />
              <Line
                x1={svgProjection.viewW * ratio}
                y1={0}
                x2={svgProjection.viewW * ratio}
                y2={svgProjection.viewH}
                stroke={gridStroke}
                strokeWidth={1}
                strokeDasharray="4 4"
              />
            </G>
          ))}

          {/* Offline pack coverage bounding rectangle */}
          {projectedBounds && (
            <Rect
              x={Math.min(projectedBounds.sw.x, projectedBounds.ne.x)}
              y={Math.min(projectedBounds.ne.y, projectedBounds.sw.y)}
              width={Math.max(20, Math.abs(projectedBounds.ne.x - projectedBounds.sw.x))}
              height={Math.max(20, Math.abs(projectedBounds.sw.y - projectedBounds.ne.y))}
              rx={10}
              fill="rgba(10, 124, 255, 0.14)"
              stroke="#0A7CFF"
              strokeWidth={1.8}
              strokeDasharray="5 4"
            />
          )}

          {/* Connecting route line for Trip Route Map */}
          {routePoints.length >= 2 && (
            <Polyline
              points={routePolylinePoints}
              fill="none"
              stroke="#0A7CFF"
              strokeWidth={3}
              strokeDasharray="6 4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* User GPS location beacon */}
          {userLocation &&
            (() => {
              const u = svgProjection.project(userLocation);
              return (
                <G>
                  <Circle cx={u.x} cy={u.y} r={14} fill="rgba(10, 124, 255, 0.22)" />
                  <Circle
                    cx={u.x}
                    cy={u.y}
                    r={6}
                    fill="#0A7CFF"
                    stroke="#FFFFFF"
                    strokeWidth={2.5}
                  />
                </G>
              );
            })()}

          {/* Interactive destination, trip & stop pins */}
          {pins.map((pin) => {
            const pos = svgProjection.project(pin);
            if (
              pos.x < -16 ||
              pos.x > svgProjection.viewW + 16 ||
              pos.y < -16 ||
              pos.y > svgProjection.viewH + 16
            ) {
              return null;
            }
            const pinColor = getPinColor(pin);
            const isSelected = Boolean(pin.isSelected);
            return (
              <G key={pin.id} onPress={() => onSelectPin?.(pin.id)}>
                {isSelected && (
                  <Circle
                    cx={pos.x}
                    cy={pos.y}
                    r={18}
                    fill={pinColor}
                    fillOpacity={0.22}
                  />
                )}
                <Circle
                  cx={pos.x}
                  cy={pos.y}
                  r={isSelected ? 10.5 : 8}
                  fill={pinColor}
                  stroke="#FFFFFF"
                  strokeWidth={2.5}
                />
                {pin.orderNumber !== undefined && pin.orderNumber > 0 && (
                  <SvgText
                    x={pos.x}
                    y={pos.y + 3.5}
                    fontSize={9}
                    fontWeight="bold"
                    fill="#FFFFFF"
                    textAnchor="middle">
                    {pin.orderNumber}
                  </SvgText>
                )}
                {(isSelected || pins.length <= 12) && (
                  <SvgText
                    x={pos.x}
                    y={pos.y + (isSelected ? 22 : 19)}
                    fontSize={10}
                    fontWeight={isSelected ? '700' : '600'}
                    fill={labelColor}
                    textAnchor="middle">
                    {pin.title.length > 20 ? `${pin.title.slice(0, 19)}…` : pin.title}
                  </SvgText>
                )}
              </G>
            );
          })}
        </Svg>
      );
    };

    const renderPureViewLayer = () => {
      const projectedRoute = routePoints.map((pt) => svgProjection.project(pt));

      return (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {/* Soft nautical lat/lng grid lines */}
          {[0.2, 0.4, 0.6, 0.8].map((ratio) => (
            <View key={`vgrid-${ratio}`} style={StyleSheet.absoluteFill} pointerEvents="none">
              <View
                style={[
                  styles.gridLineHorizontal,
                  {
                    top: svgProjection.viewH * ratio,
                    backgroundColor: gridStroke,
                  },
                ]}
              />
              <View
                style={[
                  styles.gridLineVertical,
                  {
                    left: svgProjection.viewW * ratio,
                    backgroundColor: gridStroke,
                  },
                ]}
              />
            </View>
          ))}

          {/* Offline pack coverage bounding rectangle */}
          {projectedBounds && (
            <View
              pointerEvents="none"
              style={[
                styles.boundsRect,
                {
                  left: Math.min(projectedBounds.sw.x, projectedBounds.ne.x),
                  top: Math.min(projectedBounds.ne.y, projectedBounds.sw.y),
                  width: Math.max(20, Math.abs(projectedBounds.ne.x - projectedBounds.sw.x)),
                  height: Math.max(20, Math.abs(projectedBounds.sw.y - projectedBounds.ne.y)),
                },
              ]}
            />
          )}

          {/* Connecting route line segments for Trip Route Map */}
          {projectedRoute.length >= 2 &&
            projectedRoute.slice(0, -1).map((from, idx) => {
              const to = projectedRoute[idx + 1];
              const dx = to.x - from.x;
              const dy = to.y - from.y;
              const length = Math.hypot(dx, dy);
              if (length < 2) {
                return null;
              }
              const angleRad = Math.atan2(dy, dx);
              const midX = (from.x + to.x) / 2;
              const midY = (from.y + to.y) / 2;
              return (
                <View
                  key={`route-seg-${idx}`}
                  pointerEvents="none"
                  style={[
                    styles.routeSegment,
                    {
                      width: length,
                      left: midX - length / 2,
                      top: midY - 1.5,
                      transform: [{ rotate: `${angleRad}rad` }],
                    },
                  ]}
                />
              );
            })}

          {/* User GPS location beacon */}
          {userLocation &&
            (() => {
              const u = svgProjection.project(userLocation);
              return (
                <View
                  pointerEvents="none"
                  style={[
                    styles.userBeaconHalo,
                    { left: u.x - 14, top: u.y - 14 },
                  ]}>
                  <View style={styles.userBeaconDot} />
                </View>
              );
            })()}

          {/* Interactive destination, trip & stop pins */}
          {pins.map((pin) => {
            const pos = svgProjection.project(pin);
            if (
              pos.x < -16 ||
              pos.x > svgProjection.viewW + 16 ||
              pos.y < -16 ||
              pos.y > svgProjection.viewH + 16
            ) {
              return null;
            }
            const pinColor = getPinColor(pin);
            const isSelected = Boolean(pin.isSelected);
            const dotSize = isSelected ? 22 : 16;
            const haloSize = 36;
            return (
              <Pressable
                key={pin.id}
                accessibilityRole="button"
                accessibilityLabel={pin.title}
                hitSlop={8}
                onPress={() => onSelectPin?.(pin.id)}
                style={[
                  styles.purePinAnchor,
                  {
                    left: pos.x - 64,
                    top: pos.y - haloSize / 2,
                  },
                ]}>
                <View style={styles.purePinMarkerWrap}>
                  {isSelected && (
                    <View
                      style={[
                        styles.purePinHalo,
                        {
                          width: haloSize,
                          height: haloSize,
                          borderRadius: haloSize / 2,
                          backgroundColor: pinColor,
                        },
                      ]}
                    />
                  )}
                  <View
                    style={[
                      styles.purePinDot,
                      {
                        width: dotSize,
                        height: dotSize,
                        borderRadius: dotSize / 2,
                        backgroundColor: pinColor,
                      },
                    ]}>
                    {pin.orderNumber !== undefined && pin.orderNumber > 0 && (
                      <ThemedText style={styles.purePinOrder}>{pin.orderNumber}</ThemedText>
                    )}
                  </View>
                </View>
                {(isSelected || pins.length <= 12) && (
                  <ThemedText
                    numberOfLines={1}
                    style={[
                      styles.purePinLabel,
                      {
                        color: labelColor,
                        fontWeight: isSelected ? '700' : '600',
                      },
                    ]}>
                    {pin.title.length > 20 ? `${pin.title.slice(0, 19)}…` : pin.title}
                  </ThemedText>
                )}
              </Pressable>
            );
          })}
        </View>
      );
    };

    return (
      <View
        style={[styles.fallbackWrap, { backgroundColor: oceanBg }]}
        onLayout={(event) => {
          const { width: nextW, height: nextH } = event.nativeEvent.layout;
          if (nextW > 0 && nextH > 0) {
            setCanvasLayout((prev) =>
              Math.abs(prev.width - nextW) < 1 && Math.abs(prev.height - nextH) < 1
                ? prev
                : { width: nextW, height: nextH }
            );
          }
        }}>
        {svgMod ? renderSvgLayer() : renderPureViewLayer()}

        {/* Subtle runtime indicator badge */}
        <View
          style={[
            styles.engineBadge,
            {
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.86)' : 'rgba(255, 255, 255, 0.92)',
              borderColor: theme.border,
            },
          ]}>
          <Ionicons name="map-outline" size={12} color={theme.primary} />
          <ThemedText style={[styles.engineBadgeText, { color: theme.textSecondary }]}>
            {runtime.tokenConfigured
              ? 'Interactive preview · Mapbox GL active on native rebuild'
              : 'Interactive preview · Add EXPO_PUBLIC_MAPBOX_TOKEN for Mapbox GL'}
          </ThemedText>
        </View>
      </View>
    );
  };

  return (
    <View
      style={[
        styles.container,
        {
          height,
          borderColor: theme.border,
          backgroundColor: theme.surfaceCard,
        },
      ]}>
      {runtime.mode === 'native-mapbox' && mapboxSdk && !nativeMapFailed
        ? renderNativeMapbox()
        : renderFallbackCanvas()}

      {/* Style Switcher Pill Bar */}
      {showStyleSwitcher && onStyleChange && (
        <View
          style={[
            styles.styleSwitcher,
            {
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)',
              borderColor: theme.border,
            },
          ]}>
          {MAPBOX_STYLE_OPTIONS.map((option) => {
            const active = option.id === styleKey;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityLabel={`Switch map style to ${option.label}`}
                onPress={() => onStyleChange(option.id)}
                style={[
                  styles.stylePill,
                  active && { backgroundColor: theme.primary },
                ]}>
                <ThemedText
                  style={[
                    styles.stylePillText,
                    { color: active ? theme.primaryText : theme.textSecondary },
                  ]}>
                  {option.label}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      )}

      {/* Right-hand Zoom & Locate Controls */}
      <View style={styles.controlsCol}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Zoom in"
          onPress={() => handleZoomStep(1.2)}
          style={[
            styles.controlBtn,
            {
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.94)',
              borderColor: theme.border,
            },
          ]}>
          <Ionicons name="add" size={18} color={theme.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Zoom out"
          onPress={() => handleZoomStep(-1.2)}
          style={[
            styles.controlBtn,
            {
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.94)',
              borderColor: theme.border,
            },
          ]}>
          <Ionicons name="remove" size={18} color={theme.text} />
        </Pressable>
        {onLocateMe && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Center on my location"
            onPress={onLocateMe}
            style={[
              styles.controlBtn,
              {
                backgroundColor: isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.94)',
                borderColor: theme.border,
              },
            ]}>
            <Ionicons name="locate" size={18} color={theme.primary} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  nativeMap: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  fallbackWrap: {
    flex: 1,
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  gridLineHorizontal: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
  },
  gridLineVertical: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
  },
  boundsRect: {
    position: 'absolute',
    borderRadius: 10,
    backgroundColor: 'rgba(10, 124, 255, 0.14)',
    borderColor: '#0A7CFF',
    borderWidth: 1.8,
    borderStyle: 'dashed',
  },
  routeSegment: {
    position: 'absolute',
    height: 3,
    borderRadius: 2,
    backgroundColor: '#0A7CFF',
    opacity: 0.85,
  },
  userBeaconHalo: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(10, 124, 255, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userBeaconDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#0A7CFF',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  purePinAnchor: {
    position: 'absolute',
    width: 128,
    alignItems: 'center',
  },
  purePinMarkerWrap: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  purePinHalo: {
    position: 'absolute',
    opacity: 0.22,
  },
  purePinDot: {
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  purePinOrder: {
    fontSize: 9,
    fontWeight: '800',
    color: '#FFFFFF',
    lineHeight: 11,
  },
  purePinLabel: {
    fontSize: 10,
    lineHeight: 12,
    textAlign: 'center',
    marginTop: -4,
  },
  engineBadge: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  engineBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    flex: 1,
  },
  styleSwitcher: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  stylePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  stylePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  controlsCol: {
    position: 'absolute',
    right: 10,
    bottom: 12,
    gap: 6,
  },
  controlBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
