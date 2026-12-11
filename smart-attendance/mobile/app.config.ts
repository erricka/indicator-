import type { ConfigContext, ExpoConfig } from 'expo/config';

/*
 * Build-time configuration. Values come from the environment (a local `.env`
 * file, or Expo build environment variables) so API keys stay out of git.
 * See `.env.example` and the README.
 */

const APP_NAME = process.env.APP_NAME || 'KHCOLO Atten';
const IOS_BUNDLE_ID = process.env.IOS_BUNDLE_ID ?? 'com.example.smartattendance';
const ANDROID_PACKAGE = process.env.ANDROID_PACKAGE ?? 'com.example.smartattendance';
/*
 * Automatic updates: the installed app downloads new code from UPDATES_URL on start-up.
 * RUNTIME_VERSION names the app's native parts; raise it whenever they change (a new
 * native library, permission or Firebase project). Apps with an older one then get no
 * code updates and ask people to install the new version instead.
 */
const UPDATES_URL = process.env.UPDATES_URL;
const RUNTIME_VERSION = '2';
// iOS shows one camera prompt for the whole app, so it has to cover every use.
const CAMERA_USE = `${APP_NAME} uses the camera for check-in selfies, photos you attach to requests, and scanning invite and check-in QR codes.`;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: APP_NAME,
  slug: 'smart-attendance',
  version: '1.3',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'smartattendance',
  userInterfaceStyle: 'light',
  runtimeVersion: RUNTIME_VERSION,
  updates: UPDATES_URL
    ? { url: UPDATES_URL, enabled: true, checkAutomatically: 'ON_LOAD', fallbackToCacheTimeout: 0 }
    : { enabled: false },
  backgroundColor: '#F5F7FB',
  ios: {
    bundleIdentifier: IOS_BUNDLE_ID,
    supportsTablet: false,
    buildNumber: '2',
    googleServicesFile: process.env.GOOGLE_SERVICES_PLIST || undefined,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: ANDROID_PACKAGE,
    versionCode: 5,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON || undefined,
    adaptiveIcon: {
      backgroundColor: '#2B45F4',
      foregroundImage: './assets/images/android-icon-foreground.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    // Foreground location only: the app reads GPS while the staff member is checking in.
    permissions: ['android.permission.ACCESS_COARSE_LOCATION', 'android.permission.ACCESS_FINE_LOCATION'],
    // Nothing in the app records sound or draws over other apps.
    blockedPermissions: ['android.permission.ACCESS_BACKGROUND_LOCATION', 'android.permission.RECORD_AUDIO', 'android.permission.SYSTEM_ALERT_WINDOW'],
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
        // Motion activity is not used; without this iOS would show an unexplained motion prompt text.
        motionUsagePermission: false,
      },
    ],
    [
      'expo-local-authentication',
      {
        faceIDPermission: `${APP_NAME} uses Face ID to confirm it is you when you unlock the app or check in.`,
      },
    ],
    'expo-secure-store',
    '@react-native-firebase/app',
    '@react-native-firebase/messaging',
    [
      'expo-build-properties',
      {
        ios: { useFrameworks: 'static', forceStaticLinking: ['RNFBApp', 'RNFBMessaging'] },
        // R8 breaks AndroidX WorkManager's reflective database set-up, so store builds
        // ship unminified, like the tested local APK.
        android: { enableMinifyInReleaseBuilds: false },
      },
    ],
    // Android draws the small notification icon from its shape only, so it must be a white glyph.
    ['expo-notifications', { color: '#2463EB', icon: './assets/images/notification-icon.png' }],
    ['expo-camera', { cameraPermission: CAMERA_USE, microphonePermission: false, recordAudioAndroid: false }],
    [
      'expo-image-picker',
      {
        cameraPermission: CAMERA_USE,
        photosPermission: `${APP_NAME} attaches photos you choose to your profile and to leave requests.`,
        microphonePermission: false,
      },
    ],
    '@maplibre/maplibre-react-native',
  ],
  extra: {
    eas: process.env.EAS_PROJECT_ID ? { projectId: process.env.EAS_PROJECT_ID } : undefined,
  },
  experiments: {
    // Set when the web build is served from a fixed sub-path, e.g. /attendance.
    baseUrl: process.env.EXPO_BASE_URL || undefined,
    typedRoutes: true,
    reactCompiler: true,
  },
});
