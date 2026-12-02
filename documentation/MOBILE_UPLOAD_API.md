# Mobile upload API

How the phone app (or any client) sends files: clock-in selfies, leave documents,
missed-punch photos and profile photos. Files go **straight to object storage (MinIO)**,
never through the API. The API only hands out a signed link and then checks the file.

Base URL: `https://att-dev.khcolo.com/api/v1` (dev server). Every API call needs
`Authorization: Bearer <access token>` and `Accept: application/json`.
The upload to storage itself (step 2) uses **no** `Authorization` header: the link is already signed.

## The flow

```
 Phone                         API                              MinIO (via att-dev.khcolo.com/khcolo-atten/…)
   │ 1. POST /uploads  ───────────►│ checks type + size, signs a PUT link
   │◄──────── { key, url, headers }│
   │ 2. PUT url (raw file bytes) ──────────────────────────────────►│ stores incoming/<company>/<user>/<purpose>/<uuid>.<ext>
   │◄──────────────────────────────────────────────────────── 200 ──│
   │ 3. POST /leave/requests { …, attachment_key: key } ─►│ checks owner, purpose, real file type, size;
   │◄──────────────────────────────── 201 ────────────────│ moves the file into place
```

- A key works **once**, only for the person who asked for it, and only for its purpose.
- The link is valid for **30 minutes**. Send the request (step 3) within that time.
- A file uploaded but never used is deleted automatically after a day.
- If step 2 or 3 fails, start again from step 1. Keys are never reused.

## 1. Ask for an upload link

`POST /uploads`

```json
{ "purpose": "leave_attachment", "content_type": "application/pdf", "size": 482113 }
```

| Field | Rule |
|---|---|
| `purpose` | `selfie`, `leave_attachment`, `correction_attachment` or `avatar` (see the table below). |
| `content_type` | The file's MIME type, which must be allowed for the purpose. Send `image/jpeg`, not `image/jpg`. |
| `size` | The file size in bytes. It must be within the purpose's limit. |

| Purpose | Used by | Allowed types | Max |
|---|---|---|---|
| `selfie` | `POST /attendance/punch` → `selfie_key` | `image/jpeg`, `image/png`, `image/webp`, `image/heic`, `image/heif` | 4 MB |
| `leave_attachment` | `POST /leave/requests` → `attachment_key` | the images above + `application/pdf` | 8 MB |
| `correction_attachment` | `POST /corrections` → `photo_key` | the images above + `application/pdf` | 8 MB |
| `avatar` | `POST /me/photo` → `photo_key`, and HR's `POST /employees/{id}/photo` → `photo_key` | `image/jpeg`, `image/png`, `image/webp` | 8 MB |

Response `201`:

```json
{
  "data": {
    "key": "incoming/khcolo/6/leave_attachment/16d8fa55-ddac-4d3f-a266-87926426347e.pdf",
    "url": "https://att-dev.khcolo.com/khcolo-atten/private/incoming/khcolo/6/leave_attachment/16d8…pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=…&X-Amz-Signature=…",
    "method": "PUT",
    "headers": { "Content-Type": "application/pdf" },
    "expires_at": "2026-12-02T15:03:07+00:00",
    "max_bytes": 8388608
  }
}
```

Errors:

| Status | `error` | When |
|---|---|---|
| 422 | `UNSUPPORTED_FILE` | `content_type` is not allowed for this purpose. |
| 422 | `FILE_TOO_LARGE` | `size` is over the limit. |
| 422 | validation (`errors.purpose` etc.) | A field is missing or the purpose is unknown. |
| 429 | | More than 30 links a minute. |

## 2. Upload the file to storage

`PUT <data.url>`. Send every header in `data.headers`, and the raw file bytes as the body.
Don't use multipart, and don't send an `Authorization` header.

- **Success:** `200`.
- **`403`:** the link has expired or was changed. Ask for a new one.

The site accepts bodies up to 12 MB.

```bash
curl -X PUT -H "Content-Type: application/pdf" --data-binary @sick-note.pdf "<data.url>"
```

## 3. Send the request with the key

Send the request as JSON, with the key in place of the file:

| Request | Key field |
|---|---|
| `POST /attendance/punch` | `selfie_key` |
| `POST /leave/requests` | `attachment_key` |
| `POST /corrections` | `photo_key` |
| `POST /me/photo` | `photo_key` |
| `POST /employees/{id}/photo` (HR) | `photo_key` |

