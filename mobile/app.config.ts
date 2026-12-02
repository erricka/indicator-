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
  version: '1.0.1',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'smartattendance',
  userInterfaceStyle: 'light',
  backgroundColor: '#F5F7FB',
  ios: {
    bundleIdentifier: IOS_BUNDLE_ID,
    supportsTablet: false,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: ANDROID_PACKAGE,
    versionCode: 2,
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
    // The browser demo ships as one bundle so it runs from any folder of any static host.
    ['expo-router', process.env.EXPO_DEMO ? { asyncRoutes: { web: false } } : {}],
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
    ['expo-notifications', { color: '#2463EB' }],
    ['expo-camera', { cameraPermission: `${APP_NAME} uses the camera to scan invite and check-in QR codes.`, recordAudioAndroid: false }],
    [
      'expo-image-picker',
      {
        cameraPermission: `${APP_NAME} uses the camera for check-in selfies and photos for missed-punch requests.`,
        photosPermission: `${APP_NAME} attaches photos you choose to leave and missed-punch requests.`,
      },
    ],
    [
      'react-native-maps',
      {
        iosGoogleMapsApiKey: GOOGLE_MAPS_IOS_API_KEY,
        androidGoogleMapsApiKey: GOOGLE_MAPS_ANDROID_API_KEY,
      },
    ],
  ],
  extra: {
    // Expo push tokens are issued per EAS project (`npx eas-cli@latest init` prints the id).
    eas: process.env.EAS_PROJECT_ID ? { projectId: process.env.EAS_PROJECT_ID } : undefined,
    // Read at runtime by src/config.ts to pick the map provider.
    googleMapsIos: Boolean(GOOGLE_MAPS_IOS_API_KEY),
    googleMapsAndroid: Boolean(GOOGLE_MAPS_ANDROID_API_KEY),
  },
  experiments: {
    // Set when the web build is served from a fixed sub-path, e.g. /attendance.
    baseUrl: process.env.EXPO_BASE_URL || undefined,
    typedRoutes: true,
    reactCompiler: true,
  },
});
