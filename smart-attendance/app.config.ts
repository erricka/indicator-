import type { ConfigContext, ExpoConfig } from 'expo/config';

/*
 * Build-time configuration. Values come from the environment (a local `.env`
 * file, or Expo build environment variables) so API keys stay out of git.
 * See `.env.example` and the README.
 */

const APP_NAME = process.env.APP_NAME || 'KHCOLO Atten';
const IOS_BUNDLE_ID = process.env.IOS_BUNDLE_ID ?? 'com.example.smartattendance';
const ANDROID_PACKAGE = process.env.ANDROID_PACKAGE ?? 'com.example.smartattendance';

// Google Maps SDK keys. Restrict each key to its platform and app ID in Google Cloud.
const GOOGLE_MAPS_IOS_API_KEY = process.env.GOOGLE_MAPS_IOS_API_KEY || undefined;
const GOOGLE_MAPS_ANDROID_API_KEY = process.env.GOOGLE_MAPS_ANDROID_API_KEY || undefined;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: APP_NAME,
  slug: 'smart-attendance',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'smartattendance',
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: IOS_BUNDLE_ID,
    supportsTablet: false,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: ANDROID_PACKAGE,
    adaptiveIcon: {
      backgroundColor: '#2B45F4',
      foregroundImage: './assets/images/android-icon-foreground.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    // Foreground location only: the app reads GPS while the staff member is checking in.
    permissions: ['android.permission.ACCESS_COARSE_LOCATION', 'android.permission.ACCESS_FINE_LOCATION'],
    blockedPermissions: ['android.permission.ACCESS_BACKGROUND_LOCATION'],
    predictiveBackGestureEnabled: false,
  },
  web: {
    output: 'single',
    favicon: './assets/images/favicon.png',
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#0E0F13',
        image: './assets/images/splash-icon.png',
        imageWidth: 96,
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          `${APP_NAME} uses your location when you check in or out, to confirm where you are working from.`,
        // Foreground only: drop the "Always" usage strings the plugin adds by default.
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
      },
    ],
    [
      'expo-local-authentication',
      {
        faceIDPermission: `${APP_NAME} uses Face ID to confirm it is you when you unlock the app or check in.`,
      },
    ],
    'expo-secure-store',
    [
      'react-native-maps',
      {
        iosGoogleMapsApiKey: GOOGLE_MAPS_IOS_API_KEY,
        androidGoogleMapsApiKey: GOOGLE_MAPS_ANDROID_API_KEY,
      },
    ],
  ],
  extra: {
    // Read at runtime by src/config.ts to pick the map provider.
    googleMapsIos: Boolean(GOOGLE_MAPS_IOS_API_KEY),
    googleMapsAndroid: Boolean(GOOGLE_MAPS_ANDROID_API_KEY),
  },
  experiments: {
    typedRoutes: true,
    reactCompiler: true,
  },
});
