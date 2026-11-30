import { Alert, Linking, Platform } from 'react-native';

import { config } from '@/config';

/** Opens an email to HR when one is configured, otherwise explains whom to ask. */
export function contactHr(subject: string, message: string) {
  const email = config.hrEmail;
  const open = () => Linking.openURL(`mailto:${email}?subject=${encodeURIComponent(subject)}`).catch(() => undefined);
  if (!email) {
    Alert.alert(subject, `${message}\n\nPlease contact your HR team.`);
    return;
  }
  if (Platform.OS === 'web') {
    open();
    return;
  }
  Alert.alert(subject, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Email HR', onPress: open },
  ]);
}
