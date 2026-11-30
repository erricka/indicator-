import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

export type BiometricInfo = {
  /** Hardware present and at least one face / fingerprint enrolled. */
  available: boolean;
  /** "Face ID", "Touch ID", "Fingerprint", "Face unlock"… */
  label: string;
  kind: 'face' | 'fingerprint' | 'iris' | 'none';
};

const NONE: BiometricInfo = { available: false, label: 'Biometrics', kind: 'none' };

export async function getBiometricInfo(): Promise<BiometricInfo> {
  if (Platform.OS === 'web') return NONE;
  try {
    const [hasHardware, enrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    const T = LocalAuthentication.AuthenticationType;
    const ios = Platform.OS === 'ios';
    let kind: BiometricInfo['kind'] = 'none';
    let label = 'Biometrics';
    if (types.includes(T.FACIAL_RECOGNITION)) {
      kind = 'face';
      label = ios ? 'Face ID' : 'Face unlock';
    } else if (types.includes(T.FINGERPRINT)) {
      kind = 'fingerprint';
      label = ios ? 'Touch ID' : 'Fingerprint';
    } else if (types.includes(T.IRIS)) {
      kind = 'iris';
      label = 'Iris unlock';
    }
    return { available: hasHardware && enrolled, label, kind };
  } catch {
    return NONE;
  }
}

/** Shows the system Face ID / fingerprint prompt (device passcode allowed as fallback). */
export async function authenticateBiometric(reason: string): Promise<boolean> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      cancelLabel: 'Cancel',
      fallbackLabel: 'Use passcode',
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false;
  }
}

/** Biometric check for a punch. Resolves to the time it succeeded, or null. */
export async function verifyIdentity(reason: string): Promise<number | null> {
  return (await authenticateBiometric(reason)) ? Date.now() : null;
}
