import { Platform, UIManager } from 'react-native';

const REQUIRED_ANDROID_SVG_VIEWS = [
  'RNSVGSvgViewAndroid',
  'RNSVGLine',
  'RNSVGCircle',
  'RNSVGEllipse',
  'RNSVGGroup',
  'RNSVGPath',
  'RNSVGRect',
  'RNSVGText',
] as const;

const REQUIRED_IOS_SVG_VIEWS = [
  'RNSVGSvgView',
  'RNSVGLine',
  'RNSVGCircle',
  'RNSVGEllipse',
  'RNSVGGroup',
  'RNSVGPath',
  'RNSVGRect',
  'RNSVGText',
] as const;

export type ReactNativeSvgModule = typeof import('react-native-svg');

let cachedSvgAvailability: boolean | null = null;
let cachedSvgModule: ReactNativeSvgModule | null = null;

/**
 * Checks whether `react-native-svg`'s native ViewManagers (`RNSVGLine`, `RNSVGCircle`, etc.)
 * are compiled into the current Android/iOS binary before attempting to render `<Svg>`.
 * Prevents `IllegalViewOperationException: Can't find ViewManager 'RNSVGLine'` when running
 * an older dev-client APK that predates adding `react-native-svg`.
 */
export function isNativeSvgLinked(): boolean {
  if (Platform.OS === 'web') {
    return true;
  }

  if (cachedSvgAvailability !== null) {
    return cachedSvgAvailability;
  }

  try {
    const hasConfig = UIManager?.hasViewManagerConfig;
    if (typeof hasConfig !== 'function') {
      cachedSvgAvailability = false;
      return false;
    }

    const requiredViews =
      Platform.OS === 'android' ? REQUIRED_ANDROID_SVG_VIEWS : REQUIRED_IOS_SVG_VIEWS;
    const allRegistered = requiredViews.every((viewName) => {
      try {
        return Boolean(hasConfig(viewName));
      } catch {
        return false;
      }
    });

    cachedSvgAvailability = allRegistered;
    return allRegistered;
  } catch {
    cachedSvgAvailability = false;
    return false;
  }
}

/**
 * Lazily loads `react-native-svg` only when the current platform/binary actually provides
 * its SVG ViewManagers. Returns `null` cleanly otherwise so callers can render a pure-View fallback.
 */
export function getReactNativeSvgModule(): ReactNativeSvgModule | null {
  if (!isNativeSvgLinked()) {
    return null;
  }

  if (!cachedSvgModule) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      cachedSvgModule = require('react-native-svg') as ReactNativeSvgModule;
    } catch {
      cachedSvgAvailability = false;
      return null;
    }
  }

  return cachedSvgModule;
}
