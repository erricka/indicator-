import { useQueryClient } from '@tanstack/react-query';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { api } from '@/lib/api/client';
import { getLang, setLang, useLang, type Lang } from '@/lib/i18n';
import { colors } from '@/theme';

/** EN / ខ្មែរ switch. When signed in, the choice is saved to the account so notifications follow it. */
export function LanguageToggle({ signedIn = false }: { signedIn?: boolean }) {
  const lang = useLang();
  const qc = useQueryClient();
  const choose = (next: Lang) => {
    if (next === getLang()) return;
    if (signedIn) api('/me', { method: 'PATCH', body: { language: next } }).catch(() => undefined);
    setLang(next);
    // Text from the server (holiday names, messages) comes in the chosen language: reload it.
    void qc.invalidateQueries();
  };
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Language / ភាសា">
      {(['en', 'km'] as const).map((l) => (
        <Pressable key={l} onPress={() => choose(l)} accessibilityRole="radio" accessibilityState={{ checked: lang === l }} style={[styles.item, lang === l && styles.on]}>
          <AppText variant="label" weight="semibold" color={lang === l ? '#fff' : colors.textMuted}>{l === 'en' ? 'EN' : 'ខ្មែរ'}</AppText>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 3, gap: 2 },
  item: { paddingHorizontal: 12, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: colors.primary },
});
