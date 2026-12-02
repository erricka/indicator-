# KHCOLO Atten — phone app (staff and HR)

Expo SDK 58 / React Native 0.88 with Expo Router. Styled after the *Employee Attendance
Tracker* design: a big round **Clock In / Clock Out** button per session with a progress ring,
shift start/end card, last activities, a clock-in-area map and a **Confirm Clock Out** sheet.
It talks to the Laravel API in [`../backend`](../backend).

![Home, check-in map, history and profile](docs/screenshots/home-checkin-history-profile.png)
![Clock-out flow](docs/screenshots/clock-out-flow.png)

## What staff can do

- **Sign in** with company code, employee ID and password — or scan the invite QR from HR.
  Optional Face ID / fingerprint unlock; the session token lives in the Keychain / Keystore.
- **Clock in / out** per session (e.g. Morning 8–12, Afternoon 1–5). The map shows the work
  site's geofence, whether you're inside, distance and walking time, and when clock-in opens.
  Office / Remote / Field modes, selfie and site-QR scanning appear when the company uses them.
- **History** — month calendar coloured by status, monthly totals, day details.
- **Leave** — balance ring, All / Pending / History, request full day, morning, afternoon or
  hours, with an optional document photo and the approver shown before sending.
- **Fix punch** (missed attendance) with reason and optional photo, and **Overtime** requests.
- **Notifications** — push and in-app: decisions, reminders, announcements.
- **English / ខ្មែរ (Khmer)** — switch on the sign-in screen or Profile; Khmer uses the Kantumruy Pro font.
- **My Team** (supervisors) — who's in today and one-tap approve / reject with a note.

## HR mode (admins and supervisors)

The same app shows a fifth tab, **Manage**, to anyone whose role can see other people
(`staff.create`, `staff.manage`, `checkin.control` or `reports.department`):

- **Team today** — checked in out of expected, late / on leave / absent / not yet, who has not
  checked in, latest check-ins.
- **Approvals** — leave, missed punches and overtime waiting for you (the My Team screen).
- **Attendance** — everyone's day, step back day by day, filter by status.
- **Employees** — search, then a person's last 7 days, call / email, an **invite QR** that
  fills in their sign-in, and a password reset.
- **Announce** (admins) — a push message to everyone or chosen units, with a preview.

Supervisors only see the people in the units they head.

## Run it

```bash
npm install
```

```bash
npx expo start
```

The app expects the API at `EXPO_PUBLIC_API_URL` (default `http://localhost:8000/api/v1`,
or `http://10.0.2.2:8000/api/v1` on the Android emulator). Seed demo data in the backend with
`php artisan demo:seed`, then tap **Try the demo company** (staff `KH-0241`, supervisor `KH-0242`,
password `demo1234`). On a real phone, point `EXPO_PUBLIC_API_URL` at your computer's LAN IP.

Push notifications, the camera and Google Maps on iOS need a **development build**:

```bash
npx expo run:android
```

```bash
npx expo run:ios
```

## Test Android on a Mac

Start an emulator from Android Studio's **Device Manager**, then run these commands from `mobile/`:

```bash
npm ci
export ANDROID_HOME="$HOME/Library/Android/sdk"
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
npx expo run:android
```

Expo generates the `android/` project, compiles the debug app, installs it on the emulator, and starts Metro. To reopen the Android project in Android Studio, select the generated `mobile/android` folder. On later runs with JavaScript-only changes, use `npx expo start --dev-client`.

The emulator reaches the Mac at `10.0.2.2`. With the Laravel server on port 8000, the app uses its default API URL. With the repository's Docker stack on port 8080, add `EXPO_PUBLIC_API_URL=http://10.0.2.2:8080/api/v1` to `mobile/.env` before starting Metro. Seed the demo company in that backend to test staff sign-in, then use the attendance screen to check location permissions and the clock-in flow.

### Build a standalone test APK locally

With `ANDROID_HOME` and `JAVA_HOME` set as above, run these commands from `mobile/`:

```bash
npx expo prebuild --platform android
cd android
EXPO_PUBLIC_API_URL=https://att-dev.khcolo.com/api/v1 ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a -Pandroid.enableMinifyInReleaseBuilds=false
```

Share `android/app/build/outputs/apk/release/app-release.apk` with testers. This APK uses the generated Android test signing key, bundles the app code, and installs directly on ARM Android phones without Metro or an Expo account.

The test build disables R8 minification to preserve AndroidX WorkManager's reflective database initialization.

## Google Maps setup

1. In Google Cloud, enable **Maps SDK for Android** and **Maps SDK for iOS**.
2. Create two API keys; restrict the Android key to your package name + SHA-1 and the iOS key
   to your bundle ID.
3. Copy `.env.example` to `.env` and set `GOOGLE_MAPS_ANDROID_API_KEY`, `GOOGLE_MAPS_IOS_API_KEY`,
   `ANDROID_PACKAGE` and `IOS_BUNDLE_ID` (for cloud builds use `npx eas-cli@latest env:create`).
4. Rebuild the native app. Without a key iOS falls back to Apple Maps and Android shows a drawn map.

## Push notifications

The app registers its Expo push token with `POST /api/v1/devices` after sign-in and removes it
on sign-out. The server sends through Expo's push service (APNs / FCM). Set `EAS_PROJECT_ID`
(from `npx eas-cli@latest init`) so real devices can get a token, and upload your APNs key /
FCM credentials with EAS. Tapping a notification opens the related screen.

## Configuration

| Variable | Used | Purpose |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | runtime | API base URL ending in `/api/v1` |
| `EXPO_PUBLIC_DEMO_COMPANY` | runtime | Company code for “Try the demo company” |
| `EXPO_PUBLIC_REQUIRE_BIOMETRIC_PUNCH` | runtime | `false` turns off Face ID / fingerprint before punches |
| `EXPO_PUBLIC_BRAND_NAME` | runtime | Name on the sign-in screen |
| `EAS_PROJECT_ID` | build | Needed for Expo push tokens |
| `GOOGLE_MAPS_ANDROID_API_KEY` / `GOOGLE_MAPS_IOS_API_KEY` | build | Google Maps SDK keys |
| `APP_NAME`, `ANDROID_PACKAGE`, `IOS_BUNDLE_ID` | build | App name and identifiers |

`EXPO_PUBLIC_*` values are embedded in the app bundle — never put secrets in them.

## Check-in rules (enforced by the server)

The company chooses GPS, office Wi-Fi/IP, either, both, or a site QR code. GPS fixes are
rejected when they are older than 2 minutes, less accurate than the company limit, or flagged
as mocked. Each session has a check-in window, a late grace period and a check-out window;
outside a window the app shows when it opens. The app shows the same reasoning on the map,
but the server's answer is final.

## Project layout

```
src/app/                    screens (Expo Router)
  sign-in, unlock, scan     signed-out screens and the QR scanner
  (app)/(tabs)/             Home, Manage (HR only), Notifications, History, Profile
  (app)/check-in            map + clock in/out
  (app)/leave, missed, overtime, team, password
  (app)/hr/                 attendance by day, employees, employee profile, announcements
src/components/             ClockButton, map, pickers, HR rows, UI kit
src/lib/api/                API client (tokens, refresh), types, React Query hooks
src/lib/auth/               session, biometric lock
src/lib/push.ts             push registration
src/lib/dialog.tsx          alerts / confirmations that also work in the browser
src/lib/geo/, location/     geofence maths, live GPS
```

## Checks

```bash
npx tsc --noEmit
```

```bash
npx expo lint
```

```bash
npx jest
```
