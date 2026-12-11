import { Platform } from 'react-native';

type OtpCredential = { code: string };

/**
 * Chrome on Android: reads the sign-in text for this website by itself (the
 * text ends with "@<this site> #<code>"). Resolves null where not supported.
 */
export async function waitForWebOtp(signal: AbortSignal): Promise<string | null> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !('OTPCredential' in window)) return null;
  try {
    const credential = (await navigator.credentials.get({ otp: { transport: ['sms'] }, signal } as CredentialRequestOptions)) as OtpCredential | null;
    return credential?.code ?? null;
  } catch {
    return null;
  }
}
