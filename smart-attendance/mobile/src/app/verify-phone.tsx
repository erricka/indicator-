import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/AppText';
import { Banner, Button, Field, Input } from '@/components/ui/kit';
import { ApiError, confirmPhoneNumber, resendPhoneCode } from '@/lib/api/client';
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

/** Errors after which this sign-in cannot go on: start again from the sign-in screen. */
const FINAL = ['INVALID_CHALLENGE', 'TOO_MANY_CODES'];

/**
 * After the password: the person types the phone number on their profile (a wrong
 * one is refused), then a code is texted to it. The phone fills the code in by
 * itself where it can — Android reads the text (SMS Retriever, no SMS permission),
 * iPhone and Android keyboards offer it from Messages, Chrome reads it for the
 * website — and it can always be typed.
 */
export default function VerifyPhoneScreen() {
  const insets = useSafeAreaInsets();
  const { finishPhoneCheck } = useAuth();
  const [check, setCheck] = useState(phoneCheckStore.get());
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [wait, setWait] = useState(30);
  const input = useRef<TextInputInstance>(null);
  const autoRead = smsRetriever.available();
  const sent = !!check?.phone_hint;
  const length = check?.code_length ?? 6;

  useEffect(() => {
    if (!check) router.replace('/sign-in');
  }, [check]);

  useEffect(() => {
    if (!sent || wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [sent, wait]);

  const fail = (e: unknown) => {
    if (e instanceof ApiError && FINAL.includes(e.code)) setExpired(true);
    setError(errorMessage(e));
  };

  const sendNumber = async () => {
    if (!check || busy || !phone.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const next = await confirmPhoneNumber(check.challenge, phone.trim());
      phoneCheckStore.update(next);
      setCheck({ ...check, ...next });
      setWait(next.resend_in);
      if (!autoRead) setTimeout(() => input.current?.focus(), 300);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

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
        fail(e);
      } finally {
        setBusy(false);
      }
    },
    [busy, check, finishPhoneCheck],
  );

  // Android: the text is read by the app (Google's SMS Retriever).
  useEffect(() => {
    if (!sent || !autoRead) return;
    return smsRetriever.listen(
      (message) => {
        const found = codeIn(message, length);
        if (found) void submit(found);
      },
      () => setHint(tr('The text did not arrive. Ask for a new code.')),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- listen once per code
  }, [sent, check?.challenge, autoRead]);

  // Chrome on Android (phone app in the browser): the browser reads the text.
  useEffect(() => {
    if (!sent || Platform.OS !== 'web') return;
    const abort = new AbortController();
    waitForWebOtp(abort.signal).then((found) => found && void submit(found));
    return () => abort.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per code
  }, [sent, check?.challenge]);

  /**
   * Paste and autofill put the whole code in at once; typing adds one digit at a time
   * and is refused, so the code must come from the text message on this phone.
   */
  const onCode = (text: string) => {
    const digits = text.replace(/\D/g, '');
    if (digits.length < code.length) return setCode('');
    const whole = code === '' ? (digits.length === length ? digits : codeIn(text, length)) : null;
    if (!whole) return setHint(tr('Typing the code is turned off. Paste it from the text message, or tap the code your phone suggests.'));
    setHint(null);
    void submit(whole);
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
      fail(e);
    }
  };

  const restart = () => {
    phoneCheckStore.clear();
    router.replace('/sign-in');
  };

  if (!check) return null;

  const boxes = Array.from({ length }, (_, i) => code[i] ?? '');
  const howTo = autoRead
    ? tr('The code fills in by itself when the text arrives. You can also paste it.')
    : Platform.OS === 'ios' || Platform.OS === 'web'
      ? tr('Tap the box, then tap the code from Messages shown above the keyboard, or paste it.')
      : tr('Tap the box, then tap the code suggestion on your keyboard, or paste it.');

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.canvas }} contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24, paddingHorizontal: 24 }} keyboardShouldPersistTaps="handled">
      <Pressable onPress={restart} hitSlop={10} style={styles.back} accessibilityRole="button">
        <Ionicons name="chevron-back" size={20} color={colors.textSubtle} />
        <AppText variant="label" muted weight="semibold">{tr('Back to sign in')}</AppText>
      </Pressable>

      <View style={styles.icon}><Ionicons name={sent ? 'chatbubble-ellipses-outline' : 'phone-portrait-outline'} size={30} color={colors.primary} /></View>

      {!sent ? (
        <>
          <AppText variant="display" style={{ marginTop: 16 }}>{tr('Your phone number')}</AppText>
          <AppText muted style={{ marginTop: 8 }}>
            {tr('Enter the phone number registered to your account. We will text a code to it to finish signing in.')}
          </AppText>
          <View style={{ marginTop: 24 }}>
            <Field label={tr('Phone number')}>
              <Input
                icon="call-outline"
                value={phone}
                onChangeText={setPhone}
                placeholder="012 345 678"
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                autoComplete="tel"
                autoFocus
                editable={!busy && !expired}
                onSubmitEditing={sendNumber}
                returnKeyType="send"
              />
            </Field>
          </View>
          {error && <Banner text={error} />}
          {expired ? (
            <Button title={tr('Sign in again')} style={{ marginTop: 16 }} onPress={restart} />
          ) : (
            <Button title={tr('Send the code')} icon="send-outline" style={{ marginTop: 16 }} loading={busy} disabled={!phone.trim()} onPress={sendNumber} />
          )}
        </>
      ) : (
        <>
          <AppText variant="display" style={{ marginTop: 16 }}>{tr('Enter the code')}</AppText>
          <AppText muted style={{ marginTop: 8 }}>
            {tr('We sent a text with a code to {phone}. It expires in 10 minutes.', { phone: check.phone_hint ?? '' })}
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
              value={code}
              onChangeText={onCode}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
              autoFocus={!autoRead}
              caretHidden
              editable={!busy && !expired}
              accessibilityLabel={tr('Code from the text')}
            />
          </Pressable>

          <View style={styles.status}>
            {busy ? <ActivityIndicator color={colors.primary} /> : <Ionicons name="information-circle-outline" size={18} color={colors.textSubtle} />}
            <AppText variant="label" muted style={{ flex: 1 }}>{busy ? tr('Checking the code…') : howTo}</AppText>
          </View>

          {hint && !error && <Banner tone="amber" icon="information-circle-outline" text={hint} />}
          {error && <Banner text={error} />}

          {expired ? (
            <Button title={tr('Sign in again')} style={{ marginTop: 16 }} onPress={restart} />
          ) : (
            <Pressable onPress={resend} disabled={wait > 0 || busy} style={{ alignSelf: 'center', padding: 12, marginTop: 8 }} accessibilityRole="button">
              <AppText variant="label" weight="semibold" color={wait > 0 ? colors.textSubtle : colors.primary}>
                {wait > 0 ? tr('Send a new code in {s}s', { s: wait }) : tr('Send a new code')}
              </AppText>
            </Pressable>
          )}
        </>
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
