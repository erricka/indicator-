import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

/*
 * Runtime configuration. `EXPO_PUBLIC_*` variables are inlined into the JS
 * bundle at build time, so they must be referenced literally (no dynamic keys)
 * and must never hold secrets. See `.env.example`.
 */

const num = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return value != null && value !== '' && Number.isFinite(n) ? n : fallback;
};

const apiUrl = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

type Extra = { googleMapsIos?: boolean; googleMapsAndroid?: boolean };
const extra = (Constants.expoConfig?.extra ?? {}) as Extra;
const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export const config = {
  /** Product name shown on the sign-in screen. */
  brandName: process.env.EXPO_PUBLIC_BRAND_NAME || 'KHCOLO Atten',
  /** HR contact for "Forgot password?" and "Contact HR". Empty hides the email option. */
  hrEmail: process.env.EXPO_PUBLIC_HR_EMAIL ?? '',

  /** Base URL of the attendance REST API. Empty → the on-device demo backend is used. */
  apiUrl,
  demoMode: apiUrl === '',

  /** Fixes with a larger accuracy radius than this (metres) are not accepted for check-in. */
  maxAccuracyMeters: num(process.env.EXPO_PUBLIC_MAX_GPS_ACCURACY_M, 50),

  /** Ask for Face ID / fingerprint before every check-in and check-out (when the device has it). */
  requireBiometricPunch: process.env.EXPO_PUBLIC_REQUIRE_BIOMETRIC_PUNCH !== 'false',

  /** Where the demo backend places its office until you move it. */
  demoOffice: {
    latitude: num(process.env.EXPO_PUBLIC_DEMO_OFFICE_LAT, 11.5564),
    longitude: num(process.env.EXPO_PUBLIC_DEMO_OFFICE_LNG, 104.9282),
  },

  /**
   * Google Maps renders when the native SDK has a key: Android always ships the
   * SDK (Expo Go has its own key), iOS only links it when a key is configured.
   */
  googleMaps: {
    android: isExpoGo || extra.googleMapsAndroid === true,
    ios: extra.googleMapsIos === true,
  },

  isExpoGo,
  platform: Platform.OS,
} as const;
