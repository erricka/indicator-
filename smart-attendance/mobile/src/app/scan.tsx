import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/kit';
import { scanBus } from '@/lib/scan';
import { colors } from '@/theme';
import { tr } from '@/lib/i18n';

/** Full-screen QR scanner for invite codes and site check-in posters. */
export default function ScanScreen() {
  const { purpose } = useLocalSearchParams<{ purpose?: string }>();
  const [permission, request] = useCameraPermissions();
  const insets = useSafeAreaInsets();
  const done = useRef(false);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const title = purpose === 'site' ? tr('Scan the QR poster at the entrance') : tr('Scan the sign-in QR code from your supervisor');

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {permission?.granted ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => {
            if (done.current) return;
            done.current = true;
            scanBus.emit(data);
            close();
          }}
        />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}>
          <Ionicons name="qr-code-outline" size={48} color="#fff" />
          <AppText variant="heading" color="#fff" style={{ textAlign: 'center' }}>{tr('Camera access is needed to scan QR codes')}</AppText>
          <Button title={tr('Allow camera')} onPress={request} style={{ alignSelf: 'stretch' }} />
        </View>
      )}
      <View pointerEvents="none" style={styles.frameWrap}>
        <View style={styles.frame} />
        <AppText color="#fff" weight="medium" style={{ marginTop: 24, textAlign: 'center' }}>{title}</AppText>
      </View>
      <Pressable onPress={close} style={[styles.close, { top: insets.top + 12 }]} accessibilityLabel={tr('Close scanner')}>
        <Ionicons name="close" size={22} color={colors.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  frameWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  frame: { width: 240, height: 240, borderRadius: 28, borderWidth: 3, borderColor: '#fff' },
  close: { position: 'absolute', left: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
});
