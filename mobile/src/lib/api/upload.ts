import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import { api, ApiError } from '@/lib/api/client';
import { tr } from '@/lib/i18n';

export type UploadPurpose = 'selfie' | 'leave_attachment' | 'correction_attachment' | 'avatar';
export type LocalFile = { uri: string; name: string; type: string };
type Ticket = { key: string; url: string; method: string; headers: Record<string, string> };

/**
 * Files go straight from the phone to object storage (MinIO): the API hands out a
 * signed link, the file is PUT there, and the request then carries only the key.
 * The browser demo has no storage, so it keeps sending files in the request.
 */
export const directUploads = () => !(globalThis as { khattDemo?: unknown }).khattDemo;

const TYPE_BY_EXTENSION: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf' };

export function contentType(file: LocalFile) {
  const fromName = TYPE_BY_EXTENSION[file.name.split('.').pop()?.toLowerCase() ?? ''];
  return file.type && file.type.includes('/') ? (file.type === 'image/jpg' ? 'image/jpeg' : file.type) : (fromName ?? 'image/jpeg');
}

const failed = () => new ApiError(0, 'UPLOAD_FAILED', tr('The file could not be uploaded. Check your connection and try again.'));

/** Uploads one picked file straight to storage and returns the key to send with the request. */
export async function uploadFile(purpose: UploadPurpose, file: LocalFile): Promise<string> {
  const type = contentType(file);
  if (Platform.OS === 'web') {
    const blob = await (await fetch(file.uri)).blob();
    const { data } = await api<{ data: Ticket }>('/uploads', { method: 'POST', body: { purpose, content_type: type, size: blob.size } });
    const res = await fetch(data.url, { method: data.method, headers: { ...data.headers, 'Content-Type': type }, body: blob }).catch(() => null);
    if (!res?.ok) throw failed();
    return data.key;
  }

  const info = await FileSystem.getInfoAsync(file.uri);
  const size = info.exists ? info.size : 0;
  const { data } = await api<{ data: Ticket }>('/uploads', { method: 'POST', body: { purpose, content_type: type, size: Math.max(size, 1) } });
  const res = await FileSystem.uploadAsync(data.url, file.uri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { ...data.headers, 'Content-Type': type },
  }).catch(() => null);
  if (!res || res.status < 200 || res.status >= 300) throw failed();
  return data.key;
}
