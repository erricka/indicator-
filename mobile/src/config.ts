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

const devApi = Platform.OS === 'android' ? 'http://10.0.2.2:8000/api/v1' : 'http://localhost:8000/api/v1';
const apiUrl = (process.env.EXPO_PUBLIC_API_URL || devApi).replace(/\/+$/, '');

const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export const config = {
  /** Product name shown on the sign-in screen. */
  brandName: process.env.EXPO_PUBLIC_BRAND_NAME || 'KHCOLO Atten',

  /** Base URL of the KHCOLO Atten API (Laravel), e.g. https://api.example.com/api/v1. */
  apiUrl,
  /** Company code pre-filled by “Try the demo” on the sign-in screen (see `php artisan demo:seed`). */
  demoCompany: process.env.EXPO_PUBLIC_DEMO_COMPANY ?? 'demo',

  /** Fallback accuracy limit; the company setting from the server takes over once loaded. */
  maxAccuracyMeters: num(process.env.EXPO_PUBLIC_MAX_GPS_ACCURACY_M, 50),

  /** Ask for Face ID / fingerprint before every check-in and check-out (when the device has it). */
  requireBiometricPunch: process.env.EXPO_PUBLIC_REQUIRE_BIOMETRIC_PUNCH !== 'false',

  isExpoGo,
  platform: Platform.OS,
} as const;