```json
POST /leave/requests
{ "leave_type_id": 3, "start_date": "2026-12-03", "end_date": "2026-12-03", "part": "full",
  "reason": "Flu", "attachment_key": "incoming/khcolo/6/leave_attachment/16d8fa55-….pdf" }
```

The API then checks that:

1. the key belongs to the caller and to this purpose, and hasn't been used;
2. the file is in storage;
3. the file is within the size limit;
4. the file's **real** type, read from its bytes rather than its name, is allowed.

A file that fails a check is deleted.

| Status | `error` | When / what the app should do |
|---|---|---|
| 422 | `UPLOAD_NOT_FOUND` | The key has expired, was already used, belongs to someone else or another purpose, or the PUT never arrived. Upload again from step 1. |
| 422 | `UNSUPPORTED_FILE` | The bytes aren't an allowed type, e.g. a renamed file. |
| 422 | `FILE_TOO_LARGE` | The uploaded file was bigger than the limit. |
| 422 | `UNREADABLE_PHOTO` | `avatar` only: the picture couldn't be decoded. |

Everything else (validation, `SELFIE_REQUIRED`, `INSUFFICIENT_LEAVE`, …) is the same as before.

Profile photos are cropped to a square, resized to 512 px and re-encoded as JPEG, which drops
GPS and other camera data. `avatar_url` in `GET /me` then points to the public copy in storage.

## Downloading private files

Attachments, selfies and exports stay private. Add `link=1` to get a signed download link
that is valid for 10 minutes:

| Call | Returns |
|---|---|
| `GET /leave/requests/{id}/attachment?link=1` | `{ "url": "…", "expires_in": 600 }` |
| `GET /corrections/{id}/attachment?link=1` | same |
| `GET /punches/{id}/selfie?link=1` | same |
| `GET /reports/export?…&link=1` | `{ "url": "…", "name": "khcolo-attendance-monthly-2026-12.xlsx", "expires_in": 600 }` |

Open `url` with no `Authorization` header (e.g. `<Image source={{ uri: url }} />`, or
`Linking.openURL(url)`). Without `link=1` the API still streams the file itself.

## Older app versions

Clients that still send the file in a `multipart/form-data` request (`selfie`,
`attachment`, `photo`) keep working, and the server stores those files in MinIO too.
New code should use the key flow.

## React Native (Expo) example

This is what the app does, in `mobile/src/lib/api/upload.ts`:

```ts
import * as FileSystem from 'expo-file-system/legacy';
import { api } from '@/lib/api/client';

type Ticket = { key: string; url: string; method: string; headers: Record<string, string> };

export async function uploadFile(purpose: 'selfie' | 'leave_attachment' | 'correction_attachment' | 'avatar',
                                 file: { uri: string; type: string }): Promise<string> {
  const info = await FileSystem.getInfoAsync(file.uri);
  const size = info.exists ? info.size : 1;

  // 1. ask for a link
  const { data } = await api<{ data: Ticket }>('/uploads', {
    method: 'POST', body: { purpose, content_type: file.type, size },
  });

  // 2. PUT the raw bytes straight to storage (no Authorization header)
  const res = await FileSystem.uploadAsync(data.url, file.uri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: data.headers,
  });
  if (res.status < 200 || res.status >= 300) throw new Error('Upload failed');

  return data.key;
}

// 3. send the request with the key
const key = await uploadFile('leave_attachment', photo);
await api('/leave/requests', { method: 'POST', body: { ...fields, attachment_key: key } });
```

Clock-in with a selfie:

```ts
const selfie_key = await uploadFile('selfie', selfie);
await api('/attendance/punch', { method: 'POST', body: { ...gpsFields, mode: 'office', selfie_key } });
```

## Where files are kept (MinIO bucket `khcolo-atten`)

| Prefix | What | Access |
|---|---|---|
| `private/incoming/<company>/<user>/<purpose>/` | Uploaded, not yet used | Signed PUT only; deleted after 1 day |
| `private/selfies/<company>/<date>/` | Clock-in selfies | Signed link after permission check |
| `private/leave-attachments/<company>/` | Leave documents | Signed link after permission check |
| `private/correction-attachments/<company>/` | Missed-punch photos | Signed link after permission check |
| `private/exports/<company>/<month>/` | Report exports (CSV, Excel) | Signed link after permission check |
| `public/avatars/<company>/` | Profile photos | Public read |

Server side: `backend/app/Services/FileStore.php`, `backend/app/Http/Controllers/Api/V1/Tenant/UploadController.php`,
tests in `backend/tests/Feature/DirectUploadTest.php`.
