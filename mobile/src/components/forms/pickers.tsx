import Ionicons from '@expo/vector-icons/Ionicons';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Button, Sheet } from '@/components/ui/kit';
import { isoDate, parseDate } from '@/lib/format';
import { colors, radius } from '@/theme';
import { showMessage } from '@/lib/dialog';
import { tr, formatDate, WEEK_INITIALS } from '@/lib/i18n';

export type Photo = { uri: string; name: string; type: string };

/** Month calendar in a bottom sheet. */
export function DateSheet({ open, onClose, value, onChange, min, max, title = tr('Choose a date') }: {
  open: boolean; onClose: () => void; value: string; onChange: (v: string) => void; min?: string; max?: string; title?: string;
}) {
  const [cursor, setCursor] = useState(() => parseDate(value));
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => isoDate(new Date(cursor.getFullYear(), cursor.getMonth(), i + 1)))];
  const today = isoDate(new Date());
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <View style={styles.monthRow}>
        <Pressable onPress={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} style={styles.nav} accessibilityLabel={tr('Previous month')}><Ionicons name="chevron-back" size={18} color={colors.text} /></Pressable>
        <AppText variant="heading">{formatDate(cursor, { month: 'long', year: 'numeric' })}</AppText>
        <Pressable onPress={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} style={styles.nav} accessibilityLabel={tr('Next month')}><Ionicons name="chevron-forward" size={18} color={colors.text} /></Pressable>
      </View>
      <View style={styles.grid}>
        {WEEK_INITIALS().map((d, i) => <AppText key={i} variant="caption" muted style={styles.cellText}>{d}</AppText>)}
        {cells.map((k, i) => {
          if (!k) return <View key={i} style={styles.cell} />;
          const disabled = (min && k < min) || (max && k > max);
          const on = k === value;
          return (
            <Pressable key={k} disabled={!!disabled} onPress={() => (onChange(k), onClose())} style={[styles.cell, on && { backgroundColor: colors.primary }, k === today && !on && { borderWidth: 1, borderColor: colors.primary }]}>
              <AppText weight={on ? 'semibold' : 'regular'} color={on ? '#fff' : disabled ? colors.textSubtle : colors.text}>{Number(k.slice(8))}</AppText>
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

/** Hours/minutes picker as two scrolling columns. */
export function TimeSheet({ open, onClose, value, onChange, title = tr('Choose a time') }: { open: boolean; onClose: () => void; value: string; onChange: (v: string) => void; title?: string }) {
  const [h, setH] = useState(value.slice(0, 2));
  const [m, setM] = useState(value.slice(3, 5));
  const col = (items: string[], cur: string, set: (v: string) => void) => (
    <ScrollView nestedScrollEnabled style={{ maxHeight: 220, flex: 1 }} contentContainerStyle={{ gap: 4 }} showsVerticalScrollIndicator={false}>
      {items.map((x) => (
        <Pressable key={x} onPress={() => set(x)} style={[styles.timeItem, x === cur && { backgroundColor: colors.primary }]}>
          <AppText variant="heading" color={x === cur ? '#fff' : colors.text}>{x}</AppText>
        </Pressable>
      ))}
    </ScrollView>
  );
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {col(Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')), h, setH)}
        {col(['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'], m, setM)}
      </View>
      <Button title={tr('Use {time}', { time: `${h}:${m}` })} onPress={() => (onChange(`${h}:${m}`), onClose())} style={{ marginTop: 16 }} />
    </Sheet>
  );
}

export async function pickPhoto(source: 'camera' | 'library', { square = false } = {}): Promise<Photo | null> {
  try {
    if (source === 'camera' && Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
      showMessage(tr('Permission needed'), tr('Allow camera access to take a photo.'));
      return null;
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: square, ...(square ? { aspect: [1, 1] as [number, number] } : {}), cameraType: ImagePicker.CameraType.front };
    const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets[0]) return null;
    const asset = res.assets[0];
    const image = ImageManipulator.manipulate(asset.uri);
    const limit = square ? 1024 : 1600;
    if (Math.max(asset.width, asset.height) > limit) {
      image.resize(asset.width >= asset.height ? { width: limit } : { height: limit });
    }
    const rendered = await image.renderAsync();
    const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
    return { uri: saved.uri, name: `photo-${Date.now()}.jpg`, type: 'image/jpeg' };
  } catch {
    showMessage(tr('Photo unavailable'), tr('Could not open this photo. Try another picture or take a new one.'));
    return null;
  }
}

/** Optional photo attachment (missed punch evidence, medical certificate). */
export function PhotoField({ value, onChange, label = tr('Add photo') }: { value: Photo | null; onChange: (p: Photo | null) => void; label?: string }) {
  if (value) {
    return (
      <View style={styles.photo}>
        <Image source={{ uri: value.uri }} style={{ width: 64, height: 64, borderRadius: 10 }} />
        <AppText style={{ flex: 1 }} numberOfLines={1}>{value.name}</AppText>
        <Pressable onPress={() => onChange(null)} hitSlop={8} accessibilityLabel={tr('Remove photo')}><Ionicons name="close-circle" size={22} color={colors.textSubtle} /></Pressable>
      </View>
    );
  }
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Pressable style={styles.addPhoto} onPress={async () => onChange(await pickPhoto('camera'))}>
        <Ionicons name="camera-outline" size={20} color={colors.primary} /><AppText variant="label" color={colors.primary}>{tr('Take photo')}</AppText>
      </Pressable>
      <Pressable style={styles.addPhoto} onPress={async () => onChange(await pickPhoto('library'))}>
        <Ionicons name="image-outline" size={20} color={colors.primary} /><AppText variant="label" color={colors.primary}>{label}</AppText>
      </Pressable>
    </View>
  );
}

/** Appends a picked photo to a multipart body in the shape React Native's fetch expects. */
export async function appendPhotoFile(form: FormData, field: string, photo: Photo) {
  if (Platform.OS === 'web') form.append(field, await (await fetch(photo.uri)).blob(), photo.name);
  else form.append(field, { uri: photo.uri, name: photo.name, type: photo.type } as unknown as Blob);
}

const styles = StyleSheet.create({
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  nav: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  cellText: { width: `${100 / 7}%`, textAlign: 'center', paddingVertical: 6 },
  timeItem: { height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  photo: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: radius.inner, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  addPhoto: { flex: 1, minHeight: 50, padding: 8, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.primary, backgroundColor: colors.primarySoft, flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'center' },
});
