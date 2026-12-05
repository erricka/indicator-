import { Camera, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Avatar, Button, useToast } from '@/components/ui';
import { api, ApiError, DIRECT_FILES, uploadFile } from '@/lib/api';
import { tr } from '@/lib/i18n';

/** Shrinks a picture to at most `max` px on its long side before upload; the server crops and resizes it again. */
async function shrink(file: File, max = 1024): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', 0.88));
  } catch {
    return file; // a format the browser cannot draw: let the server decide
  }
}

/**
 * A profile photo with Change / Remove. `endpoint` takes the photo as a POST and
 * removes it with a DELETE; `onSaved` gets the response.
 */
export function PhotoPicker<T>({ name, src, endpoint, size = 88, onSaved }: { name: string; src: string | null; endpoint: string; size?: number; onSaved: (r: T) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'up' | 'down' | null>(null);
  const toast = useToast();
  const run = async (kind: 'up' | 'down', fn: () => Promise<T>, done: string) => {
    setBusy(kind);
    try {
      onSaved(await fn());
      toast('success', done);
    } catch (e) {
      toast('error', e instanceof ApiError ? e.message : tr('Something went wrong. Please try again.'));
    } finally {
      setBusy(null);
    }
  };
  const upload = (file: File) => run('up', async () => {
    const photo = await shrink(file);
    if (DIRECT_FILES) return api<T>(endpoint, { method: 'POST', body: { photo_key: await uploadFile('avatar', photo, file.name) } });
    const form = new FormData();
    form.append('photo', photo, 'photo.jpg');
    return api<T>(endpoint, { method: 'POST', body: form });
  }, tr('Photo updated.'));

  return (
    <div className="flex flex-col items-center gap-3">
      <button type="button" onClick={() => input.current?.click()} className="group relative rounded-full" aria-label={tr('Change photo')}>
        <Avatar name={name} size={size} src={src} />
        <span className="absolute inset-0 grid place-items-center rounded-full bg-black/40 text-white opacity-0 transition group-hover:opacity-100"><Camera className="size-5" /></span>
      </button>
      <div className="flex gap-2">
        <Button size="sm" icon={<Camera className="size-4" />} loading={busy === 'up'} onClick={() => input.current?.click()}>{src ? tr('Change photo') : tr('Add photo')}</Button>
        {src && <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} loading={busy === 'down'} onClick={() => run('down', () => api<T>(endpoint, { method: 'DELETE' }), tr('Photo removed.'))}>{tr('Remove')}</Button>}
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
    </div>
  );
}
