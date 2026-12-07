import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputChangeEvent, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/AppText';
import { Banner, Button } from '@/components/ui/kit';
import { ApiError, resendPhoneCode } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/queries';
import { useAuth } from '@/lib/auth/AuthProvider';
import { phoneCheckStore } from '@/lib/auth/phoneCheckStore';
import { smsRetriever } from '@/lib/auth/smsRetriever';
import { waitForWebOtp } from '@/lib/auth/webOtp';
import { tr } from '@/lib/i18n';
import { colors, radius } from '@/theme';

/** The code in the sign-in text: the last line is "@<site> #123456". */
function codeIn(message: string, length: number) {
  return new RegExp(`#(\\d{${length}})\\s*$`).exec(message)?.[1] ?? new RegExp(`\\b(\\d{${length}})\\b`).exec(message)?.[1] ?? null;
}

/**
 * First sign-in on a phone: a text with a code went to the number on the
 * person's profile. The phone fills the code in by itself — Android reads the
 * text, iPhone offers it above the keyboard, Chrome reads it for the website.
 * It cannot be typed or pasted, so the code only works on the phone that has
 * that SIM.
 */
export default function VerifyPhoneScreen() {
  const insets = useSafeAreaInsets();
  const { finishPhoneCheck } = useAuth();
  const [check, setCheck] = useState(phoneCheckStore.get());
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [wait, setWait] = useState(check?.resend_in ?? 30);
  const input = useRef<TextInputInstance>(null);
  const autoRead = smsRetriever.available();
  const length = check?.code_length ?? 6;

  useEffect(() => {
    if (!check) router.replace('/sign-in');
  }, [check]);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const submit = useCallback(
    async (value: string) => {
      if (!check || busy) return;
      setCode(value);
      setBusy(true);
      setError(null);
      setHint(null);
      try {
        await finishPhoneCheck(check.company, check.challenge, value);
        phoneCheckStore.clear();
      } catch (e) {
        setCode('');
        if (e instanceof ApiError && e.code === 'INVALID_CHALLENGE') setExpired(true);
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    [busy, check, finishPhoneCheck],
  );

  // Android: the text is read by the app (Google's SMS Retriever).
  useEffect(() => {
    if (!check || !autoRead) return;
    return smsRetriever.listen(
      (message) => {
        const found = codeIn(message, length);
        if (found) void submit(found);
      },
      () => setHint(tr('The text did not arrive. Ask for a new code.')),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- listen once per challenge
  }, [check?.challenge, autoRead]);

  // Chrome on Android (phone app in the browser): the browser reads the text.
  useEffect(() => {
    if (!check || Platform.OS !== 'web') return;
    const abort = new AbortController();
    waitForWebOtp(abort.signal).then((found) => found && void submit(found));
    return () => abort.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per challenge
  }, [check?.challenge]);

  /**
   * iPhone and other phones: the keyboard offers the code from the text and
   * inserts it in one go. Typing gives one digit at a time, which is refused.
   */
  const onAutofill = (e: TextInputChangeEvent) => {
    const text = e.nativeEvent.text ?? '';
    const digits = text.replace(/\D/g, '');
    const inputType = (e.nativeEvent as unknown as { inputType?: string }).inputType;
    const typedOrPasted = inputType === 'insertText' || inputType === 'insertFromPaste' || inputType === 'insertFromDrop';
    if (digits.length >= length && !typedOrPasted) {
      void submit(digits.slice(0, length));
    } else if (text.length > 0) {
      setHint(tr('The code cannot be typed. Tap the code from your Messages shown above the keyboard.'));
    }
    input.current?.clear();
  };

  const resend = async () => {
    if (!check) return;
    setError(null);
    setHint(null);
    try {
      const next = await resendPhoneCode(check.challenge);
      phoneCheckStore.update(next);
      setCheck({ ...check, ...next });
      setWait(next.resend_in);
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'INVALID_CHALLENGE' || e.code === 'TOO_MANY_CODES')) setExpired(true);
      setError(errorMessage(e));
    }
  };

  if (!check) return null;

  const boxes = Array.from({ length }, (_, i) => code[i] ?? '');
  const howTo = autoRead
    ? tr('The code fills in by itself when the text arrives. Keep this screen open.')
    : Platform.OS === 'ios' || Platform.OS === 'web'
      ? tr('Tap the box, then tap the code from Messages shown above the keyboard.')
      : tr('Tap the box, then tap the code suggestion on your keyboard.');

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.canvas }} contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24, paddingHorizontal: 24 }} keyboardShouldPersistTaps="handled">
      <Pressable onPress={() => { phoneCheckStore.clear(); router.replace('/sign-in'); }} hitSlop={10} style={styles.back} accessibilityRole="button">
        <Ionicons name="chevron-back" size={20} color={colors.textSubtle} />
        <AppText variant="label" muted weight="semibold">{tr('Back to sign in')}</AppText>
      </Pressable>

      <View style={styles.icon}><Ionicons name="phone-portrait-outline" size={30} color={colors.primary} /></View>
      <AppText variant="display" style={{ marginTop: 16 }}>{tr('Confirm your phone')}</AppText>
      <AppText muted style={{ marginTop: 8 }}>
        {tr('This is your first sign-in on this phone. We sent a text to your number {phone}. The phone must have that SIM card.', { phone: check.phone_hint })}
      </AppText>

      <Pressable onPress={() => input.current?.focus()} style={styles.boxes} accessibilityLabel={tr('Code from the text')}>
        {boxes.map((d, i) => (
          <View key={i} style={[styles.box, d ? styles.boxFilled : null]}>
            <AppText variant="title" weight="bold">{d}</AppText>
          </View>
        ))}
        <TextInput
          ref={input}
          style={styles.capture}
          onChange={onAutofill}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
          autoFocus={!autoRead}
          contextMenuHidden
          caretHidden
          editable={!busy && !expired}
          accessibilityLabel={tr('Code from the text')}
        />
      </Pressable>

      <View style={styles.status}>
        {busy ? <ActivityIndicator color={colors.primary} /> : <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.textSubtle} />}
        <AppText variant="label" muted style={{ flex: 1 }}>{busy ? tr('Checking the code…') : howTo}</AppText>
      </View>

      {hint && !error && <Banner tone="amber" icon="information-circle-outline" text={hint} />}
      {error && <Banner text={error} />}

      {expired ? (
        <Button title={tr('Sign in again')} style={{ marginTop: 16 }} onPress={() => { phoneCheckStore.clear(); router.replace('/sign-in'); }} />
      ) : (
        <Pressable onPress={resend} disabled={wait > 0 || busy} style={{ alignSelf: 'center', padding: 12, marginTop: 8 }} accessibilityRole="button">
          <AppText variant="label" weight="semibold" color={wait > 0 ? colors.textSubtle : colors.primary}>
            {wait > 0 ? tr('Send a new code in {s}s', { s: wait }) : tr('Send a new code')}
          </AppText>
        </Pressable>
      )}

      <AppText variant="caption" muted style={{ marginTop: 18, textAlign: 'center' }}>
        {tr('Wrong number, or a new number? Ask HR to update your profile.')}
      </AppText>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 6 },
  icon: { width: 64, height: 64, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  boxes: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 28 },
  box: { flex: 1, aspectRatio: 0.82, borderRadius: radius.inner, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  boxFilled: { borderColor: colors.primary },
  // Covers the boxes so a tap opens the keyboard with the code suggestion; its own text is never shown.
  capture: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, color: 'transparent', backgroundColor: 'transparent', fontSize: 1, opacity: Platform.OS === 'web' ? 0.011 : 1 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 20, marginBottom: 12 },
});
